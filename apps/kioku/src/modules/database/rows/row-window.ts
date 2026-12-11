import type { Row, RowGroup, RowPage } from '@/environment';
import { readLinks } from '../properties/format';
import { groupKey } from './GroupHeader';
import type { THeldRow } from './HeldRowCx';
import { pageLink } from './row-order';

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
	/**
	 * A group's header; with sub-groups, a sub-group's is one level in (`parent`, its group), and its key is its
	 * group's and its own
	 */
	| {
			kind: 'group';
			group: RowGroup;
			key: string;
			isCollapsed: boolean;
			parent?: RowGroup;
	  }
	/** `index` is the row's position among all matching rows, in the index's order */
	| { kind: 'row'; index: number }
	/** A group's own "New page", which presets the group's value, and in a sub-group (`sub`) its value too */
	| { kind: 'new'; group: RowGroup; key: string; sub?: RowGroup };

/**
 * The lines a view shows, top to bottom: each group's header, then its rows unless the group is collapsed, of
 * the first `count` rows, and its "New page" once all its rows are shown, as Notion's grouped tables have. A group
 * with sub-groups holds their headers in its place, each with its rows and New page. The index sends rows in group
 * order, then sub-group order, so a group's rows follow the earlier groups'.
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
	for (const span of groupSpans(groups)) {
		const { group, sub, key, start, end } = span;
		if (span.isFirst) {
			items.push({
				kind: 'group',
				group,
				key: groupKey(group.value),
				isCollapsed: collapsed.has(groupKey(group.value))
			});
		}
		if (collapsed.has(groupKey(group.value))) {
			continue;
		}
		if (sub != null) {
			items.push({
				kind: 'group',
				group: sub,
				key,
				isCollapsed: collapsed.has(key),
				parent: group
			});
			if (collapsed.has(key)) {
				continue;
			}
		}
		pushRows(start, end);
		if (end <= count) {
			items.push(
				sub == null
					? { kind: 'new', group, key: `new:${key}` }
					: { kind: 'new', group, sub, key: `new:${key}` }
			);
		}
	}
	return items;
}

/**
 * A group's rows, or a sub-group's inside its group, among all matching rows: `start` to `end`, exclusive. `key` is
 * the group's, or its group's and its own for a sub-group, and `isFirst` marks its group's first span.
 */
export interface TGroupSpan {
	group: RowGroup;
	sub: RowGroup | null;
	key: string;
	start: number;
	end: number;
	isFirst: boolean;
}

/** The innermost groups the rows come in, in the index's order: the groups, or each one's sub-groups when it has some */
export function groupSpans(groups: readonly RowGroup[]): TGroupSpan[] {
	const spans: TGroupSpan[] = [];
	let start = 0;
	for (const group of groups) {
		const key = groupKey(group.value);
		if (group.groups == null) {
			spans.push({ group, sub: null, key, start, end: start + group.count, isFirst: true });
			start += group.count;
			continue;
		}
		if (!group.groups.length) {
			spans.push({ group, sub: null, key, start, end: start, isFirst: true });
		}
		group.groups.forEach((sub, i) => {
			const subKey = `${key}/${groupKey(sub.value)}`;
			spans.push({ group, sub, key: subKey, start, end: start + sub.count, isFirst: i === 0 });
			start += sub.count;
		});
	}
	return spans;
}

/** The rows `page`'s query lists: the matching ones, those in several groups once in each */
export function listedCount(page: RowPage): number {
	return page.groups?.reduce((sum, group) => sum + group.count, 0) ?? page.matching;
}

/** The row at `index` among all matching rows, when `page` holds it */
export function rowAt(page: RowPage, index: number): Row | undefined {
	return page.rows[index - page.offset];
}

/** The rows of `page` at `paths`, each once */
export function rowsAt(page: RowPage, paths: ReadonlySet<string>): Row[] {
	return page.rows.filter(
		({ path }, i) => paths.has(path) && page.rows.findIndex((row) => row.path === path) === i
	);
}

/** A value just set in a cell, shown until rows read after the write arrive */
export interface TCellEdit {
	path: string;
	name: string;
	value: unknown;
}

/** A value changed but not read back yet, which shows over the rows until they show the write */
export interface TPendingEdit extends TCellEdit {
	/** The rows' revision from which on they show the write, infinite while it runs */
	until: number;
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

/**
 * `page` with the rows at `paths`, in their order, moved before the row at index `before` among all matching rows, as
 * a drop puts them; `null` when `page` doesn't hold every row moved, or the place, so only Rust's answer can show it
 */
export function withMoved(page: RowPage, paths: readonly string[], before: number): RowPage | null {
	const at = before - page.offset;
	const moved = paths.flatMap((path) => page.rows.find((row) => row.path === path) ?? []);
	if (moved.length !== paths.length || at < 0 || at > page.rows.length) {
		return null;
	}
	const isMoved = (row: Row): boolean => paths.includes(row.path);
	const rows = [
		...page.rows.slice(0, at).filter((row) => !isMoved(row)),
		...moved,
		...page.rows.slice(at).filter((row) => !isMoved(row))
	];
	return { ...page, rows };
}

/**
 * `page` as rows dropped at `target` will read: the rows at `paths` moved before `target.before`, as `withMoved` puts
 * them, those from another group with their `values` for the new group and counted in it, and a group left empty gone
 * where the view hides empty groups, `hidesEmpty` for its groups and its sub-groups. `null` where `page` can't show it,
 * such as a row listed in two groups of a multi-select, so only Rust's answer can.
 */
export function withLanded(
	page: RowPage,
	paths: readonly string[],
	target: TRowDropAt,
	values: ReadonlyMap<string, Record<string, unknown>>,
	hidesEmpty: { groups: boolean; subGroups: boolean }
): RowPage | null {
	const moved = withMoved(page, paths, target.before);
	if (moved == null || page.groups == null || target.group == null) {
		return moved;
	}
	const groups: Record<string, number> = {};
	const subGroups: Record<string, number> = {};
	const count = (counts: Record<string, number>, key: string, by: number): void => {
		counts[key] = (counts[key] ?? 0) + by;
	};
	for (const path of paths) {
		const from = groupSpanAt(page.groups, rowIndex(page, path));
		if (from == null || page.rows.filter((row) => row.path === path).length > 1) {
			return null;
		}
		if (from.key === target.key) {
			continue;
		}
		count(groups, groupKey(from.group.value), -1);
		count(groups, groupKey(target.group.value), 1);
		if (from.sub != null) {
			count(subGroups, from.key, -1);
		}
		if (target.sub != null && target.key != null) {
			count(subGroups, target.key, 1);
		}
	}
	const recounted = (group: RowGroup, by: number, hides: boolean): RowGroup | null => {
		const next = group.count + by;
		return next === 0 && by < 0 && hides ? null : { ...group, count: next };
	};
	return {
		...moved,
		rows: moved.rows.map((row) => {
			const own = values.get(row.path);
			return own == null ? row : { ...row, properties: { ...row.properties, ...own } };
		}),
		groups: page.groups.flatMap((group) => {
			const key = groupKey(group.value);
			const next = recounted(group, groups[key] ?? 0, hidesEmpty.groups);
			if (next == null) {
				return [];
			}
			const subs = group.groups?.flatMap((sub) => {
				const shown = recounted(
					sub,
					subGroups[`${key}/${groupKey(sub.value)}`] ?? 0,
					hidesEmpty.subGroups
				);
				return shown == null ? [] : [shown];
			});
			return [subs == null ? next : { ...next, groups: subs }];
		})
	};
}

/**
 * `page` and its `count` of rows shown with the row a view holds, see `HeldRowCx`, once, below the row it was added
 * below, else last: after the rows shown, or after those of the group it was added in, also where the view's filters
 * leave it out. One added in no group is in the group the rows read have it in, else its value's. A kept row is where
 * the rows read list it, and only one they no longer list is put back.
 */
export function withHeld(
	page: RowPage,
	held: THeldInPage,
	count: number
): { page: RowPage; count: number } {
	const { row, isAt } = held;
	const others = page.rows.filter((each) => !isAt(each.path));
	const listed = page.rows.length - others.length;
	if (held.isKept && listed > 0) {
		return { page, count };
	}
	const matching = page.matching + (listed > 0 ? 0 : 1);
	let index = count - listed;
	let groups = page.groups ?? null;
	if (groups != null) {
		const spans = page.rows.flatMap((each, i) =>
			isAt(each.path) ? (groupSpanAt(page.groups, page.offset + i) ?? []) : []
		);
		for (const { group, sub } of spans) {
			groups = withCount(groups, group.value, sub?.value, -1);
		}
		const span = spans[0];
		const { value, sub } =
			held.group ??
			(span != null ? { value: span.group.value, sub: span.sub?.value } : heldGroup(held));
		groups = withCount(groups, value, sub, 1);
		const key = groupKey(value);
		const own = groupSpans(groups).find(
			(s) =>
				groupKey(s.group.value) === key &&
				(s.sub == null || groupKey(s.sub.value) === groupKey(sub))
		);
		index = held.isKept ? (own?.start ?? 0) : (own?.end ?? matching) - 1;
	} else if (held.isKept) {
		index = 0;
	}
	const above = others.findIndex((each) => each.path === held.below);
	const at = above >= 0 ? above + 1 : index - page.offset;
	// Beyond the rows fetched, its line is blank until they are
	const isFetched = at >= 0 && at <= others.length;
	return {
		page: {
			...page,
			rows: isFetched ? [...others.slice(0, at), row, ...others.slice(at)] : others,
			matching,
			total: Math.max(page.total, matching),
			groups
		},
		count: count - listed + 1
	};
}

/** Where `page` shows `row`, for one a view may keep there, see `HeldRowCx.write` */
export function keptPlace(
	page: RowPage | null,
	row: Row
): Pick<THeldRow, 'group' | 'below' | 'properties'> | undefined {
	const at = page?.rows.findIndex((each) => each.path === row.path) ?? -1;
	if (page == null || at < 0) {
		return undefined;
	}
	const span = groupSpanAt(page.groups, page.offset + at);
	const isFirst = page.offset + at === (span?.start ?? 0);
	return {
		group: span == null ? null : { value: span.group.value, sub: span.sub?.value },
		below: isFirst ? null : (page.rows[at - 1]?.path ?? null),
		properties: row.properties
	};
}

/** The values of the group and the sub-group the held row goes in: those it was added in, else its own */
export function heldGroup(held: THeldInPage): { value: unknown; sub: unknown } {
	const valueOf = (name: string): unknown => {
		const value = held.row.properties[name];
		const [linked] = readLinks(value);
		return linked?.path != null ? pageLink(linked.path) : Array.isArray(value) ? value[0] : value;
	};
	return (
		held.group ?? {
			value: held.groupBy == null ? null : valueOf(held.groupBy),
			sub: held.subGroupBy == null ? undefined : valueOf(held.subGroupBy)
		}
	);
}

/** The row a view holds, as `withHeld` puts it among the rows */
export interface THeldInPage {
	row: Row;
	/** Whether the row read at `path` is the one held, which can still be read at a path it had */
	isAt: (path: string) => boolean;
	/** The values of the group and sub-group it was added in, `null` for one added in none */
	group: { value: unknown; sub: unknown } | null;
	/** The path of the row it was added below, `null` for one added last, or one kept first */
	below: string | null;
	/** Whether it only keeps its place, should the rows read no longer list it */
	isKept: boolean;
	/** The properties the view groups and sub-groups by */
	groupBy: string | null;
	subGroupBy: string | null;
}

// `groups` with `by` more rows in the group of `value`, and in its sub-group of `sub` where it has some, which a group
// that isn't among them joins as the last
function withCount(
	groups: readonly RowGroup[],
	value: unknown,
	sub: unknown,
	by: number
): RowGroup[] {
	const key = groupKey(value);
	const isThere = groups.some((group) => groupKey(group.value) === key);
	const last: RowGroup = {
		value: value ?? null,
		title: null,
		count: 0,
		groups: sub === undefined ? null : []
	};
	return (isThere ? groups : [...groups, last]).map((group) => {
		if (groupKey(group.value) !== key) {
			return group;
		}
		const subs = group.groups == null ? null : withCount(group.groups, sub, undefined, by);
		return { ...group, count: group.count + by, groups: subs };
	});
}

/**
 * Where the row at `path` is among all matching rows, `-1` when `page` doesn't hold it. One in several groups is
 * where it is listed in the one of `group`, a key as `groupKeyAt` gives it, else where it comes first.
 */
export function rowIndex(page: RowPage, path: string, group: string | null = null): number {
	let first = -1;
	for (const [at, row] of page.rows.entries()) {
		const index = at + page.offset;
		if (row.path !== path) {
			continue;
		}
		if (group == null || groupKeyAt(page.groups, index) === group) {
			return index;
		}
		first = first < 0 ? index : first;
	}
	return first;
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
	let range: Omit<TRowDropAt, 'before'> = {
		group: null,
		sub: null,
		key: null,
		start: 0,
		end: matching
	};
	if (groups != null) {
		const header = items.slice(0, line).findLast((item) => item.kind === 'group');
		if (header?.kind !== 'group') {
			return null;
		}
		// Under a group's header, above its first sub-group's, a drop goes into that first sub-group
		const span = groupSpans(groups).find(
			(s) => s.key === header.key || (s.isFirst && groupKey(s.group.value) === header.key)
		);
		if (span != null) {
			range = { group: span.group, sub: span.sub, key: span.key, start: span.start, end: span.end };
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
	/** The sub-group inside `group`, `null` without sub-groups */
	sub: RowGroup | null;
	/** The innermost group's key, as `groupSpans` gives it, `null` without grouping */
	key: string | null;
	/** Where the group's rows start and end among all matching rows, `end` exclusive */
	start: number;
	end: number;
	/** The index among all matching rows of the row the dropped rows go before */
	before: number;
}

/**
 * The key of the innermost group holding the row at `index` among all matching rows, as `groupSpans` gives it,
 * `null` without grouping
 */
export function groupKeyAt(
	groups: readonly RowGroup[] | null | undefined,
	index: number
): string | null {
	return groupSpanAt(groups, index)?.key ?? null;
}

/** The innermost group holding the row at `index` among all matching rows, `null` without grouping */
export function groupSpanAt(
	groups: readonly RowGroup[] | null | undefined,
	index: number
): TGroupSpan | null {
	if (groups == null) {
		return null;
	}
	return groupSpans(groups).find((s) => index >= s.start && index < s.end) ?? null;
}
