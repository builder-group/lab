// Notion's lines: a hairline under and right of every body cell, the last row's too, so the rows are a grid open at
// its sides, and a cell's edges are there to aim at. Without Show vertical lines the right one is clear, keeping its
// width so no column moves.
export const CELL_LINE =
	'border-separator border-r group-data-[no-lines]/grid:border-r-transparent';

// A row's cells on the table's fill, opaque as it is, and without a hover fill, as Notion's
export const BODY_ROW =
	'group [&>td]:bg-(--table-fill) [&>td]:border-base-content/9 [&>td]:border-b';

/*
 * A cell, or a header's or a calculation's control, that the keys or focus scroll into view stops clear of the pinned
 * Name column, `--name-width` wide, rather than under it, where it would count as in view and stay hidden
 */
/*
 * A cell whose text wraps: one line, of text or of option pills, which stand 2px over and under their line, fits the
 * row's height as an unwrapped cell's does, so wrapping a table moves no row of one line, and each further line adds
 * its own height, as Notion's
 */
export const WRAPPED_CELL =
	'min-h-(--content-table-row) py-[calc((var(--content-table-row)-1lh)/2-2px)]';

export const NAME_CLEAR = 'scroll-ml-(--name-width)';

// Name stays in place while the other columns scroll sideways, with a hairline and a soft shadow at its edge
// once something is under it
export const PINNED =
	'sticky left-0 z-[1] group-data-[scrolled]/grid:shadow-[inset_-0.5px_0_0_color-mix(in_oklab,var(--base-content)_17%,transparent),8px_0_8px_-8px_oklch(0%_0_0/0.16)] dark:group-data-[scrolled]/grid:shadow-[inset_-0.5px_0_0_color-mix(in_oklab,var(--base-content)_17%,transparent),8px_0_8px_-8px_oklch(0%_0_0/0.5)]';
