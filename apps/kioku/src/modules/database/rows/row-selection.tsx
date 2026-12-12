import React from 'react';
import { Marquee, trackMarquee, type TMarquee } from '@/components';

/**
 * The rows a view has selected, as Notion's: one owner per view, `DatabaseContent`, wherever the view shows, on its
 * database's page, in an inline database or a linked view, and for every layout. A table ticks rows by their
 * checkboxes and its cells' range, a board's cards, a list's rows and a gallery's cards by ⌘-click and Shift-click,
 * and every layout by a rectangle dragged from an empty place beside or below them.
 */
export class RowSelection {
	constructor(
		readonly selected: ReadonlySet<string>,
		private readonly select: (paths: ReadonlySet<string>) => void,
		private readonly shown: () => readonly string[],
		// The row picked last, which a Shift-click spans from, kept across renders
		private readonly anchor: { current: string | null }
	) {}

	/**
	 * A click on a row or card with ⌘, which adds it or takes it out, or with Shift, which adds every row from the one
	 * picked last as the view shows them. Answers whether the click picked, so a plain click opens the row instead.
	 */
	pick(path: string, press: { metaKey: boolean; shiftKey: boolean }): boolean {
		if (press.shiftKey) {
			const paths = this.shown();
			const anchor = this.anchor.current;
			const from = anchor == null ? -1 : paths.indexOf(anchor);
			const to = paths.indexOf(path);
			const next = new Set(this.selected);
			const span =
				from >= 0 && to >= 0 ? paths.slice(Math.min(from, to), Math.max(from, to) + 1) : [path];
			for (const each of span) {
				next.add(each);
			}
			this.anchor.current = path;
			this.select(next);
			return true;
		}
		if (press.metaKey) {
			const next = new Set(this.selected);
			if (!next.delete(path)) {
				next.add(path);
			}
			this.anchor.current = path;
			this.select(next);
			return true;
		}
		return false;
	}
}

export const RowSelectionContext = React.createContext<RowSelection | null>(null);

/**
 * A rectangle dragged from an empty place in the view's box, beside or below its rows, selects the rows and cards it
 * crosses, as the page's own rectangle selects blocks. A table's row counts once the rectangle crosses its height,
 * since the empty place beside it is its gutter; a card once the rectangle touches it. With ⌘ or Shift it adds to the
 * selection. Answers the press handler and the rectangle to draw.
 */
export function useRowMarquee(
	box: React.RefObject<HTMLElement | null>,
	selected: ReadonlySet<string>,
	onSelect: (paths: ReadonlySet<string>) => void
): { onPointerDown: (event: React.PointerEvent) => void; marquee: React.ReactNode } {
	const [shown, setShown] = React.useState<TMarquee | null>(null);
	const onPointerDown = (event: React.PointerEvent): void => {
		const target = event.target as Element;
		const root = box.current;
		// Only a press on the view itself, not one passed up the tree from a popup or the floating bar
		const isInView = root?.contains(target) === true;
		// Within the view, since a view block sits in the page's editable text
		const hit = target.closest(NOT_EMPTY);
		// A control that took the press, such as a drag's grip, keeps it
		const isTaken = event.defaultPrevented || (hit != null && root?.contains(hit) === true);
		if (event.button !== 0 || root == null || !isInView || isTaken) {
			return;
		}
		event.preventDefault();
		const kept = event.metaKey || event.shiftKey ? [...selected] : [];
		trackMarquee(
			{ x: event.clientX, y: event.clientY },
			{
				onBox: (drawn) => {
					setShown(drawn);
					onSelect(new Set([...kept, ...crossed(root, drawn)]));
				},
				onEnd: (isDrawn) => {
					setShown(null);
					if (isDrawn) {
						// The keys act on what it selected: Escape lets go, Backspace moves it to Trash
						root.focus({ preventScroll: true });
					} else if (kept.length === 0 && selected.size > 0) {
						// A click on an empty place lets go of the selection, as Notion's does
						onSelect(new Set());
					}
				}
			}
		);
	};
	return { onPointerDown, marquee: <Marquee box={shown} /> };
}

// What a press starts on that isn't an empty place: a row or card, a control, a field, a grip or the text of a cell
const NOT_EMPTY =
	'[data-row-path], button, a, input, textarea, select, [contenteditable="true"], [draggable="true"], [role="button"], [role="link"], [role="checkbox"], [role="columnheader"], [role="separator"], [role="toolbar"], [role="tab"], [role="dialog"], [role="menu"], [data-sortable-item], [data-slot="floating-bar"]';

// The rows the rectangle crosses, in the order they show
function crossed(root: HTMLElement, box: TMarquee): string[] {
	const top = Math.min(box.y0, box.y1);
	const bottom = Math.max(box.y0, box.y1);
	const left = Math.min(box.x0, box.x1);
	const right = Math.max(box.x0, box.x1);
	const paths = new Set<string>();
	for (const element of root.querySelectorAll<HTMLElement>('[data-row-path]')) {
		const rect = element.getBoundingClientRect();
		const isAcross = rect.bottom > top && rect.top < bottom;
		const isBeside = element.tagName === 'TR' || (rect.right > left && rect.left < right);
		const path = element.dataset['rowPath'];
		if (isAcross && isBeside && path != null) {
			paths.add(path);
		}
	}
	return [...paths];
}

/**
 * A card's or a list row's part in the selection: whether it is selected, which it shows in the accent's wash as a
 * table's selected row does, and `onPick`, for its click, which answers whether ⌘ or Shift picked it rather than
 * opened it
 */
export function useCardPick(path: string): {
	isSelected: boolean;
	onPick: (press: { metaKey: boolean; shiftKey: boolean }) => boolean;
} {
	const selection = React.use(RowSelectionContext);
	return {
		isSelected: selection?.selected.has(path) === true,
		onPick: (press) => selection?.pick(path, press) === true
	};
}

/** A selected card or list row: the accent's wash a table's selected row takes, stronger in dark */
export const SELECTED_CARD =
	'bg-[color:color-mix(in_oklab,var(--primary)_10%,var(--card-fill,var(--base-100)))]! dark:bg-[color:color-mix(in_oklab,var(--primary)_18%,var(--card-fill,var(--base-100)))]!';
