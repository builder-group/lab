import { baseName } from '../../workspace';
import type { TProperty } from '../database';
import { readLinks, readList, type TLinkedRow } from '../properties/format';

/**
 * A view's dragged `order` once the rows `moved` land in a group before `run.names[at]`, or after its last
 * name when `at` is its length; `null` where the rows known can't place them. The order names rows by file name, and
 * Rust puts the rows it names first in their group, in its order, and the rest after them by the view's sorts or
 * title, so only the order of a group's own names matters, and a list may hold every group's.
 *
 * Where `run` holds the group's every row, the order takes them all, as they show with the drop. Otherwise it changes
 * only near the drop, so the rows of a fetched window, such as a scrolled table's, never jump to the group's top:
 * the rows land after the nearest row above them that the order names, with the rows between, which follow it by
 * title, named too so they stay; before the row below them when it is named; or, from the group's first row, after
 * the rows above them.
 */
export function orderAfterDrop(
	order: readonly string[],
	run: TRowRun,
	moved: readonly string[],
	at: number
): string[] | null {
	const isMoved = new Set(moved);
	const shown = run.names.filter((name) => !isMoved.has(name));
	// The place among the rows that stay
	const place = run.names.slice(0, at).filter((name) => !isMoved.has(name)).length;
	const rest = order.filter((name) => !isMoved.has(name));
	if (run.isFromStart && run.isToEnd) {
		const names = [...shown.slice(0, place), ...moved, ...shown.slice(place)];
		const inRun = new Set(names);
		return [...rest.filter((name) => !inRun.has(name)), ...names];
	}
	const named = new Set(rest);
	for (let above = place - 1; above >= 0; above--) {
		const anchor = shown[above];
		if (anchor != null && named.has(anchor)) {
			return inserted(rest, rest.indexOf(anchor) + 1, [...shown.slice(above + 1, place), ...moved]);
		}
	}
	const below = shown[place];
	if (below != null && named.has(below)) {
		return inserted(rest, rest.indexOf(below), moved);
	}
	// From the group's first row and none above named, so the group has no named rows yet
	return run.isFromStart ? [...rest, ...shown.slice(0, place), ...moved] : null;
}

/** Rows of one group in the order they show, those known */
export interface TRowRun {
	names: string[];
	/** Whether `names` starts at the group's first row */
	isFromStart: boolean;
	/** Whether `names` ends at the group's last row */
	isToEnd: boolean;
}

function inserted(list: readonly string[], index: number, items: readonly string[]): string[] {
	return [...list.slice(0, index), ...items, ...list.slice(index)];
}

/** Whether rows dragged into another group can take its value, as for a board's columns or a table's groups */
export function isMovableGroup(property: TProperty | undefined): property is TProperty {
	return property != null && MOVABLE.has(property.type);
}

// Group types a row can be dragged between: the value it gets is the group's
const MOVABLE = new Set(['select', 'status', 'multi_select', 'checkbox', 'relation']);

/**
 * The value a row dropped into the group of `to` gets: the option itself, or for a multi-select or a relation the
 * list with the value of the group it left swapped for it, like Notion. `title` is the title of the group of `to`, a
 * relation's page.
 */
export function movedValue(
	property: TProperty,
	current: unknown,
	from: unknown,
	to: unknown,
	title: string | null = null
): unknown {
	if (property.type === 'checkbox') {
		return to === true || to === 1;
	}
	if (property.type === 'relation') {
		const linkOf = (row: TLinkedRow): string => pageLink(row.path ?? '');
		const rows = readLinks(current).filter((row) => linkOf(row) !== from);
		if (typeof to === 'string' && !rows.some((row) => linkOf(row) === to)) {
			const path = `${to.slice(2, -2)}.md`;
			rows.push({ path, title: title ?? baseName(path) });
		}
		return rows.length > 0 ? rows : null;
	}
	if (property.type !== 'multi_select') {
		return to;
	}
	const list = readList(current).filter((item) => item !== from);
	if (to != null && !list.includes(String(to))) {
		list.push(String(to));
	}
	return list.length > 0 ? list : null;
}

/** The link to the page at `path` as a relation's groups have it for their value */
export function pageLink(path: string): string {
	return `[[${path.replace(/\.md$/, '')}]]`;
}
