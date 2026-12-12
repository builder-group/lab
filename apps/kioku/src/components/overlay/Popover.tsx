import { mergeProps } from '@base-ui/react/merge-props';
import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { useRender } from '@base-ui/react/use-render';
import React from 'react';
import { XIcon } from '../display/icons';
import { IconButton } from '../input/Button';
import { NavButton } from '../input/NavButton';
import {
	OVERLAY_LABEL,
	OVERLAY_MOTION,
	OVERLAY_SEPARATOR,
	OVERLAY_SURFACE,
	PopupPlace,
	SUBMENU_COLLISIONS,
	SUBMENU_EDGE,
	usePopupOpener,
	useSubmenuHeight,
	type TWithIsDisabled,
	type TWithOpener
} from '../internal';
import { blurActive, cn, isTypingTarget, useWholeRowLists } from '../lib';
import { useLibrary } from '../provider/LibraryProvider';
import { initialFocusIn, RememberFocus, useFocusReturn } from './focus-return';
import { usePortalContainer } from './portal-container';
import { Row, SUBMENU_DELAY, SUBMENU_OFFSET, SubmenuTrailing, type TRowIntent } from './Row';
import { useSubmenuAim, type TSubmenuAim } from './submenu-aim';

/**
 * A floating panel opened by its trigger. Closes on a click or a right-click outside, Escape or a press on what opened
 * it: its `PopoverTrigger`, or where the caller keeps `open`, its `opener`, see `TPopupOpener`.
 */
export const Popover: React.FC<TPopoverProps> = (props) => {
	const { opener, actionsRef, onOpenChange, ...rest } = props;
	const ownRef = React.useRef<PopoverPrimitive.Root.Actions | null>(null);
	const popupRef = actionsRef ?? ownRef;
	// Whether it is open, kept here too where Base UI keeps it, so only an open popover hears right-clicks
	const [isOwnOpen, setIsOwnOpen] = React.useState(props.defaultOpen === true);
	const isOpen = props.open ?? isOwnOpen;
	const close = (): void => popupRef.current?.close();
	usePopupOpener(opener, props.open === true, close);
	const markInside = useContextMenuOutside(isOpen ? close : null);
	return (
		<PopoverInsideContext value={markInside}>
			<PopoverPrimitive.Root
				{...rest}
				actionsRef={popupRef}
				onOpenChange={(isOpen, details) => {
					setIsOwnOpen(isOpen);
					const change = (): void => onOpenChange?.(isOpen, details);
					if (!isOpen && details.reason === 'focus-out') {
						// Base UI closes before React hears that focus left, so a popover its caller takes away at once would
						// go with the field that was left, and what it keeps as it is left would be lost
						window.setTimeout(change);
						return;
					}
					if (!isOpen && details.reason === 'imperative-action') {
						leaveField();
					}
					change();
				}}
			/>
		</PopoverInsideContext>
	);
};

/**
 * Marks a right-click as inside the popover, or the submenu, that a `PopoverContent` is the popup of, or on its
 * `PopoverTrigger`, so it doesn't close it, see `useContextMenuOutside`
 */
const PopoverInsideContext = React.createContext<(() => void) | null>(null);

/**
 * Closes a popover on a right-click outside it and the popups it opened, as a click outside does, so a right-click on
 * another column's header leaves one menu open, as in Notion and on a Mac. Base UI's popover closes only on an outside
 * `click`, which a right-click doesn't make; its menus close on any press. A popup opened from inside, such as a
 * submenu or a select's list, is portaled elsewhere in the page but is inside in React, whose events reach the popover
 * from it. `close` is `null` while it is closed, which then hears nothing. Gives what marks a right-click inside, for
 * the popup's and its trigger's `onContextMenuCapture`.
 */
function useContextMenuOutside(close: (() => void) | null): () => void {
	const closeRef = React.useRef(close);
	React.useLayoutEffect(() => {
		closeRef.current = close;
	});
	const insideRef = React.useRef(false);
	const isClosable = close != null;
	React.useEffect(() => {
		if (!isClosable) {
			return;
		}
		// What hears the right-click on its target, until it has or the next right-click starts
		let pending: AbortController | null = null;
		const onContextMenu = (event: MouseEvent): void => {
			pending?.abort();
			pending = new AbortController();
			insideRef.current = false;
			// React hears the event at its root, after the document and before the target, so by the target the popup
			// has marked a right-click inside
			event.target?.addEventListener(
				'contextmenu',
				() => {
					if (!insideRef.current) {
						closeRef.current?.();
					}
				},
				{ once: true, signal: pending.signal }
			);
		};
		document.addEventListener('contextmenu', onContextMenu, true);
		return () => {
			pending?.abort();
			document.removeEventListener('contextmenu', onContextMenu, true);
		};
	}, [isClosable]);
	return React.useCallback(() => {
		insideRef.current = true;
	}, []);
}

/**
 * Takes focus out of a popover's field as a press on its opener closes it, which keeps focus where it is, so a field
 * that keeps what is typed as it is left, such as a date's, keeps it
 */
function leaveField(): void {
	const field = document.activeElement;
	if (isTypingTarget(field) && field?.closest('[data-slot="popover"]') != null) {
		blurActive();
	}
}

export type TPopoverProps = TWithOpener<PopoverPrimitive.Root.Props>;

/**
 * What opens a popover. A right-click on it doesn't count as outside, so one that opens the popover on a right-click
 * too, such as a column's header, can close it again, as its click does
 */
export const PopoverTrigger: React.FC<TPopoverTriggerProps> = (props) => {
	const { isDisabled, onContextMenuCapture, ...rest } = props;
	const markInside = React.use(PopoverInsideContext);
	return (
		<PopoverPrimitive.Trigger
			data-slot="popover-trigger"
			disabled={isDisabled}
			onContextMenuCapture={(event) => {
				markInside?.();
				onContextMenuCapture?.(event);
			}}
			{...rest}
		/>
	);
};

export type TPopoverTriggerProps = TWithIsDisabled<PopoverPrimitive.Trigger.Props>;

/**
 * A popover: the menu surface with a panel's 10px inset, at most 60% of the window high. A popover of rows, like a
 * menu, passes `p-(--menu-inset)`, a menu's 5px; ↑ and ↓ move through its rows as a menu's keys do, from a text field
 * above them too, such as a column menu's name, see `moveAmongRows`. Closing gives focus back to what had it, see
 * `useFocusReturn`.
 */
export const PopoverContent: React.FC<TPopoverContentProps> = (props) => {
	const {
		side = 'bottom',
		align = 'start',
		sideOffset = 4,
		alignOffset,
		anchor,
		collisionBoundary,
		collisionPadding = 12,
		collisionAvoidance = AVOID_COLLISIONS,
		hasArrow = false,
		isInPlace = false,
		initialFocus,
		finalFocus,
		className,
		children,
		onKeyDown,
		onContextMenuCapture,
		ref,
		...rest
	} = props;
	const focusReturn = useFocusReturn();
	const submenus = useSubmenuGroup();
	const markInside = React.use(PopoverInsideContext);
	const popupRef = React.useRef<HTMLDivElement | null>(null);
	const wholeRows = useWholeRowLists();
	const setPopup = React.useCallback(
		(element: HTMLDivElement | null) => {
			popupRef.current = element;
			const unfit = wholeRows(element);
			// The caller's ref, with its cleanup, such as a submenu's that stops following the window's size
			const cleanup = typeof ref === 'function' ? ref(element) : null;
			if (ref != null && typeof ref !== 'function') {
				ref.current = element;
			}
			return () => {
				popupRef.current = null;
				unfit?.();
				if (typeof cleanup === 'function') {
					cleanup();
				} else if (typeof ref === 'function') {
					ref(null);
				} else if (ref != null) {
					ref.current = null;
				}
			};
		},
		[ref, wholeRows]
	);
	return (
		<PopoverPrimitive.Portal container={usePortalContainer()}>
			<PopoverPrimitive.Positioner
				side={side}
				align={align}
				sideOffset={
					isInPlace
						? ({ anchor: box }) => -box.height
						: hasArrow && typeof sideOffset === 'number'
							? sideOffset + 4
							: sideOffset
				}
				alignOffset={alignOffset}
				anchor={anchor}
				collisionBoundary={collisionBoundary}
				collisionPadding={collisionPadding}
				collisionAvoidance={collisionAvoidance}
				className="z-(--z-overlay-content) outline-none"
			>
				<PopoverPrimitive.Popup
					ref={setPopup}
					data-slot="popover"
					data-in-place={isInPlace ? '' : undefined}
					className={cn(
						OVERLAY_SURFACE,
						OVERLAY_MOTION,
						'max-h-[min(60dvh,var(--available-height))] max-w-(--available-width) overflow-y-auto p-(--popover-inset)',
						isInPlace && 'rounded-(--radius-in-place)',
						className
					)}
					initialFocus={initialFocus ?? (() => initialFocusIn(popupRef.current))}
					finalFocus={finalFocus ?? focusReturn.finalFocus}
					onKeyDown={(event) => {
						onKeyDown?.(event);
						moveAmongRows(event);
					}}
					onContextMenuCapture={(event) => {
						markInside?.();
						onContextMenuCapture?.(event);
					}}
					{...rest}
				>
					<RememberFocus onOpen={focusReturn.remember} />
					{hasArrow ? (
						// eslint-disable-next-line design/no-raw-px -- the arrow sits half its 10px square outside the edge
						<PopoverPrimitive.Arrow className="border-separator bg-overlay size-2.5 rotate-45 data-[side=bottom]:-top-[5px] data-[side=bottom]:border-t-[0.5px] data-[side=bottom]:border-l-[0.5px] data-[side=left]:-right-[5px] data-[side=left]:border-t-[0.5px] data-[side=left]:border-r-[0.5px] data-[side=right]:-left-[5px] data-[side=right]:border-b-[0.5px] data-[side=right]:border-l-[0.5px] data-[side=top]:-bottom-[5px] data-[side=top]:border-r-[0.5px] data-[side=top]:border-b-[0.5px]" />
					) : null}
					<SubmenuGroupContext value={submenus}>
						<PopupPlace>{children}</PopupPlace>
					</SubmenuGroupContext>
				</PopoverPrimitive.Popup>
			</PopoverPrimitive.Positioner>
		</PopoverPrimitive.Portal>
	);
};

/**
 * `anchor` places the popover against another element than its trigger, such as a table cell; the collision props
 * keep it inside an area other than the window, such as the block menu inside the page
 */
export type TPopoverContentProps = PopoverPrimitive.Popup.Props &
	Pick<
		PopoverPrimitive.Positioner.Props,
		| 'side'
		| 'align'
		| 'sideOffset'
		| 'alignOffset'
		| 'anchor'
		| 'collisionBoundary'
		| 'collisionPadding'
		| 'collisionAvoidance'
	> & {
		hasArrow?: boolean;
		/**
		 * Opens over its anchor rather than beside it, its top on the anchor's, with a cell's barely rounded corners, as
		 * Notion's editor over a table cell or a card's value
		 */
		isInPlace?: boolean;
	};

// Slides along its side and flips to the other, but never to another axis
const AVOID_COLLISIONS = { fallbackAxisSide: 'none' } as const;

const STOP_SELECTOR =
	'[data-slot="popover-item"]:not(:disabled), [data-slot="popover-sub-trigger"]:not(:disabled), input:is([type="text"], [type="search"], :not([type])):not(:disabled)';

/**
 * ↑ and ↓ move focus through a popover's rows and its text fields in their order, round from the last to the first,
 * as a menu's keys do, so Notion's column menu goes from its name into its rows and back. A key a field or a list
 * inside already used, such as a picker's search, is left alone, and so are the rows of a submenu, which is a popover
 * of its own. A popover without rows keeps its keys.
 */
function moveAmongRows(event: React.KeyboardEvent<HTMLElement>): void {
	if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || event.defaultPrevented) {
		return;
	}
	const popup = event.currentTarget;
	const target = event.target;
	if (!(target instanceof HTMLElement) || !popup.contains(target)) {
		return;
	}
	const stops = [...popup.querySelectorAll<HTMLElement>(STOP_SELECTOR)].filter(
		(stop) => stop.closest('[data-slot="popover"]') === popup
	);
	const at = stops.indexOf(target);
	// From the popover itself, which has focus when it holds no field or control to start on, ↓ starts at the top
	const isFromPopup = target === popup;
	if ((at === -1 && !isFromPopup) || !stops.some((stop) => !(stop instanceof HTMLInputElement))) {
		return;
	}
	const next = isFromPopup
		? stops.at(event.key === 'ArrowDown' ? 0 : -1)
		: stops[(at + (event.key === 'ArrowDown' ? 1 : -1) + stops.length) % stops.length];
	if (next != null && next !== target) {
		event.preventDefault();
		next.focus();
	}
}

/**
 * A row in a popover that acts like a menu item, such as Sort or Hide in a column's popover: the library's `Row` on a
 * plain button, highlighted under the pointer and with keyboard focus. The pointer takes the highlight from a row the
 * keys reached, as in a menu, so only one row is ever highlighted. `isChecked` marks the current choice with a check at
 * its end.
 */
export const PopoverItem: React.FC<TPopoverItemProps> = (props) => {
	const {
		intent,
		isChecked = false,
		isDisabled,
		className,
		children,
		onPointerMove,
		...rest
	} = props;
	return (
		<Row
			data-slot="popover-item"
			intent={intent}
			isChecked={isChecked}
			className={cn(ROW_HOVER, className)}
			render={
				<button
					type="button"
					disabled={isDisabled}
					onPointerMove={(event) => {
						takeHighlight(event.currentTarget);
						onPointerMove?.(event);
					}}
					{...rest}
				/>
			}
		>
			{children}
		</Row>
	);
};

export interface TPopoverItemProps extends TWithIsDisabled<React.ComponentProps<'button'>> {
	intent?: TRowIntent;
	/** The current choice, such as a filter's chosen value */
	isChecked?: boolean;
}

/** A row that is a plain button highlights under the pointer and with keyboard focus, see `list-row` */
const ROW_HOVER = 'list-row-hover';

/**
 * Moves keyboard focus to the row under the pointer when another row of its popover has it, so the keys' highlight
 * and the pointer's are one, as a menu's. Focus in a field, such as a column menu's name, stays where it is.
 */
function takeHighlight(row: HTMLElement): void {
	const focused = document.activeElement;
	if (
		focused !== row &&
		focused instanceof HTMLElement &&
		focused.matches(ROW_SELECTOR) &&
		focused.closest('[data-slot="popover"]') === row.closest('[data-slot="popover"]')
	) {
		row.focus({ preventScroll: true });
	}
}

const ROW_SELECTOR = '[data-slot="popover-item"], [data-slot="popover-sub-trigger"]';

export const PopoverSeparator: React.FC<{ className?: string }> = (props) => {
	return (
		<div
			role="separator"
			data-slot="menu-separator"
			className={cn(OVERLAY_SEPARATOR, props.className)}
		/>
	);
};

/** A small heading above a group of rows in a popover; a `label` where it ticks the group, such as a status filter's */
export const PopoverLabel: React.FC<useRender.ComponentProps<'div'>> = (props) => {
	const { render, className, ...rest } = props;
	return useRender({
		defaultTagName: 'div',
		render,
		props: mergeProps<'div'>({ className: cn(OVERLAY_LABEL, className) }, rest)
	});
};

/**
 * A setting in a popover: its name, with any icon before it, and its control at the row's end, such as View settings'
 * Show database title with its switch or Load limit with its ⌄ choice, at a row's height and inset, so it lines up
 * with the popover's rows. A ⌄ choice's plate ends with the row and its ⌄ where a switch does. It isn't highlighted, since its control answers the pointer. A `label` by default, so a
 * press on the name flips a switch; `isDisabled` draws the name at the disabled text color, as a disabled row's.
 */
export const PopoverControlRow: React.FC<TPopoverControlRowProps> = (props) => {
	const { control, isDisabled = false, render, className, children, ...rest } = props;
	return useRender({
		defaultTagName: 'label',
		render,
		props: mergeProps<'label'>(
			{
				'data-slot': 'popover-control-row',
				'data-disabled': isDisabled ? '' : undefined,
				'className': cn(
					'text-base-content data-disabled:text-disabled flex h-(--row-h) min-w-0 shrink-0 items-center gap-(--row-gap) rounded-(--radius-row) pr-1 pl-2 text-sm',
					"[&>svg:not([class^='text-'],[class*='_text-'])]:text-muted [&>svg]:shrink-0 [&>svg:not([class*='size-'])]:size-(--row-icon)",
					'[&>[data-kind=dropdown]]:-mr-1 [&>[data-kind=dropdown]]:pr-px',
					className
				),
				'children': (
					<>
						<span className="flex min-w-0 flex-1 items-center gap-1.5 truncate">{children}</span>
						{control}
					</>
				)
			} as React.ComponentProps<'label'>,
			rest
		)
	});
};

export type TPopoverControlRowProps = useRender.ComponentProps<'label'> & {
	/** What sets it, at the row's end: a `Switch`, a `Select`, an `IconButton` */
	control: React.ReactNode;
	isDisabled?: boolean;
};

// MARK: - Submenus

/** The one submenu open among a popover's rows, and how: a hover opens it without taking the keys, a press or → does */
interface TSubmenuGroup {
	open: { id: string; reason: 'hover' | 'press' } | null;
	show: (id: string, reason: 'hover' | 'press') => void;
	hide: (id: string) => void;
	/** The pointer rests on `id`'s row, which opens its submenu after a moment */
	enter: (id: string) => void;
	/** The pointer left `id`'s row before its submenu opened, which then doesn't */
	pass: (id: string) => void;
	/** The pointer is on another part of the popover, which closes the open submenu after a moment */
	leave: () => void;
	/** The pointer reached the open submenu, which stays */
	stay: () => void;
	/** The safe triangle to the open submenu, which holds what the pointer crosses on its way there */
	aim: TSubmenuAim;
}

const SubmenuGroupContext = React.createContext<TSubmenuGroup | null>(null);

function useSubmenuGroup(): TSubmenuGroup {
	const [open, setOpen] = React.useState<TSubmenuGroup['open']>(null);
	const aim = useSubmenuAim();
	// The change waiting for the pointer, so moves over other rows keep one leave's time rather than starting it again
	const pendingRef = React.useRef<{ kind: 'enter'; id: string } | { kind: 'leave' } | null>(null);
	return React.useMemo(() => {
		const cancel = (): void => {
			pendingRef.current = null;
			aim.cancel();
		};
		const settle = (
			change: NonNullable<typeof pendingRef.current>,
			run: () => void,
			delay: number
		): void => {
			pendingRef.current = change;
			aim.settle(() => {
				pendingRef.current = null;
				run();
			}, delay);
		};
		return {
			open,
			aim,
			show: (id, reason) => {
				cancel();
				setOpen({ id, reason });
			},
			hide: (id) => {
				cancel();
				setOpen((current) => (current?.id === id ? null : current));
			},
			enter: (id) =>
				settle(
					{ kind: 'enter', id },
					() => setOpen((current) => (current?.id === id ? current : { id, reason: 'hover' })),
					SUBMENU_DELAY.open
				),
			pass: (id) => {
				const change = pendingRef.current;
				if (change?.kind === 'enter' && change.id === id) {
					cancel();
				}
			},
			leave: () => {
				if (pendingRef.current?.kind !== 'leave') {
					settle({ kind: 'leave' }, () => setOpen(null), SUBMENU_DELAY.close);
				}
			},
			stay: cancel
		};
	}, [open, aim]);
}

interface TSubmenu {
	reason: 'hover' | 'press';
	group: TSubmenuGroup;
	id: string;
	triggerRef: React.RefObject<HTMLButtonElement | null>;
	popupRef: React.RefObject<HTMLElement | null>;
}

const SubmenuContext = React.createContext<TSubmenu | null>(null);

function useSubmenu(): TSubmenu {
	const submenu = React.use(SubmenuContext);
	if (submenu == null) {
		throw new Error('A submenu part sits inside a `PopoverSubmenu`');
	}
	return submenu;
}

/**
 * A row of a popover that opens more choices beside it, as `MenuSubmenu` does in a `Menu`, for a popover of rows that
 * holds fields, such as a column's menu. It opens on a short hover without taking the keys, or on a click, Enter or →
 * with the keys in it; it sits beside the popover, flips to its other side where there is no room and slides to stay in
 * the window. ←, Escape, a click elsewhere in the popover or resting on another row close it, and the popover stays; a
 * row crossed on the way to the submenu leaves it open, see `useSubmenuAim`. Compose it as
 * `<PopoverSubmenu><PopoverSubTrigger value="Table">Layout</PopoverSubTrigger>
 * <PopoverSubContent>…</PopoverSubContent></PopoverSubmenu>` inside a `PopoverContent`.
 */
export const PopoverSubmenu: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;
	const local = useSubmenuGroup();
	const group = React.use(SubmenuGroupContext) ?? local;
	const id = React.useId();
	const triggerRef = React.useRef<HTMLButtonElement>(null);
	const popupRef = React.useRef<HTMLElement>(null);
	const isOpen = group.open?.id === id;
	const reason = isOpen ? (group.open?.reason ?? 'press') : 'press';
	const submenu = React.useMemo(
		() => ({ reason, group, id, triggerRef, popupRef }),
		[reason, group, id]
	);
	const markInside = useContextMenuOutside(isOpen ? () => group.hide(id) : null);
	useLeaveForOtherRows(isOpen ? submenu : null);
	return (
		<SubmenuContext value={submenu}>
			<PopoverInsideContext value={markInside}>
				<PopoverPrimitive.Root
					open={isOpen}
					onOpenChange={(next, details) => {
						if (next || (details.reason === 'trigger-press' && reason === 'hover')) {
							// A click on a row whose submenu a hover opened keeps it, now with the keys
							group.show(id, 'press');
						} else {
							group.hide(id);
						}
					}}
				>
					{children}
				</PopoverPrimitive.Root>
			</PopoverInsideContext>
		</SubmenuContext>
	);
};

/** The row that opens a `PopoverSubmenu`: a popover row with the current choice and `›` at its end */
export const PopoverSubTrigger: React.FC<TPopoverSubTriggerProps> = (props) => {
	const { value, isDisabled, className, children, ...rest } = props;
	const { group, id, triggerRef } = useSubmenu();
	return (
		<Row
			data-slot="popover-sub-trigger"
			className={cn(ROW_HOVER, className)}
			render={
				<PopoverPrimitive.Trigger
					ref={triggerRef}
					disabled={isDisabled}
					onPointerEnter={() => group.enter(id)}
					onPointerLeave={() => group.pass(id)}
					onPointerMove={(event) => takeHighlight(event.currentTarget)}
					onKeyDown={(event) => {
						if (event.key === 'ArrowRight') {
							event.preventDefault();
							group.show(id, 'press');
						}
					}}
					{...rest}
				/>
			}
		>
			{children}
			<SubmenuTrailing value={value} />
		</Row>
	);
};

export type TPopoverSubTriggerProps = TWithIsDisabled<
	Omit<PopoverPrimitive.Trigger.Props, 'value' | 'className'>
> & {
	className?: string;
	/** The current choice, shown before the `›`, such as "Table" */
	value?: React.ReactNode;
};

/**
 * The popover a `PopoverSubTrigger` opens beside its row. `closeOnClick` closes it as one of its rows is picked, for a
 * submenu of one choice, such as a date's format.
 */
export const PopoverSubContent: React.FC<TPopoverSubContentProps> = (props) => {
	const { closeOnClick = false, className, onKeyDown, onPointerEnter, onClick, ...rest } = props;
	const { reason, group, id, triggerRef, popupRef } = useSubmenu();
	const height = useSubmenuHeight(triggerRef, popoverList);
	return (
		<PopoverContent
			ref={(element) => {
				popupRef.current = element;
				const unbind = group.aim.bind(element);
				const unfit = height(element);
				return () => {
					if (popupRef.current === element) {
						popupRef.current = null;
					}
					unbind?.();
					unfit?.();
				};
			}}
			onClick={(event) => {
				onClick?.(event);
				if (
					closeOnClick &&
					event.target instanceof Element &&
					event.target.closest('[data-slot="popover-item"]') != null
				) {
					group.hide(id);
				}
			}}
			side="right"
			align="start"
			sideOffset={SUBMENU_OFFSET.side}
			alignOffset={SUBMENU_OFFSET.align}
			collisionPadding={SUBMENU_EDGE}
			collisionAvoidance={SUBMENU_COLLISIONS}
			// Opened by a hover, the keys stay where they were, as in a menu
			initialFocus={reason === 'hover' ? false : undefined}
			finalFocus={triggerRef}
			onPointerEnter={(event) => {
				group.stay();
				onPointerEnter?.(event);
			}}
			onKeyDown={(event) => {
				// ← closes it back to its row, but moves the caret in a field
				if (event.key === 'ArrowLeft' && !isTypingTarget(event.target)) {
					event.preventDefault();
					event.stopPropagation();
					group.hide(id);
				}
				onKeyDown?.(event);
			}}
			// It fits its rows, at least a menu's least width, as a menu's submenu does
			className={cn('min-w-(--w-menu-min) p-(--menu-inset)', className)}
			{...rest}
		/>
	);
};

export type TPopoverSubContentProps = Omit<
	TPopoverContentProps,
	| 'side'
	| 'align'
	| 'anchor'
	| 'sideOffset'
	| 'alignOffset'
	| 'collisionPadding'
	| 'collisionAvoidance'
> & {
	closeOnClick?: boolean;
};

/**
 * Closes an open submenu once the pointer is on another part of its popover, a row of any kind, such as a date
 * picker's Include time with its switch, a field or the calendar, after a moment, and later while the pointer still
 * heads for the submenu, see `useSubmenuAim`, as Base UI's menus and a Mac's do. Another `›` row opens its own
 * submenu instead, and the pointer leaving the popover altogether leaves the submenu open, as on a Mac. Without a
 * popover around it, such as a specimen in Settings › Components, everything but the row and its submenu counts.
 */
function useLeaveForOtherRows(submenu: TSubmenu | null): void {
	React.useEffect(() => {
		if (submenu == null) {
			return;
		}
		const { group, triggerRef, popupRef } = submenu;
		// Where the pointer was, so a leave starts once as it arrives on another part, not on every move there
		let wasElsewhere = false;
		const onMove = (event: PointerEvent): void => {
			const target = event.target instanceof Element ? event.target : null;
			const trigger = triggerRef.current;
			if (target == null || trigger == null) {
				return;
			}
			const menu = trigger.closest('[data-slot="popover"]');
			const isElsewhere =
				!trigger.contains(target) &&
				popupRef.current?.contains(target) !== true &&
				target.closest('[data-slot="popover-sub-trigger"]') == null &&
				(menu == null || menu.contains(target));
			if (isElsewhere && !wasElsewhere) {
				group.leave();
			}
			wasElsewhere = isElsewhere;
		};
		document.addEventListener('pointermove', onMove, { passive: true });
		return () => document.removeEventListener('pointermove', onMove);
	}, [submenu]);
}

// A submenu of a popover scrolls as a whole
function popoverList(popup: HTMLElement): HTMLElement {
	return popup;
}

// MARK: - Drill-ins

/**
 * The pages of a panel whose `›` rows replace its content, as Notion's View settings: the page shown, `go` to drill
 * into one and `back` to the one before. `reset` opens it on `root` again, as the panel closes.
 */
export function useDrillIn<GPage extends string>(root: GPage): TDrillIn<GPage> {
	const [pages, setPages] = React.useState<GPage[]>([root]);
	return {
		page: pages.at(-1) ?? root,
		isRoot: pages.length <= 1,
		go: (page) => setPages((shown) => [...shown, page]),
		back: () => setPages((shown) => (shown.length > 1 ? shown.slice(0, -1) : shown)),
		reset: () => setPages([root])
	};
}

export interface TDrillIn<GPage extends string> {
	page: GPage;
	isRoot: boolean;
	go: (page: GPage) => void;
	back: () => void;
	reset: () => void;
}

/**
 * A panel page's header, `← Title ×`: the page's title, `←` with it back to the page before, which the root has none
 * of, and × to close the panel. Every drill-in shows it, so each page says where it is and how to leave it, over a
 * line apart from the page's rows. Below the root, ← and the title are one `NavButton`, Back, as a Mac's navigation
 * back button carries the title it leads from, so its hover covers them and not the row; × is an icon button of its
 * own. Both are the popup's regular controls, so the header holds one height. An arrow, not a chevron, since the
 * page's rows open with `›`.
 */
export const PopoverHeader: React.FC<TPopoverHeaderProps> = (props) => {
	const { title, onBack, onClose, className } = props;
	const { labels } = useLibrary();
	return (
		<div
			data-slot="popover-header"
			className={cn(
				'border-separator mb-(--menu-inset) flex shrink-0 items-center gap-1 border-b-[0.5px] p-(--menu-inset)',
				className
			)}
		>
			{onBack != null ? (
				<>
					<h2 className="sr-only">{title}</h2>
					<NavButton
						title={<span aria-hidden>{title}</span>}
						label={labels.back}
						onClick={onBack}
						className="text-base-content min-w-0 gap-1 px-1.5 font-semibold"
					/>
				</>
			) : (
				<h2 className="text-base-content min-w-0 truncate px-2 text-sm font-semibold">{title}</h2>
			)}
			<IconButton data-close="" label={labels.close} onClick={onClose} className="ml-auto">
				<XIcon />
			</IconButton>
		</div>
	);
};

export interface TPopoverHeaderProps {
	title: string;
	/** Left out on the panel's root page */
	onBack?: () => void;
	onClose: () => void;
	className?: string;
}

/** A panel's row that drills into one of its pages, with the page's current value and `›` at its end */
export const PopoverDrillItem: React.FC<TPopoverDrillItemProps> = (props) => {
	const { value, children, ...rest } = props;
	return (
		<PopoverItem {...rest}>
			{children}
			<SubmenuTrailing value={value} />
		</PopoverItem>
	);
};

export type TPopoverDrillItemProps = Omit<TPopoverItemProps, 'isChecked' | 'value'> & {
	value?: React.ReactNode;
};
