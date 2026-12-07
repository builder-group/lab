import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import React from 'react';
import { cn, scrollIntoList } from '@/lib';
import { CheckIcon } from '../display/icons';
import { OVERLAY_ROW, OVERLAY_SURFACE } from './classes';
import type { TSubmenuAim } from './submenu-aim';

/**
 * The highlight of a list whose keys come from somewhere that keeps focus: a search field above it, or the editor,
 * which keeps the caret while the `/` menu shows. One keyboard model for every such list: ↑ and ↓ move the highlight,
 * past disabled rows, round from the last row to the first unless `isLooping` is off; the pointer highlights the row it
 * moves over; and the highlighted row is kept in view. The highlight goes back to `initial` whenever `resetKey`
 * changes, such as the query. Picking stays the caller's, since Enter, Tab or → mean different things per list.
 *
 * Keys can arrive faster than the list renders, such as ↓ and Enter pressed together in the editor. `move` and
 * `current` take the list as it is now through `live`, and read the highlight from a ref, not the last render.
 */
export function useListNavigation(options: TListNavigationOptions): TListNavigation {
	const { count, resetKey = null, initial = 0, isLooping = true, isDisabled, listRef } = options;
	const [chosen, setChosen] = React.useState<TChosen>({ key: resetKey, index: null });
	const chosenRef = React.useRef(chosen);

	const resolve = (from: TChosen, size: number, key: unknown): number => {
		const isEnabled = (index: number): boolean =>
			index >= 0 && index < size && isDisabled?.(index) !== true;
		const index = Object.is(from.key, key) ? from.index : null;
		if (index != null) {
			const clamped = Math.min(index, size - 1);
			if (isEnabled(clamped)) {
				return clamped;
			}
		}
		if (initial < 0) {
			return -1;
		}
		for (let at = Math.min(initial, size - 1); at >= 0 && at < size; at++) {
			if (isEnabled(at)) {
				return at;
			}
		}
		return -1;
	};

	const active = resolve(chosen, count, resetKey);

	const choose = (next: TChosen): void => {
		chosenRef.current = next;
		setChosen(next);
	};

	const navigation: TListNavigation = {
		active,
		current: (live) => resolve(chosenRef.current, live?.count ?? count, live?.resetKey ?? resetKey),
		setActive: (index, forKey) => {
			const key = forKey === undefined ? resetKey : forKey;
			const previous = chosenRef.current;
			if (previous.index !== index || !Object.is(previous.key, key)) {
				choose({ key, index });
			}
		},
		clear: () => choose({ key: resetKey, index: null }),
		move: (step, live) => {
			const size = live?.count ?? count;
			const key = live?.resetKey ?? resetKey;
			const enabled = Array.from({ length: size }, (_, index) => index).filter(
				(index) => isDisabled?.(index) !== true
			);
			if (!enabled.length) {
				return;
			}
			const at = enabled.indexOf(resolve(chosenRef.current, size, key));
			const next =
				at === -1
					? step > 0
						? 0
						: enabled.length - 1
					: isLooping
						? (at + step + enabled.length) % enabled.length
						: Math.max(0, Math.min(enabled.length - 1, at + step));
			choose({ key, index: enabled[next] ?? null });
		},
		row: (index, rowOptions) => ({
			'data-highlighted': index === active ? '' : undefined,
			'onPointerMove': () => navigation.setActive(index),
			'onPointerLeave': rowOptions?.isClearedOnLeave === true ? () => navigation.clear() : undefined
		})
	};

	React.useEffect(() => {
		scrollIntoList(listRef?.current ?? null, listRef?.current?.querySelector('[data-highlighted]'));
	}, [active, resetKey, listRef]);

	return navigation;
}

export interface TListNavigationOptions {
	/** How many rows the list has, in the order the keys walk them */
	count: number;
	/** The highlight goes back to `initial` whenever this changes, such as the query */
	resetKey?: unknown;
	/** The row highlighted until a key or the pointer picks one; -1 for none, as a menu opened by a click */
	initial?: number;
	/** ↓ on the last row goes to the first, as in menus; off for ⌘K, which stops at its ends */
	isLooping?: boolean;
	/** Rows the keys skip and the pointer can't highlight */
	isDisabled?: (index: number) => boolean;
	/** The list that scrolls, which keeps the highlighted row in view */
	listRef?: React.RefObject<HTMLElement | null>;
}

export interface TListNavigation {
	/** The highlighted row, -1 for none */
	active: number;
	/** The highlighted row for the list as it is now, which may be ahead of the last render */
	current: (live?: TLiveList) => number;
	/** Highlights `index`, for the list at `forKey` when it is about to change, such as a cleared query */
	setActive: (index: number, forKey?: unknown) => void;
	/** Back to `initial`, such as when the pointer leaves a menu that starts with nothing highlighted */
	clear: () => void;
	/** Moves the highlight by `step` rows, for ↓ (1) and ↑ (-1) */
	move: (step: number, live?: TLiveList) => void;
	/** The props a row needs for its highlight; spread them on a `ListRow` */
	row: (index: number, options?: { isClearedOnLeave?: boolean }) => TListRowNavigation;
}

/** A list as it is now, for keys that arrive before it renders */
export interface TLiveList {
	count: number;
	resetKey?: unknown;
}

export interface TListRowNavigation {
	'data-highlighted': '' | undefined;
	'onPointerMove': () => void;
	'onPointerLeave': (() => void) | undefined;
}

interface TChosen {
	key: unknown;
	/** `null` until a key or the pointer picks a row */
	index: number | null;
}

/**
 * A row of a list whose focus stays elsewhere, highlighted by `useListNavigation` through `data-highlighted`: the menu
 * row's look, 28px with a muted 14px icon. A press doesn't take focus, so typing goes on in the search field or the
 * editor. `isChecked` marks the current choice with a check at its end; `intent="error"` makes it red. It is a `div`
 * unless `render` says otherwise, such as a `label` around a checkbox.
 */
export const ListRow: React.FC<TListRowProps> = (props) => {
	const {
		intent = 'neutral',
		isChecked = false,
		isDisabled = false,
		render,
		className,
		children,
		...rest
	} = props;
	return useRender({
		defaultTagName: 'div',
		render,
		props: mergeProps<'div'>(
			{
				'role': 'option',
				'data-slot': 'list-row',
				'data-intent': intent,
				'data-disabled': isDisabled ? '' : undefined,
				'aria-disabled': isDisabled ? true : undefined,
				'onPointerDown': (event) => event.preventDefault(),
				'className': cn(OVERLAY_ROW, isChecked && 'pr-7', className),
				'children': (
					<>
						{children}
						{isChecked ? <CheckIcon className="text-base-content absolute right-2" /> : null}
					</>
				)
			} as React.ComponentProps<'div'>,
			rest
		)
	});
};

export type TListRowProps = Omit<useRender.ComponentProps<'div'>, 'onPointerLeave'> & {
	'intent'?: 'neutral' | 'error';
	/** The current choice, such as a block's own type in Turn into */
	'isChecked'?: boolean;
	'isDisabled'?: boolean;
	'data-highlighted'?: '' | undefined;
	'onPointerLeave'?: (() => void) | undefined;
};

/**
 * A submenu of a list whose focus stays elsewhere, such as the block menu's Turn into: beside the menu at its row's
 * height, `top` from the menu's top, just outside the menu's right edge, or its left one where the window has no room
 * on the right. It moves up as far as it needs to end inside the window, as Notion's do, and only what is taller than
 * the window scrolls. The menu's popup is its positioned parent; the menu's keys and pointer highlight its rows. The
 * menu's rows change what is highlighted and open through `aim.settle`, so a row crossed on the way here leaves it open.
 */
export const ListSubmenu: React.FC<TListSubmenuProps> = (props) => {
	const { label, top, aim, className, children } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const [place, setPlace] = React.useState<TSubmenuPlace>({ top, side: 'right' });
	// Measured again as its rows or its row change, since they change where it fits
	React.useLayoutEffect(() => {
		const element = ref.current;
		if (element == null) {
			return;
		}
		const menu = (element.offsetParent ?? element).getBoundingClientRect();
		const bottom = window.innerHeight - SUBMENU_EDGE;
		const side: TSubmenuPlace['side'] =
			menu.right + element.offsetWidth + SUBMENU_EDGE <= window.innerWidth ? 'right' : 'left';
		// A menu out of the window, such as a specimen in Settings › Components scrolled away, keeps it at its row
		const isShown = menu.top < bottom && menu.bottom > SUBMENU_EDGE;
		const shifted = isShown
			? Math.max(SUBMENU_EDGE - menu.top, Math.min(top, bottom - element.scrollHeight - menu.top))
			: top;
		const maxHeight = isShown ? bottom - menu.top - shifted : undefined;
		setPlace((current) =>
			current.top === shifted && current.maxHeight === maxHeight && current.side === side
				? current
				: { top: shifted, maxHeight, side }
		);
	}, [top, children]);
	return (
		<div
			ref={(element) => {
				ref.current = element;
				const unbind = aim.bind(element);
				return () => {
					ref.current = null;
					unbind();
				};
			}}
			role="listbox"
			aria-label={label}
			onPointerEnter={aim.cancel}
			data-side={place.side}
			style={{ top: place.top, maxHeight: place.maxHeight }}
			className={cn(
				OVERLAY_SURFACE,
				'absolute w-(--w-menu-sm) overflow-y-auto p-1',
				place.side === 'right' ? 'left-full ml-1' : 'right-full mr-1',
				className
			)}
		>
			{children}
		</div>
	);
};

export interface TListSubmenuProps {
	label: string;
	/** Its row's top, from the menu's top */
	top: number;
	/** The menu's `useSubmenuAim`, which its rows' changes go through */
	aim: TSubmenuAim;
	className?: string;
	children: React.ReactNode;
}

interface TSubmenuPlace {
	top: number;
	maxHeight?: number;
	side: 'right' | 'left';
}

// How far a submenu keeps from the window's edges
const SUBMENU_EDGE = 8;
