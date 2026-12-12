import { baseName } from '../../workspace';
import type { TProperty } from '../database';
import { readLinks, readList, type TLinkedRow } from '../properties/format';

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
