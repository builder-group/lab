import { useEventCallback } from 'feature-react/state';
import React from 'react';
import type { RowPage } from '@/environment';
import { tokenPx } from '@/lib';
import { useWorkspace } from '../../../workspace';
import { TITLE, type TProperty } from '../../database';
import { useHeld } from '../../use-held';
import { COLUMN_MIN, columnWidth, END_CELL, frozenColumns, nameWidth } from './column-widths';

/**
 * The table's column widths. Columns take their type's width and Name fits the titles first fetched, then keeps its
 * width, as Notion's columns do, rather than shifting while rows scroll into view or a sort brings others. A column
 * dragged to a width keeps it in the view, `widths`, and the one being dragged follows the pointer. A table wider
 * than its place, also in a page's column, scrolls sideways in `scrollRef` with every column, like Notion's inline
 * tables, and `shown` says which columns are near the visible part.
 */
export function useColumnWidths(options: TColumnWidthsOptions): TColumnWidths {
	const { folder, page, columns, frozen, onResizeColumn, scrollRef } = options;
	// The view's widths, and a width let go of until the view shows it, see `useHeld`
	const [widths, holdWidths] = useHeld(options.widths);
	const workspace = useWorkspace();
	const fetchedWidth = React.useMemo(
		() =>
			nameWidth(
				page.rows.map((row) => workspace.tree.pageTitle(row.path)),
				measureTitle
			),
		[page.rows, workspace.tree]
	);
	const settledTitle = useSettledWidth(folder, fetchedWidth, page.rows.length > 0);
	// At least as wide as the header's icon and 14px name with their padding, so a name such as Start never cuts off
	const naturalWidths = React.useMemo(
		() =>
			columns.map((property) =>
				Math.max(
					columnWidth(property.type),
					Math.min(220, Math.ceil(measureTitle(property.name)) + HEADER_ROOM)
				)
			),
		[columns]
	);
	const [dragged, setDragged] = React.useState<{ name: string; width: number } | null>(null);
	const title = dragged?.name === TITLE ? dragged.width : (widths?.[TITLE] ?? settledTitle);
	const others = React.useMemo(
		() =>
			columns.map((property, i) =>
				dragged?.name === property.name
					? dragged.width
					: (widths?.[property.name] ?? naturalWidths[i] ?? 0)
			),
		[columns, naturalWidths, widths, dragged]
	);
	const resize = useEventCallback((name: string, width: number, isDone: boolean): void => {
		if (!isDone) {
			setDragged({ name, width });
			return;
		}
		setDragged(null);
		const at = columns.findIndex((p) => p.name === name);
		const natural = name === TITLE ? settledTitle : (naturalWidths[at] ?? width);
		// A click on the edge, without a drag, writes nothing
		if (width !== (widths?.[name] ?? natural)) {
			holdWidths({ ...widths, [name]: width });
			onResizeColumn?.(name, width);
		}
	});
	const all = React.useMemo(() => [title, ...others], [title, others]);
	const minWidths = React.useMemo(
		// Notion's columns go down to 100px; a type narrower than that, such as a checkbox, to its own width
		() => [settledTitle, ...naturalWidths].map((natural) => Math.min(COLUMN_MIN, natural)),
		[settledTitle, naturalWidths]
	);
	const shown = useShownColumns(scrollRef, all, frozen);
	return {
		title,
		others,
		all,
		minWidths,
		total: others.reduce((sum, w) => sum + w, title) + END_CELL,
		resize: onResizeColumn == null ? null : resize,
		shown
	};
}

interface TColumnWidthsOptions {
	folder: string;
	page: RowPage;
	/** The shown properties after the title, in order */
	columns: TProperty[];
	/** Columns dragged to a width of their own, the view's `widths`, `title` for the title */
	widths: Readonly<Partial<Record<string, number>>> | null | undefined;
	/** How many columns the view freezes, Name the first */
	frozen: number;
	/** Keeps a column's width after its edge is dragged; `null` where the widths can't be kept */
	onResizeColumn: ((name: string, width: number) => void) | null;
	/** The rows' sideways scrolling */
	scrollRef: React.RefObject<HTMLElement | null>;
}

interface TColumnWidths {
	/** The title column's width in px */
	title: number;
	/** Each of `columns`' widths in px */
	others: readonly number[];
	/** Every column's width, the title first */
	all: readonly number[];
	/** The narrowest each column can be dragged to, the title first */
	minWidths: readonly number[];
	/** The table's width at the least, its end cell included */
	total: number;
	/** Follows a column's edge being dragged and its release; `null` where the widths can't be kept */
	resize: ((name: string, width: number, isDone: boolean) => void) | null;
	shown: TShownColumns;
}

/**
 * The first and last of the columns after the title near the visible part, how many stay frozen, the title the first,
 * see `frozenColumns`, and `update`, which follows a scroll
 */
interface TShownColumns {
	first: number;
	last: number;
	frozen: number;
	update: () => void;
}

// A header's room beside its name: its 16px icon, the gap after it and the cell's padding
const HEADER_ROOM = 40;

// Room beyond each side of a table's visible part whose columns render too, so a sideways scroll shows them at once
const COLUMN_OVERSCAN = 480;

/**
 * The columns after the title that are near the visible part of a table scrolling sideways in `ref`, by their
 * widths, so each row renders only those cells and leaves the rest to one empty cell each side. A wide database
 * such as an imported tracker has 25 columns or more, of which a screen shows a few, and rows scrolling in rendered
 * all of them. `update` follows a sideways scroll.
 */
function useShownColumns(
	ref: React.RefObject<HTMLElement | null>,
	all: readonly number[],
	frozenCount: number
): TShownColumns {
	const [shown, setShown] = React.useState<Omit<TShownColumns, 'update'> | null>(null);
	const update = useEventCallback((): void => {
		const box = ref.current;
		if (box == null) {
			return;
		}
		const from = box.scrollLeft - COLUMN_OVERSCAN;
		const to = box.scrollLeft + box.clientWidth + COLUMN_OVERSCAN;
		const [title = 0, ...widths] = all;
		let first = widths.length;
		let last = -1;
		let left = title;
		widths.forEach((width, i) => {
			if (left + width > from && left < to) {
				first = Math.min(first, i);
				last = i;
			}
			left += width;
		});
		// A table that isn't drawn, as in a tab behind, has no width
		const frozen = frozenColumns(all, frozenCount, box.clientWidth || Infinity);
		setShown((current) =>
			current?.first === first && current.last === last && current.frozen === frozen
				? current
				: { first, last, frozen }
		);
	});
	React.useLayoutEffect(() => {
		update();
		const box = ref.current;
		if (box == null) {
			return;
		}
		const observer = new ResizeObserver(update);
		observer.observe(box);
		return () => observer.disconnect();
	}, [ref, update, all, frozenCount]);
	return {
		first: shown?.first ?? 0,
		last: shown?.last ?? all.length - 2,
		frozen: shown?.frozen ?? Math.min(frozenCount, all.length),
		update
	};
}

/** The first `width` measured since `key` changed, so the Name column keeps its width while rows change */
function useSettledWidth(key: string, width: number, isMeasured: boolean): number {
	const [settled, setSettled] = React.useState<{ key: string; width: number } | null>(null);
	if (isMeasured && settled?.key !== key) {
		setSettled({ key, width });
	}
	return settled?.key === key ? settled.width : width;
}

let titleContext: CanvasRenderingContext2D | null = null;
// The room before a row's title, its icon, `--icon-row`, and the `gap-1.5` after it, and the sizes it was measured at
let titleLead = 0;
let titleScales = '';

/**
 * A row title's width in px, in the medium weight and page text size the Name column shows it in, after the row's icon
 * and gap. It measures again once Interface size or Page text size changes.
 */
function measureTitle(text: string): number {
	const root = document.documentElement;
	const scales = `${root.style.getPropertyValue('--ui-scale')} ${root.style.getPropertyValue('--page-text-scale')}`;
	if (titleContext == null || titleScales !== scales) {
		titleScales = scales;
		titleLead = tokenPx('--icon-row') + 1.5 * tokenPx('--spacing');
		titleContext ??= document.createElement('canvas').getContext('2d');
		if (titleContext != null) {
			titleContext.font = `500 ${String(tokenPx('--content-table'))}px ${getComputedStyle(document.body).fontFamily}`;
		}
	}
	return (titleContext?.measureText(text).width ?? text.length * 8) + titleLead;
}
