import { ContextMenu as ContextMenuPrimitive } from '@base-ui/react/context-menu';
import { Menu as MenuPrimitive } from '@base-ui/react/menu';
import React from 'react';
import { CheckIcon } from '../display/icons';
import { Kbd } from '../display/Kbd';
import { SwitchMark } from '../input/Switch';
import {
	CHECKBOX_BOX,
	OVERLAY_FOOT,
	OVERLAY_FRAME,
	OVERLAY_ICON_SLOT,
	OVERLAY_LABEL,
	OVERLAY_LIST,
	OVERLAY_MOTION,
	OVERLAY_SEPARATOR,
	OVERLAY_SURFACE,
	PopupCloseContext,
	SUBMENU_COLLISIONS,
	useAnchorPressCloses,
	useComposedRef,
	usePopupActions,
	useSubmenuHeight,
	type TWithIsDisabled
} from '../internal';
import { cn, useWholeRowLists } from '../lib';
import { RememberFocus, useFocusReturn } from './focus-return';
import { usePortalContainer } from './portal-container';
import {
	Row,
	RowCheck,
	RowTrailing,
	SUBMENU_OFFSET,
	SubmenuTrailing,
	type TRowIntent
} from './Row';
import { isAimingAt, isPointerOver, useMenuAim, useSubmenuAim } from './submenu-aim';

/**
 * A dropdown menu. Compose it as
 * `<Menu><MenuTrigger render={<Button variant="ghost" />} /><MenuContent>…</MenuContent></Menu>`.
 * Its rows are the library's `Row` at AppKit's 24px; a leading icon is muted, shortcuts and values sit at the end.
 */
export const Menu: React.FC<TMenuProps> = (props) => {
	const actionsRef = usePopupActions(props.actionsRef);
	return (
		<PopupCloseContext value={actionsRef}>
			<MenuPrimitive.Root {...props} actionsRef={actionsRef} />
		</PopupCloseContext>
	);
};

export type TMenuProps = MenuPrimitive.Root.Props;

export const MenuTrigger: React.FC<TMenuTriggerProps> = (props) => {
	const { isDisabled, ...rest } = props;
	return <MenuPrimitive.Trigger data-slot="menu-trigger" disabled={isDisabled} {...rest} />;
};

export type TMenuTriggerProps = TWithIsDisabled<MenuPrimitive.Trigger.Props>;

export const MenuContent: React.FC<TMenuContentProps> = (props) => {
	const {
		side = 'bottom',
		align = 'start',
		sideOffset = 4,
		alignOffset,
		anchor,
		collisionAvoidance,
		finalFocus,
		className,
		children,
		ref,
		...rest
	} = props;
	// Closing gives focus back to what had it, see `useFocusReturn`
	const focusReturn = useFocusReturn();
	const ownRef = React.useRef<HTMLDivElement | null>(null);
	const popupRef = useComposedRef(ref, useWholeRowLists(), ownRef);
	// A press on its `anchor` closes it as one on its trigger does
	useAnchorPressCloses(anchor, ownRef);
	const aimMove = useMenuAim();
	return (
		<MenuPrimitive.Portal container={usePortalContainer()}>
			<MenuPrimitive.Positioner
				side={side}
				align={align}
				sideOffset={sideOffset}
				alignOffset={alignOffset}
				anchor={anchor}
				collisionAvoidance={collisionAvoidance}
				collisionPadding={12}
				className="z-(--z-overlay-content) outline-none"
			>
				<MenuPrimitive.Popup
					ref={popupRef}
					data-slot="menu"
					className={cn(MENU_POPUP, className)}
					finalFocus={finalFocus ?? focusReturn.finalFocus}
					onMouseMoveCapture={aimMove}
					{...rest}
				>
					<RememberFocus onOpen={focusReturn.remember} />
					<div role="presentation" data-menu-list="" className={OVERLAY_LIST}>
						{children}
					</div>
				</MenuPrimitive.Popup>
			</MenuPrimitive.Positioner>
		</MenuPrimitive.Portal>
	);
};

export type TMenuContentProps = MenuPrimitive.Popup.Props &
	Pick<
		MenuPrimitive.Positioner.Props,
		'side' | 'align' | 'sideOffset' | 'alignOffset' | 'anchor' | 'collisionAvoidance'
	>;

// A menu fits its rows, at least 160px wide, as AppKit's do
const MENU_POPUP = cn(
	OVERLAY_SURFACE,
	OVERLAY_MOTION,
	OVERLAY_FRAME,
	'min-w-(--w-menu-min) p-(--menu-inset)'
);

/** A row, the library's `Row` on Base UI's menu item. `intent="error"` makes its text red, on the same gray highlight. */
export const MenuItem: React.FC<TMenuItemProps> = (props) => {
	const { intent, isDisabled, className, children, ...rest } = props;
	return (
		<Row
			data-slot="menu-item"
			intent={intent}
			className={className}
			render={<MenuPrimitive.Item disabled={isDisabled} {...rest} />}
		>
			{children}
		</Row>
	);
};

export type TMenuItemProps = TWithIsDisabled<Omit<MenuPrimitive.Item.Props, 'className'>> & {
	intent?: TRowIntent;
	className?: string;
};

/** A row with a leading checkbox, for settings that are each on or off */
export const MenuCheckboxItem: React.FC<TMenuCheckableProps> = (props) => {
	const { isDisabled, className, children, ...rest } = props;
	return (
		<Row
			className={className}
			render={<MenuPrimitive.CheckboxItem disabled={isDisabled} {...rest} />}
		>
			<span className={OVERLAY_ICON_SLOT}>
				<MenuPrimitive.CheckboxItemIndicator
					keepMounted
					className={cn(CHECKBOX_BOX, 'size-3.5 [&>*]:hidden data-checked:[&>*]:block')}
				>
					<CheckIcon className="size-2.5 [--icon-stroke:var(--icon-stroke-check)]" />
				</MenuPrimitive.CheckboxItemIndicator>
			</span>
			{children}
		</Row>
	);
};

export type TMenuCheckableProps = TWithIsDisabled<
	Omit<MenuPrimitive.CheckboxItem.Props, 'className'>
> & {
	className?: string;
};

/**
 * A row with a switch at its end, like Notion's Full width and Lock page in a page's menu: a setting of what the menu
 * is for, which stays open as it flips
 */
export const MenuSwitchItem: React.FC<TMenuCheckableProps> = (props) => {
	const { isDisabled, className, children, ...rest } = props;
	return (
		<Row
			className={cn('group/switch', className)}
			render={<MenuPrimitive.CheckboxItem disabled={isDisabled} {...rest} />}
		>
			{children}
			<RowTrailing>
				<SwitchMark />
			</RowTrailing>
		</Row>
	);
};

/**
 * One choice of several, such as a view's layout. The chosen row shows a check at its end, so rows with icons
 * keep them lined up with the menu's other rows.
 */
export const MenuRadioGroup: React.FC<MenuPrimitive.RadioGroup.Props> = (props) => {
	return <MenuPrimitive.RadioGroup {...props} />;
};

export const MenuRadioItem: React.FC<TMenuRadioItemProps> = (props) => {
	const { isDisabled, className, children, ...rest } = props;
	return (
		<Row className={className} render={<MenuPrimitive.RadioItem disabled={isDisabled} {...rest} />}>
			{children}
			<RowTrailing>
				<MenuPrimitive.RadioItemIndicator className="flex">
					<RowCheck />
				</MenuPrimitive.RadioItemIndicator>
			</RowTrailing>
		</Row>
	);
};

export type TMenuRadioItemProps = TWithIsDisabled<
	Omit<MenuPrimitive.RadioItem.Props, 'className'>
> & {
	className?: string;
};

export const MenuGroup: React.FC<MenuPrimitive.Group.Props> = (props) => {
	return <MenuPrimitive.Group {...props} />;
};

/** A heading for a `MenuGroup` */
export const MenuLabel: React.FC<MenuPrimitive.GroupLabel.Props> = (props) => {
	const { className, ...rest } = props;
	return <MenuPrimitive.GroupLabel className={cn(OVERLAY_LABEL, className)} {...rest} />;
};

export const MenuSeparator: React.FC<MenuPrimitive.Separator.Props> = (props) => {
	const { className, ...rest } = props;
	return (
		<MenuPrimitive.Separator
			data-slot="menu-separator"
			className={cn(OVERLAY_SEPARATOR, className)}
			{...rest}
		/>
	);
};

/** The end of a row: a value such as "Default", or `<Kbd>` keys, see `RowTrailing` */
export const MenuTrailing = RowTrailing;

/**
 * A row's shortcut, such as ⌘N: at the label's 13 in the faint tone, as macOS's key equivalents, so it matches a value
 * such as "Default" at the same end; Notion sets its shortcuts a size smaller
 */
export const MenuShortcut: React.FC<{ children: string }> = (props) => {
	const { children } = props;
	return (
		<MenuTrailing>
			<Kbd className="text-faint text-sm">{children}</Kbd>
		</MenuTrailing>
	);
};

/**
 * The menu's last line, small and muted under a `MenuSeparator`, for what the menu says rather than does, such as the
 * app's version, with at most a link or two as `MenuFootLink`s. One line, as Notion's menus end in "Last edited by".
 */
export const MenuFoot: React.FC<React.ComponentProps<'div'>> = (props) => {
	const { className, ...rest } = props;
	return <div data-slot="menu-foot" className={cn(OVERLAY_FOOT, className)} {...rest} />;
};

/** A link in a `MenuFoot`, muted as the line until highlighted, and reached by ↓ as the menu's rows are */
export const MenuFootLink: React.FC<MenuPrimitive.Item.Props> = (props) => {
	const { className, ...rest } = props;
	return (
		<MenuPrimitive.Item
			className={cn(
				'hover:text-base-content data-highlighted:text-base-content rounded-(--radius-inline) outline-none data-highlighted:underline',
				className
			)}
			{...rest}
		/>
	);
};

/**
 * A row that opens a menu to its side. Compose it as `<MenuSubmenu><MenuSubTrigger /><MenuSubContent /></MenuSubmenu>`.
 * Base UI closes a submenu opened by hover once the pointer leaves its row and rests for a moment or slows down on
 * the way, quicker than macOS's menu aim; while the pointer still heads for the submenu, the close waits until it
 * rests, turns away or arrives, see `useSubmenuAim`.
 */
export const MenuSubmenu: React.FC<MenuPrimitive.SubmenuRoot.Props> = (props) => {
	const { open: openProp, defaultOpen = false, onOpenChange, ...rest } = props;
	const rowRef = React.useRef<HTMLElement | null>(null);
	const [openState, setOpenState] = React.useState(defaultOpen);
	const aim = useSubmenuAim();
	const change = (isOpen: boolean, details: MenuPrimitive.SubmenuRoot.ChangeEventDetails): void => {
		setOpenState(isOpen);
		onOpenChange?.(isOpen, details);
	};
	return (
		<SubmenuRowContext value={rowRef}>
			<MenuPrimitive.SubmenuRoot
				{...rest}
				open={openProp ?? openState}
				onOpenChange={(isOpen, details) => {
					const submenu = submenuOf(rowRef.current);
					if (!isOpen && details.reason === 'trigger-hover' && isAimingAt(submenu)) {
						aim.bind(submenu);
						aim.settle(() => {
							if (!isPointerOver(rowRef.current, submenu)) {
								change(false, details);
							}
						});
						return;
					}
					aim.cancel();
					change(isOpen, details);
				}}
			/>
		</SubmenuRowContext>
	);
};

/** The popup a submenu's row opens, which Base UI links to the row */
function submenuOf(row: HTMLElement | null): HTMLElement | null {
	const id = row?.getAttribute('aria-controls');
	return id == null ? null : document.getElementById(id);
}

// The submenu's row, which `MenuSubContent` sits level with, see `placeSubmenu`
const SubmenuRowContext = React.createContext<React.RefObject<HTMLElement | null> | null>(null);

export const MenuSubTrigger: React.FC<TMenuSubTriggerProps> = (props) => {
	const { value, isDisabled, className, children, ...rest } = props;
	const rowRef = React.use(SubmenuRowContext);
	return (
		<Row
			className={className}
			render={<MenuPrimitive.SubmenuTrigger ref={rowRef} disabled={isDisabled} {...rest} />}
		>
			{children}
			<SubmenuTrailing value={value} />
		</Row>
	);
};

export type TMenuSubTriggerProps = TWithIsDisabled<
	Omit<MenuPrimitive.SubmenuTrigger.Props, 'className' | 'ref'>
> & {
	className?: string;
	/** The current choice, shown before the chevron, such as "Recently updated" */
	value?: React.ReactNode;
};

/**
 * The menu a `MenuSubTrigger` opens beside its row, placed and sized by `placeSubmenu`. Its row is its trigger, or
 * `anchor` where the trigger is only a part of the row, such as a row's ⋯: it then sits beside the whole row, level
 * with it, as every submenu does.
 */
export const MenuSubContent: React.FC<TMenuSubContentProps> = (props) => {
	const { anchor, ...rest } = props;
	const triggerRef = React.use(SubmenuRowContext) ?? NO_ROW;
	const height = useSubmenuHeight(anchor ?? triggerRef, menuList);
	return (
		<MenuContent
			ref={height}
			side="right"
			align="start"
			sideOffset={SUBMENU_OFFSET.side}
			alignOffset={SUBMENU_OFFSET.align}
			anchor={anchor}
			collisionAvoidance={SUBMENU_COLLISIONS}
			{...rest}
		/>
	);
};

export type TMenuSubContentProps = Omit<
	TMenuContentProps,
	'side' | 'align' | 'sideOffset' | 'alignOffset' | 'anchor' | 'collisionAvoidance'
> & {
	/** The row it sits beside when that isn't its trigger, such as the row a ⋯ trigger sits at the end of */
	anchor?: React.RefObject<HTMLElement | null>;
};

const NO_ROW: React.RefObject<HTMLElement | null> = { current: null };

function menuList(popup: HTMLElement): HTMLElement {
	return popup.querySelector<HTMLElement>('[data-menu-list]') ?? popup;
}

/**
 * A menu at a point, such as where a row was right-clicked, with the same rows as `Menu`. Open while `at` is set;
 * `onClose` clears it. For rows of a list or table, where one menu serves every row. `at.owner`, the item the menu
 * belongs to, such as the right-clicked row, is marked with `data-context-open` while the menu is open, which draws
 * macOS's accent ring inside it, see `tokens.css`. Closing gives focus back to what had it, as `MenuContent` does,
 * and a key that closes it, Escape or Enter on a row, gives focus to the owner where it can take it.
 */
export const PointerMenu: React.FC<TPointerMenuProps> = (props) => {
	const { at, onClose, className, children } = props;
	// The owner outlives `at`, which is cleared as the menu starts to close, so a key that closed it gives it focus
	const ownerRef = React.useRef<Element | null>(null);
	const focusReturn = useFocusReturn(React.useCallback(() => ownerRef.current, []));
	const wholeRows = useWholeRowLists();
	const aimMove = useMenuAim();
	const anchor = React.useMemo(
		() => (at == null ? null : { getBoundingClientRect: () => new DOMRect(at.x, at.y, 0, 0) }),
		[at]
	);
	const owner = at?.owner ?? null;
	const actionsRef = usePopupActions<MenuPrimitive.Root.Actions>(undefined);
	const popupRef = React.useRef<HTMLDivElement | null>(null);
	const popupRefs = useComposedRef(wholeRows, popupRef);
	React.useEffect(() => {
		if (owner == null) {
			return;
		}
		ownerRef.current = owner;
		owner.setAttribute('data-context-open', '');
		return () => owner.removeAttribute('data-context-open');
	}, [owner]);
	return (
		<PopupCloseContext value={actionsRef}>
			<PointerMenuOwner owner={owner} popup={popupRef} />
			<MenuPrimitive.Root
				open={at != null}
				actionsRef={actionsRef}
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						onClose();
					}
				}}
			>
				<MenuPrimitive.Portal container={usePortalContainer()}>
					<MenuPrimitive.Positioner
						anchor={anchor}
						side="bottom"
						align="start"
						sideOffset={2}
						collisionPadding={12}
						className="z-(--z-overlay-content) outline-none"
					>
						<MenuPrimitive.Popup
							ref={popupRefs}
							data-slot="menu"
							className={cn(MENU_POPUP, className)}
							finalFocus={focusReturn.finalFocus}
							onMouseMoveCapture={aimMove}
						>
							<RememberFocus onOpen={focusReturn.remember} />
							<div role="presentation" data-menu-list="" className={OVERLAY_LIST}>
								{children}
							</div>
						</MenuPrimitive.Popup>
					</MenuPrimitive.Positioner>
				</MenuPrimitive.Portal>
			</MenuPrimitive.Root>
		</PopupCloseContext>
	);
};

/** The item a pointer menu belongs to is its trigger, so a press on it closes the menu, see `useAnchorPressCloses` */
const PointerMenuOwner: React.FC<{
	owner: Element | null;
	popup: React.RefObject<HTMLElement | null>;
}> = (props) => {
	useAnchorPressCloses(props.owner, props.popup);
	return null;
};

export interface TPointerMenuProps {
	/**
	 * Where the menu opens, in the window's coordinates, and the item it belongs to, marked while it is open; `null`
	 * closes it
	 */
	at: { x: number; y: number; owner?: Element | null } | null;
	onClose: () => void;
	className?: string;
	children: React.ReactNode;
}

/**
 * A menu at the pointer on right click, with the same rows as `Menu`. Its trigger is marked while it is open, as
 * `PointerMenu`'s owner is, see `tokens.css`, and closing gives focus back as `PointerMenu`'s does: to what had it, or
 * to the trigger when a key closed it.
 */
export const ContextMenu: React.FC<ContextMenuPrimitive.Root.Props> = (props) => {
	const triggerRef = React.useRef<HTMLElement | null>(null);
	return (
		<ContextTriggerContext value={triggerRef}>
			<ContextMenuPrimitive.Root {...props} />
		</ContextTriggerContext>
	);
};

// The trigger a `ContextMenuContent` belongs to, which a key that closes it gives focus to, see `useFocusReturn`
const ContextTriggerContext = React.createContext<React.RefObject<HTMLElement | null> | null>(null);

export const ContextMenuTrigger: React.FC<ContextMenuPrimitive.Trigger.Props> = (props) => {
	const triggerRef = React.use(ContextTriggerContext);
	return (
		<ContextMenuPrimitive.Trigger
			data-slot="context-menu-trigger"
			{...props}
			ref={(element: HTMLElement | null) => {
				if (triggerRef != null) {
					triggerRef.current = element;
				}
			}}
		/>
	);
};

export const ContextMenuContent: React.FC<ContextMenuPrimitive.Popup.Props> = (props) => {
	const { finalFocus, className, children, ref, ...rest } = props;
	const triggerRef = React.use(ContextTriggerContext);
	const popupRef = useComposedRef(ref, useWholeRowLists());
	const aimMove = useMenuAim();
	// Closing gives focus back to what had it, or by a key to the trigger, see `useFocusReturn`
	const focusReturn = useFocusReturn(
		React.useCallback(() => triggerRef?.current ?? null, [triggerRef])
	);
	return (
		<ContextMenuPrimitive.Portal container={usePortalContainer()}>
			<ContextMenuPrimitive.Positioner
				collisionPadding={12}
				className="z-(--z-overlay-content) outline-none"
			>
				<ContextMenuPrimitive.Popup
					ref={popupRef}
					data-slot="menu"
					className={cn(MENU_POPUP, className)}
					finalFocus={finalFocus ?? focusReturn.finalFocus}
					onMouseMoveCapture={aimMove}
					{...rest}
				>
					<RememberFocus onOpen={focusReturn.remember} />
					<div role="presentation" data-menu-list="" className={OVERLAY_LIST}>
						{children}
					</div>
				</ContextMenuPrimitive.Popup>
			</ContextMenuPrimitive.Positioner>
		</ContextMenuPrimitive.Portal>
	);
};
