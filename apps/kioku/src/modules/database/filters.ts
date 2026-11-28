import type { TFilterOp } from '@/environment';
import {
	conditionsFor,
	TITLE,
	type TFilter,
	type TFilterGroup,
	type TFilterNode,
	type TProperty,
	type TView
} from './database';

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

/** The view with its filter replaced; And keeps conditions as a plain list, which reads best in YAML */
export function withFilterRoot(view: TView, root: TFilterRoot): TView {
	const { groups: _groups, ...rest } = view;
	if (root.conjunction === 'any' && root.items.length > 0) {
		return { ...rest, filters: [], groups: [{ any: root.items }] };
	}
	const filters = root.items.filter(isCondition);
	const groups = root.items.filter((item): item is TFilterGroup => !isCondition(item));
	return { ...rest, filters, ...(groups.length > 0 ? { groups } : {}) };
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
export function countConditions(view: TView): number {
	const count = (node: TFilterNode): number =>
		isCondition(node) ? 1 : groupOf(node).items.reduce((sum, n) => sum + count(n), 0);
	return filterRoot(view).items.reduce((sum, n) => sum + count(n), 0);
}

/** A filter for a property with its first condition and no value yet */
export function newFilter(property: string, properties: TProperty[]): TFilter {
	const type =
		property === TITLE ? 'title' : (properties.find((p) => p.name === property)?.type ?? 'text');
	const first = conditionsFor(type)[0];
	return { property, op: first?.op ?? 'contains', value: first?.value ?? null };
}

/** Relative dates for `within`, in Notion's words */
export const RELATIVE_DATES: { value: string; label: string }[] = [
	{ value: 'today', label: 'Today' },
	{ value: 'yesterday', label: 'Yesterday' },
	{ value: 'tomorrow', label: 'Tomorrow' },
	{ value: 'this_week', label: 'This week' },
	{ value: 'last_week', label: 'Last week' },
	{ value: 'next_week', label: 'Next week' },
	{ value: 'this_month', label: 'This month' },
	{ value: 'last_month', label: 'Last month' },
	{ value: 'this_quarter', label: 'This quarter' },
	{ value: 'last_quarter', label: 'Last quarter' },
	{ value: 'past_7_days', label: 'Past 7 days' },
	{ value: 'past_30_days', label: 'Past 30 days' },
	{ value: 'past_90_days', label: 'Past 90 days' },
	{ value: 'next_7_days', label: 'Next 7 days' },
	{ value: 'next_30_days', label: 'Next 30 days' },
	{ value: 'this_year', label: 'This year' },
	{ value: 'past_year', label: 'Past year' }
];

/** Conditions that need no value besides the one they carry */
export function needsValue(op: TFilterOp): boolean {
	return op !== 'is_empty' && op !== 'is_not_empty';
}
