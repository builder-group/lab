import {
	conditionsFor,
	DEFAULT_VIEW,
	RELATIVE_DAYS,
	STATUS_GROUPS,
	TITLE,
	type TDatabaseSchema,
	type TFilterNode,
	type TProperty,
	type TSort,
	type TView,
	type TViewType
} from './database';
import type { TEmbedSpec } from './embed';
import { filterRoot, groupOf, isCondition, RELATIVE_DATES } from './filters';
import { formatDay } from './format';

/*
 * Views and database.yaml changes in words, for reviewing a change, such as an agent's, without reading YAML:
 * "Gallery · Date is within next 7 days · sorted by Date, newest first".
 */

const LAYOUTS: Record<TViewType, string> = {
	table: 'Table',
	board: 'Board',
	list: 'List',
	gallery: 'Gallery'
};

// Operators a property's type doesn't offer in the filter editor, such as one written by hand
const OPERATOR_WORDS: Record<string, string> = {
	is: 'is',
	is_not: 'is not',
	contains: 'contains',
	above: 'is above',
	below: 'is below',
	on_or_after: 'is on or after',
	on_or_before: 'is on or before',
	is_empty: 'is empty',
	is_not_empty: 'is not empty',
	in_group: 'is in group',
	within: 'is within'
};

/** A filter or group in words: "Date is on or after today", "(Status is empty or Name contains <<)" */
export function describeFilter(node: TFilterNode, properties: TProperty[]): string {
	if (!isCondition(node)) {
		const group = groupOf(node);
		const joined = group.items
			.map((n) => describeFilter(n, properties))
			.join(group.conjunction === 'all' ? ' and ' : ' or ');
		return group.items.length > 1 ? `(${joined})` : joined;
	}
	const property = properties.find((p) => p.name === node.property);
	const type = property?.type ?? (node.property === TITLE ? 'title' : 'text');
	if (type === 'checkbox' && node.op === 'is') {
		return `${node.property} is ${node.value === true || node.value === 'true' ? 'checked' : 'unchecked'}`;
	}
	const condition = conditionsFor(type).find((c) => c.op === node.op);
	// "Is relative to today" reads as "is within next 7 days" in a sentence
	const words =
		(node.op === 'within' ? OPERATOR_WORDS[node.op] : condition?.label.toLowerCase()) ??
		OPERATOR_WORDS[node.op] ??
		node.op.replaceAll('_', ' ');
	const hasValue = node.op !== 'is_empty' && node.op !== 'is_not_empty';
	return hasValue
		? `${node.property} ${words} ${valueWords(node.op, node.value, property)}`
		: `${node.property} ${words}`;
}

function valueWords(op: string, value: unknown, property: TProperty | undefined): string {
	if (value == null || value === '') {
		return '…';
	}
	if (op === 'between' && typeof value === 'object' && !Array.isArray(value)) {
		const span = value as { start?: unknown; end?: unknown };
		return `${dayLabel(String(span.start ?? ''))} and ${dayLabel(String(span.end ?? ''))}`;
	}
	if (Array.isArray(value)) {
		return value.map((v) => valueWords(op, v, property)).join(' or ');
	}
	const text = String(value);
	if (op === 'within') {
		return RELATIVE_DATES.find((d) => d.value === text)?.label.toLowerCase() ?? text;
	}
	if (op === 'in_group') {
		return STATUS_GROUPS.find((g) => g.group === text)?.label ?? text;
	}
	if (text === 'this' && property?.type === 'relation') {
		return 'this page';
	}
	const isDate =
		property?.type === 'date' || property?.type === 'created' || property?.type === 'edited';
	return isDate && !RELATIVE_DAYS.has(text) ? formatDay(text) : text;
}

/** A filter's day: "Today" for a relative day, "27 Nov 2026" for a date */
export function dayLabel(value: string): string {
	return RELATIVE_DAYS.has(value)
		? `${value[0]?.toUpperCase()}${value.slice(1)}`
		: formatDay(value);
}

/** "Date, newest first", in words that fit the property's type */
function describeSort(sort: TSort, properties: TProperty[]): string {
	const type = properties.find((p) => p.name === sort.property)?.type;
	const [ascending, descending] =
		type === 'date' || type === 'created' || type === 'edited'
			? ['oldest first', 'newest first']
			: type === 'number' || type === 'rollup' || type === 'formula'
				? ['lowest first', 'highest first']
				: type === 'checkbox'
					? ['unchecked first', 'checked first']
					: type == null || type === 'text' || type === 'url' || type === 'email'
						? ['A → Z', 'Z → A']
						: ['ascending', 'descending'];
	return `${sort.property}, ${sort.descending ? descending : ascending}`;
}

/**
 * The parts of a view in words: layout, filter, sort, grouping and shown properties. `parts` limits it to the
 * ones a block sets, for an embedded view.
 */
export function viewParts(
	view: Partial<TView>,
	properties: TProperty[],
	parts: ReadonlySet<'type' | 'filter' | 'sort' | 'group' | 'columns'> = ALL_PARTS
): string[] {
	const words: string[] = [];
	if (parts.has('type')) {
		words.push(LAYOUTS[view.type ?? 'table']);
	}
	const root = filterRoot({ ...DEFAULT_VIEW, ...view });
	if (parts.has('filter') && root.items.length > 0) {
		words.push(
			root.items
				.map((n) => describeFilter(n, properties))
				.join(root.conjunction === 'all' ? ' and ' : ' or ')
		);
	}
	const sorts = view.sorts ?? [];
	if (parts.has('sort') && sorts.length > 0) {
		words.push(`sorted by ${sorts.map((s) => describeSort(s, properties)).join(', then ')}`);
	}
	if (parts.has('group')) {
		const hidden = (view.groupBy?.hidden ?? []).map((v) =>
			v == null ? `no ${view.groupBy?.property ?? 'value'}` : String(v)
		);
		const hiding =
			(view.groupBy?.hideEmpty === true ? ', hiding empty groups' : '') +
			(hidden.length > 0 ? `, hiding ${hidden.join(', ')}` : '');
		// A block can turn its view's grouping off
		words.push(
			view.groupBy == null ? 'not grouped' : `grouped by ${view.groupBy.property}${hiding}`
		);
	}
	if (parts.has('columns') && view.columns != null) {
		words.push(
			view.columns.length > 0 ? `shows ${view.columns.join(', ')}` : 'shows no properties'
		);
	}
	return words;
}

const ALL_PARTS = new Set(['type', 'filter', 'sort', 'group', 'columns'] as const);

/** A saved view in words: "Gallery · Date is within next 7 days · sorted by Date, newest first" */
export function describeView(view: TView, properties: TProperty[]): string {
	const parts = new Set(ALL_PARTS);
	if (view.groupBy == null) {
		parts.delete('group');
	}
	return viewParts(view, properties, parts).join(' · ');
}

/**
 * A ` ```kioku-view ` block in words: its database and view, then what the block sets itself, such as
 * "Media › To consume · Gallery · Status is Not started"
 */
export function describeEmbed(spec: TEmbedSpec, properties: TProperty[]): string {
	const parts = new Set<'type' | 'filter' | 'sort' | 'group' | 'columns'>(['filter']);
	if (spec.type != null) {
		parts.add('type');
	}
	if (spec.sorts != null) {
		parts.add('sort');
	}
	if (spec.groupBy !== undefined) {
		parts.add('group');
	}
	if (spec.columns != null) {
		parts.add('columns');
	}
	const view: Partial<TView> = {
		...(spec.type != null ? { type: spec.type } : {}),
		filters: spec.filters.filters,
		...(spec.filters.groups != null ? { groups: spec.filters.groups } : {}),
		...(spec.sorts != null ? { sorts: spec.sorts } : {}),
		...(spec.groupBy != null ? { groupBy: spec.groupBy } : {}),
		...(spec.columns != null ? { columns: spec.columns } : {})
	};
	// The database by its name, as the sidebar shows it, not its folder path
	const title = `${spec.database?.split('/').at(-1) ?? 'No database'} › ${spec.view ?? 'All'}`;
	return [title, ...viewParts(view, properties, parts)].join(' · ');
}

export interface TSchemaChange {
	/** "Adds views", "Changes view Inbox", "Removes properties", "Reorders views" */
	label: string;
	/** What it was and becomes, in words, for a change of one view, property or setting */
	before?: string;
	after?: string;
	/** For adds: each new view or property in words */
	items?: { name: string; words: string }[];
}

/**
 * What a change to database.yaml does to its properties, views and default template, in words, from the file
 * before and after as Rust reads them (`check_database`). Comments and formatting aren't described; the raw YAML
 * shows them.
 */
export function describeSchemaChange(old: TDatabaseSchema, next: TDatabaseSchema): TSchemaChange[] {
	// A file that doesn't parse reads as empty, which would say every property and view is removed
	const isUnread = (schema: TDatabaseSchema): boolean =>
		schema.diagnostics.some((d) => d.kind === 'syntax');
	if (isUnread(old) || isUnread(next)) {
		return [];
	}
	// Without saved views a database reads with one that shows every row
	const views = (schema: TDatabaseSchema): TView[] => schema.views.filter((v) => !isShowAll(v));
	const changes = [
		...describeList('property', 'properties', old.properties, next.properties, (p) =>
			describeProperty(p)
		),
		...describeList('view', 'views', views(old), views(next), (v) =>
			describeView(v, next.properties)
		)
	];
	if (old.defaultTemplate !== next.defaultTemplate) {
		changes.push({
			label: 'Changes the default template',
			before: old.defaultTemplate ?? 'none',
			after: next.defaultTemplate ?? 'none'
		});
	}
	return changes;
}

// The view Rust gives a database without saved views
function isShowAll(view: TView): boolean {
	const isPlain = view.type == null && view.groups == null && view.groupBy == null;
	return (
		view.name === 'All' &&
		isPlain &&
		view.columns == null &&
		!view.filters.length &&
		!view.sorts.length
	);
}

function describeList<T extends { name: string }>(
	one: string,
	many: string,
	before: T[],
	after: T[],
	words: (item: T) => string
): TSchemaChange[] {
	const names = (items: T[]): string[] => items.map((i) => i.name);
	const added = after.filter((a) => !before.some((b) => b.name === a.name));
	const removed = before.filter((b) => !after.some((a) => a.name === b.name));
	const changes: TSchemaChange[] = [];
	if (added.length > 0) {
		changes.push({
			label: `Adds ${added.length === 1 ? one : many}: ${names(added).join(', ')}`,
			items: added.map((item) => ({ name: item.name, words: words(item) }))
		});
	}
	for (const item of after) {
		const was = before.find((b) => b.name === item.name);
		if (was != null && words(was) !== words(item)) {
			changes.push({
				label: `Changes ${one} ${item.name}`,
				before: words(was),
				after: words(item)
			});
		}
	}
	if (removed.length > 0) {
		changes.push({
			label: `Removes ${removed.length === 1 ? one : many}: ${names(removed).join(', ')}`
		});
	}
	const kept = (items: T[]): string =>
		names(items)
			.filter((n) => before.some((b) => b.name === n) && after.some((a) => a.name === n))
			.join('\n');
	if (kept(before) !== kept(after)) {
		changes.push({ label: `Reorders ${many}` });
	}
	return changes;
}

/** "Status (status: Not started, In progress, Done)", "Pillar (relation to Pillars)" */
export function describeProperty(property: TProperty): string {
	const type = property.type.replaceAll('_', '-');
	const details =
		property.options != null
			? `: ${property.options.join(', ')}`
			: property.type === 'relation' && property.database != null
				? ` to ${property.database.split('/').at(-1)}`
				: property.type === 'formula' && property.formula != null
					? `: ${property.formula}`
					: property.type === 'rollup' && property.relation != null
						? `: ${property.function ?? 'show'} of ${property.relation} › ${property.property ?? ''}`
						: '';
	return `${property.name} (${type}${details})`;
}
