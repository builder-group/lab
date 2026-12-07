import type { TProperty } from '../database';
import { readList } from '../properties/format';

/**
 * A view's dragged `order` once the rows titled `moved` land in a group before `run.titles[at]`, or after its last
 * title when `at` is its length; `null` where the rows known can't place them. The order names rows by title, and
 * Rust puts the rows it names first in their group, in its order, and the rest after them by the view's sorts or
 * title, so only the order of a group's own titles matters, and a list may hold every group's.
 *
 * Where `run` holds the group's every row, the order takes them all, as they show with the drop. Otherwise it changes
 * only near the drop, so the rows of a fetched window, such as a scrolled table's, never jump to the group's top:
 * the rows land after the nearest row above them that the order names, with the rows between, which follow it by
 * title, named too so they stay; before the row below them when it is named; or, from the group's first row, after
 * the rows above them. A new row is the same drop at the end of its group.
 */
export function orderAfterDrop(
	order: readonly string[],
	run: TRowRun,
	moved: readonly string[],
	at: number
): string[] | null {
	const isMoved = new Set(moved);
	const shown = run.titles.filter((title) => !isMoved.has(title));
	// The place among the rows that stay
	const place = run.titles.slice(0, at).filter((title) => !isMoved.has(title)).length;
	const rest = order.filter((title) => !isMoved.has(title));
	if (run.isFromStart && run.isToEnd) {
		const titles = [...shown.slice(0, place), ...moved, ...shown.slice(place)];
		const inRun = new Set(titles);
		return [...rest.filter((title) => !inRun.has(title)), ...titles];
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
	titles: string[];
	/** Whether `titles` starts at the group's first row */
	isFromStart: boolean;
	/** Whether `titles` ends at the group's last row */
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
const MOVABLE = new Set(['select', 'status', 'multi_select', 'checkbox']);

/**
 * The value a row dropped into the group of `to` gets: the option itself, or for a multi-select the list with the
 * value of the group it left swapped for it, like Notion
 */
export function movedValue(
	property: TProperty,
	current: unknown,
	from: unknown,
	to: unknown
): unknown {
	if (property.type === 'checkbox') {
		return to === true || to === 1;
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
