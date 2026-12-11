import type React from 'react';
import { cn } from '@/lib';

// Notion's lines: a hairline under and right of every body cell, the last row's too, so the rows are a grid open at
// its sides, and a cell's edges are there to aim at. Without Show vertical lines the right one is clear, keeping its
// width so no column moves.
export const CELL_LINE =
	'border-separator border-r group-data-[no-lines]/grid:border-r-transparent';

// A row's cells on the table's fill, opaque as it is, and without a hover fill, as Notion's
export const BODY_ROW =
	'group [&>td]:bg-(--table-fill) [&>td]:border-base-content/9 [&>td]:border-b';

/** A table's New page and Load more are as tall as its rows, see `FootRow` */
export const TABLE_FOOT_ROW = '[--foot-row:var(--content-table-row)]';

/*
 * A cell whose text wraps: one line, of text or of option pills, which stand 2px over and under their line, fits the
 * row's height as an unwrapped cell's does, so wrapping a table moves no row of one line, and each further line adds
 * its own height, as Notion's
 */
export const WRAPPED_CELL =
	'min-h-(--content-table-row) py-[calc((var(--content-table-row)-1lh)/2-2px)]';

/*
 * A cell that the keys scroll into view stops clear of the frozen columns, `--frozen-width` wide, rather than under
 * them, where it would count as in view and stay hidden. A frozen one is always in view.
 */
export const FROZEN_CLEAR = 'scroll-ml-(--frozen-width)';

/**
 * What keeps a cell of `column`, Name being 0, in place where the first `frozen` columns stay while the others scroll
 * sideways, with a hairline and a soft shadow at the last one's edge once something is under it; `null` for one that
 * scrolls. Where each stays is the table's, `frozenStyle`.
 */
export function frozenCell(column: number, frozen: number): TFrozenCell | null {
	if (column >= frozen) {
		return null;
	}
	return {
		className: cn(
			'sticky z-[1]',
			column === frozen - 1 && 'group-data-[scrolled]/grid:shadow-pinned'
		),
		style: { left: `var(--frozen-${String(column)})` }
	};
}

export interface TFrozenCell {
	className: string;
	style: React.CSSProperties;
}

/** Where the first `frozen` columns stay, for their cells, and how wide they are together, by every column's `widths` */
export function frozenStyle(widths: readonly number[], frozen: number): React.CSSProperties {
	const style: Record<string, string> = {};
	let left = 0;
	widths.slice(0, frozen).forEach((width, column) => {
		style[`--frozen-${String(column)}`] = `${String(left)}px`;
		left += width;
	});
	return { ...style, '--frozen-width': `${String(left)}px` } as React.CSSProperties;
}
