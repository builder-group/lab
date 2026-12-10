import { WINDOWS, type FilterOp } from '@/environment';
import {
	defaultOp,
	TITLE,
	type TFilter,
	type TFilterGroup,
	type TFilterNode,
	type TProperty,
	type TPropertyType,
	type TView
} from '../database';
import type { TViews } from '../properties/PropertyMenu';

export type TConjunction = 'all' | 'any';

/**
 * A view's filter as Notion's advanced filter shows it: one list joined by And or Or, whose items are
 * conditions or groups. In database.yaml a plain `filter:` list is And, and a lone `any:` group is Or.
 */
export interface TFilterRoot {
	conjunction: TConjunction;
	items: TFilterNode[];
}

export function filterRoot(view: TView): TFilterRoot {
	const groups = view.groups ?? [];
	const only = groups[0];
	if (!view.filters.length && groups.length === 1 && only != null) {
		return 'any' in only
			? { conjunction: 'any', items: only.any }
			: { conjunction: 'all', items: only.all };
	}
	return { conjunction: 'all', items: [...view.filters, ...groups] };
}

export function isCondition(node: TFilterNode): node is TFilter {
	return 'op' in node;
}

export function groupOf(node: TFilterGroup): TFilterRoot {
	return 'any' in node
		? { conjunction: 'any', items: node.any }
		: { conjunction: 'all', items: node.all };
}

export function toGroup(root: TFilterRoot): TFilterGroup {
	return root.conjunction === 'any' ? { any: root.items } : { all: root.items };
}

/** Conditions in a view's filter, also inside groups, for the Filter button's label */
function countConditions(view: TView): number {
	const count = (node: TFilterNode): number =>
		isCondition(node) ? 1 : groupOf(node).items.reduce((sum, n) => sum + count(n), 0);
	return filterRoot(view).items.reduce((sum, n) => sum + count(n), 0);
}

/** A property's type as filters see it, `title` for the page title */
export function filterType(property: string, properties: TProperty[]): TPropertyType | 'title' {
	return property === TITLE
		? 'title'
		: (properties.find((p) => p.name === property)?.type ?? 'text');
}

/** A filter for a property with Notion's first condition for its type and no value yet */
export function newFilter(property: string, properties: TProperty[]): TFilter {
	return { property, op: defaultOp(filterType(property, properties)), value: null };
}

/**
 * The advanced filter: the view's `any:` and `all:` groups, which Notion shows as one "N rules" chip beside
 * the simple filters' chips. One group is its rules; several are rules joined by And.
 */
export function advancedRoot(view: TView): TFilterRoot {
	const groups = view.groups ?? [];
	const only = groups[0];
	return groups.length === 1 && only != null
		? groupOf(only)
		: { conjunction: 'all', items: groups };
}

/** The view with its advanced filter replaced; an advanced filter without rules is removed */
export function withAdvancedRoot(view: TView, root: TFilterRoot): TView {
	const { groups: _groups, ...rest } = view;
	return root.items.length === 0 ? rest : { ...rest, groups: [toGroup(root)] };
}

/** Conditions in the advanced filter, also inside its groups, for its chip */
export function countRules(view: TView): number {
	return countConditions({ ...view, filters: [] });
}

/** The filters of the saved view a view block shows, which hide rows under the block's own, those waiting left out */
export function savedFilters(views: Pick<TViews, 'saved'>): TView | null {
	const view = views.saved?.view;
	return view == null ? null : { ...view, filters: view.filters.filter(isActive) };
}

/** How many filters hide rows, the view's own and, in a view block, those of the saved view it shows */
export function countFilters(views: Pick<TViews, 'view' | 'saved'>): number {
	const saved = savedFilters(views);
	const of = (view: TView): number => view.filters.length + countRules(view);
	return of(views.view) + (saved == null ? 0 : of(saved));
}

/** A filter that filters: one with a value, or one needing none such as "Is empty" */
export function isActive(filter: TFilter): boolean {
	if (!needsValue(filter.op)) {
		return true;
	}
	const { value } = filter;
	return value != null && value !== '' && !(Array.isArray(value) && value.length === 0);
}

/** The values a filter holds, one or several ticked options */
export function filterValues(value: unknown): string[] {
	if (value == null || value === '') {
		return [];
	}
	return Array.isArray(value) ? value.map(String) : [String(value)];
}

/** Ticked options as a filter stores them: one as itself, several as a list, none as no value */
export function fromValues(values: string[]): unknown {
	return values.length === 0 ? null : values.length === 1 ? values[0] : values;
}

/** Notion's words for a sort's two directions, by the property's type */
export function sortDirections(type: TPropertyType | 'title'): [string, string] {
	switch (type) {
		case 'number':
		case 'rollup':
		case 'formula':
			return ['Sort low → high', 'Sort high → low'];
		case 'date':
		case 'created':
		case 'edited':
			return ['Sort old → new', 'Sort new → old'];
		case 'checkbox':
			return ['Sort unchecked → checked', 'Sort checked → unchecked'];
		case 'title':
		case 'text':
		case 'url':
		case 'email':
		case 'phone':
			return ['Sort A → Z', 'Sort Z → A'];
		default:
			return ['Sort ascending', 'Sort descending'];
	}
}

/** Relative dates for `within` as Rust takes them, in Notion's words: "past_7_days" is "Past 7 days" */
export const RELATIVE_DATES: { value: string; label: string }[] = WINDOWS.map((value) => ({
	value,
	label: relativeWords(value)
}));

/** A relative date's or day's word as Notion says it: "one_week_ago" is "One week ago" */
export function relativeWords(name: string): string {
	const words = name.replaceAll('_', ' ');
	return `${words[0]?.toUpperCase() ?? ''}${words.slice(1)}`;
}

/**
 * The filter with another condition. Its value stays while the new condition takes the same kind of value, such as
 * "is" to "is not", and is cleared for another kind, such as a date to a relative period.
 */
export function withOperator(filter: TFilter, op: FilterOp): TFilter {
	const kind = (o: string): string =>
		o === 'in_group' || o === 'within' || o === 'between' ? o : 'value';
	const keepsValue = kind(op) === kind(filter.op) && needsValue(op);
	return { ...filter, op, value: keepsValue ? filter.value : null };
}

/** Conditions that need no value besides the one they carry */
export function needsValue(op: FilterOp): boolean {
	return op !== 'is_empty' && op !== 'is_not_empty';
}
