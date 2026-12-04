import type { Row, RowGroup, RowPage } from '@/environment';
import { groupKey } from './GroupHeader';

/**
 * Rows a long table fetches beyond those in view on either side, so the rows scrolling into view are there
 * already and scrolling queries the index again only every half of it
 */
export const ROW_MARGIN = 100;

/**
 * The rows to fetch while rows `start` to `end` (exclusive) are in view: `current` while it holds them with half
 * the margin to spare, else a window reaching `ROW_MARGIN` beyond them
 */
export function rowWindow(current: TRowWindow | null, start: number, end: number): TRowWindow {
	const spare = ROW_MARGIN / 2;
	const isHeld =
		current != null &&
		start >= (current.offset === 0 ? 0 : current.offset + spare) &&
		end <= current.offset + current.limit - spare;
	if (isHeld) {
		return current;
	}
	const offset = Math.max(0, start - ROW_MARGIN);
	return { offset, limit: end + ROW_MARGIN - offset };
}

export interface TRowWindow {
	offset: number;
	limit: number;
}

export type TRowItem =
	| { kind: 'group'; group: RowGroup; key: string; isCollapsed: boolean }
	/** `index` is the row's position among all matching rows, in the index's order */
	| { kind: 'row'; index: number }
	/** A group's own "New page", which presets the group's value */
	| { kind: 'new'; group: RowGroup; key: string };

/**
 * The lines a view shows, top to bottom: each group's header, then its rows unless the group is collapsed, of
 * the first `count` rows, and its "New page" once all its rows are shown, as Notion's grouped tables have. The
 * index sends rows in group order, so a group's rows follow the earlier groups'.
 */
export function rowItems(
	groups: readonly RowGroup[] | null | undefined,
	count: number,
	collapsed: ReadonlySet<string>
): TRowItem[] {
	const items: TRowItem[] = [];
	const pushRows = (from: number, to: number): void => {
		for (let index = from; index < Math.min(to, count); index++) {
			items.push({ kind: 'row', index });
		}
	};
	if (groups == null) {
		pushRows(0, count);
		return items;
	}
	let start = 0;
	for (const group of groups) {
		const key = groupKey(group.value);
		const isCollapsed = collapsed.has(key);
		items.push({ kind: 'group', group, key, isCollapsed });
		if (!isCollapsed) {
			pushRows(start, start + group.count);
			if (start + group.count <= count) {
				items.push({ kind: 'new', group, key: `new:${key}` });
			}
		}
		start += group.count;
	}
	return items;
}

/** The row at `index` among all matching rows, when `page` holds it */
export function rowAt(page: RowPage, index: number): Row | undefined {
	return page.rows[index - page.offset];
}

/** A value just set in a cell, shown until rows read after the write arrive */
export interface TCellEdit {
	path: string;
	name: string;
	value: unknown;
}

/** `page` with `edits` laid over its rows; rows without an edit keep their identity, so they don't render again */
export function withEdits(page: RowPage, edits: readonly TCellEdit[]): RowPage {
	if (!edits.length) {
		return page;
	}
	let isChanged = false;
	const rows = page.rows.map((row) => {
		const own = edits.filter((edit) => edit.path === row.path);
		if (!own.length) {
			return row;
		}
		isChanged = true;
		const properties = { ...row.properties };
		for (const edit of own) {
			properties[edit.name] = edit.value;
		}
		return { ...row, properties };
	});
	return isChanged ? { ...page, rows } : page;
}

/** Where the row at `path` is among all matching rows, `-1` when `page` doesn't hold it */
export function rowIndex(page: RowPage, path: string): number {
	const found = page.rows.findIndex((row) => row.path === path);
	return found < 0 ? -1 : found + page.offset;
}

/**
 * Where rows dropped before line `line` of `items` land: their group, `null` without grouping, its rows' range among
 * all matching rows, and the index of the row they go before; `null` above the first group
 */
export function rowDropAt(
	items: readonly TRowItem[],
	groups: readonly RowGroup[] | null | undefined,
	matching: number,
	line: number
): TRowDropAt | null {
	let range: Omit<TRowDropAt, 'before'> = { group: null, key: null, start: 0, end: matching };
	if (groups != null) {
		const header = items.slice(0, line).findLast((item) => item.kind === 'group');
		if (header?.kind !== 'group') {
			return null;
		}
		let start = 0;
		for (const group of groups) {
			if (group === header.group) {
				range = { group, key: header.key, start, end: start + group.count };
			}
			start += group.count;
		}
	}
	const next = items[line];
	const previous = items[line - 1];
	const before =
		next?.kind === 'row'
			? next.index
			: previous?.kind === 'row'
				? previous.index + 1
				: previous?.kind === 'new'
					? range.end
					: range.start;
	return { ...range, before };
}

export interface TRowDropAt {
	group: RowGroup | null;
	/** The group's key, `null` without grouping */
	key: string | null;
	/** Where the group's rows start and end among all matching rows, `end` exclusive */
	start: number;
	end: number;
	/** The index among all matching rows of the row the dropped rows go before */
	before: number;
}

/** The key of the group holding the row at `index` among all matching rows, `null` without grouping */
export function groupKeyAt(
	groups: readonly RowGroup[] | null | undefined,
	index: number
): string | null {
	if (groups == null) {
		return null;
	}
	let start = 0;
	for (const group of groups) {
		start += group.count;
		if (index < start) {
			return groupKey(group.value);
		}
	}
	return null;
}
