// Notion's lines: a hairline under and right of every body cell, the last row's too, so the rows are a grid open at
// its sides, and a cell's edges are there to aim at
export const CELL_LINE = 'border-separator border-r';

// A row's cells on the table's fill, opaque as it is, and without a hover fill, as Notion's
export const BODY_ROW =
	'group [&>td]:bg-(--table-fill) [&>td]:border-base-content/9 [&>td]:border-b';

/*
 * A cell, or a header's or a calculation's control, that the keys or focus scroll into view stops clear of the pinned
 * Name column, `--name-width` wide, rather than under it, where it would count as in view and stay hidden
 */
export const NAME_CLEAR = 'scroll-ml-(--name-width)';

// Name stays in place while the other columns scroll sideways, with a hairline and a soft shadow at its edge
// once something is under it
export const PINNED =
	'sticky left-0 z-[1] group-data-[scrolled]/grid:shadow-[inset_-0.5px_0_0_color-mix(in_oklab,var(--base-content)_17%,transparent),8px_0_8px_-8px_oklch(0%_0_0/0.16)] dark:group-data-[scrolled]/grid:shadow-[inset_-0.5px_0_0_color-mix(in_oklab,var(--base-content)_17%,transparent),8px_0_8px_-8px_oklch(0%_0_0/0.5)]';
