import { dateText, NEAR_DAYS } from '@/lib';
import {
	conditionsFor,
	DEFAULT_VIEW,
	isDateType,
	isDaySpan,
	RELATIVE_DAYS,
	STATUS_GROUPS,
	TITLE,
	type TDatabaseSchema,
	type TFilter,
	type TFilterNode,
	type TProperty,
	type TSort,
	type TView,
	type TViewType
} from './database';
import type { TEmbedSpec } from './embed';
import {
	filterRoot,
	filterValues,
	groupOf,
	isCondition,
	needsValue,
	RELATIVE_DATES
} from './filters';
import { describeRepeat } from './repeat';
import type { TRepeat } from './template-settings';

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
	const condition = conditionsFor(type).find((c) => c.op === node.op);
	// "Is relative to today" reads as "is within next 7 days" in a sentence
	const words =
		(node.op === 'within' ? OPERATOR_WORDS[node.op] : condition?.label.toLowerCase()) ??
		OPERATOR_WORDS[node.op] ??
		node.op.replaceAll('_', ' ');
	return needsValue(node.op)
		? `${node.property} ${words} ${filterValueText(node, property, 'sentence')}`
		: `${node.property} ${words}`;
}

/**
 * A filter chip's operator and value in Notion's words: "is" · "GREAT, OKAY", "≥" · "5", "is within" · "This week",
 * and "is empty" without a value. Three values or more read as their count, "3 options". `value` is `null` when the
 * filter needs none, or waits for one.
 */
export function chipWords(
	filter: TFilter,
	property: TProperty | undefined
): { operator: string; value: string | null } {
	const type = filter.property === TITLE ? 'title' : (property?.type ?? 'text');
	if (type === 'checkbox') {
		return { operator: 'is', value: filterValueText(filter, property) };
	}
	const condition = conditionsFor(type).find((c) => c.op === filter.op);
	const isNumber = type === 'number' || type === 'rollup' || type === 'formula';
	// A status group and a relative date read as the value: "is Complete", "is within This week"
	const operator =
		filter.op === 'in_group'
			? 'is'
			: filter.op === 'within'
				? 'is within'
				: isNumber
					? (condition?.label ?? OPERATOR_WORDS[filter.op] ?? filter.op)
					: (condition?.label.toLowerCase() ??
						OPERATOR_WORDS[filter.op] ??
						filter.op.replaceAll('_', ' '));
	const values = filterValues(filter.value);
	if (!needsValue(filter.op) || !values.length) {
		return { operator, value: null };
	}
	const text = filterValueText(filter, property);
	if (values.length >= 3 && text.includes(', ')) {
		return { operator, value: `${values.length} ${type === 'relation' ? 'pages' : 'options'}` };
	}
	return { operator, value: text };
}

/**
 * A filter's value in words. A chip and the filter editor's buttons list it, "Done, Doing", "This week",
 * "Today", "Checked", and read ticked options that make up a status group as the group. A sentence, as
 * `describeFilter` says a view, joins with "or" in lowercase words, "Done or Doing", "this week", "today", with
 * "…" for no value yet.
 */
export function filterValueText(
	filter: TFilter,
	property: TProperty | undefined,
	form: 'chip' | 'sentence' = 'chip'
): string {
	const { op, value } = filter;
	const type = property?.type;
	const isSentence = form === 'sentence';
	const word = (label: string): string => (isSentence ? label.toLowerCase() : label);
	if (type === 'checkbox') {
		return word(value === true || value === 'true' ? 'Checked' : 'Unchecked');
	}
	if (isSentence && (value == null || value === '')) {
		return '…';
	}
	if (op === 'within') {
		const label = RELATIVE_DATES.find((d) => d.value === value)?.label;
		return label != null ? word(label) : String(value ?? '');
	}
	if (op === 'in_group') {
		return STATUS_GROUPS.find((g) => g.group === value)?.label ?? String(value ?? '');
	}
	const day = (text: string): string =>
		isSentence && RELATIVE_DAYS.has(text) ? text : filterDay(text);
	if (isDaySpan(value)) {
		return `${day(value.start)}${isSentence ? ' and ' : ' → '}${day(value.end)}`;
	}
	const values = filterValues(value);
	const joiner = isSentence ? ' or ' : ', ';
	if (isDateType(type)) {
		return values.map(day).join(joiner);
	}
	if (type === 'status' && !isSentence) {
		// Every option of a group reads as the group, like Notion's status filter
		const group = STATUS_GROUPS.find((g) => {
			const options = (property?.options ?? []).filter((o) => property?.groups?.[o] === g.group);
			return options.length > 0 && sameSet(options, values);
		});
		if (group != null) {
			return group.label;
		}
	}
	return values
		.map((v) => (v === 'this' && type === 'relation' ? word('This page') : v))
		.join(joiner);
}

function sameSet(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((item) => b.includes(item));
}

/** A filter's day: "Today" for a relative day, "27 Nov 2026" for a date */
export function filterDay(value: string): string {
	const offset = RELATIVE_DAYS.get(value);
	const near = NEAR_DAYS.find((day) => day.offset === offset)?.label;
	return near ?? dateText({ start: value, end: null });
}

/** "Date, newest first", in words that fit the property's type */
function describeSort(sort: TSort, properties: TProperty[]): string {
	const type = properties.find((p) => p.name === sort.property)?.type;
	const [ascending, descending] = isDateType(type)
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
 * "Media › To consume · Gallery · Status is Not started". `tab` names a tab of a block with tabs, in place of its view.
 */
export function describeEmbed(
	spec: TEmbedSpec,
	properties: TProperty[],
	tab: string | null = null
): string {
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
	const title = `${spec.database?.split('/').at(-1) ?? 'No database'} › ${tab ?? spec.view ?? 'All'}`;
	return [title, ...viewParts(view, properties, parts)].join(' · ');
}

export interface TSchemaChange {
	/** What changed: "Property “Mood” added", "View “This Week”", "Views reordered" */
	label: string;
	/** What changed in it, one line each, such as "Filter added: Status is Done" for a view */
	details: TSchemaDetail[];
}

export interface TSchemaDetail {
	/** "Filter added", "Sort changed", or '' for a line that is only what it was or becomes */
	label: string;
	/** What it was, shown struck through, `null` when it is new */
	before: string | null;
	/** What it is now, highlighted, `null` when it is gone */
	after: string | null;
}

/**
 * What a change to database.yaml does, in words, from the file before and after as Rust reads them
 * (`check_database`): properties and their options, each view's filters, sorts, grouping, layout and shown
 * properties, the default template, the repeats, icon and cover. "Property “Mood” added", or "View “This Week”"
 * with "Filter added: Sleep Quality is GREAT". Comments and formatting aren't described; the raw YAML shows them.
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
		...describeList('Property', 'Properties', old.properties, next.properties, {
			words: propertyKind,
			details: propertyDetails
		}),
		...describeList('View', 'Views', views(old), views(next), {
			words: (v) => describeView(v, next.properties),
			details: (a, b) => viewDetails(a, b, next.properties)
		}),
		...describeRepeats(old.repeats, next.repeats)
	];
	const settings: [string, string | null | undefined, string | null | undefined][] = [
		['Default template', old.defaultTemplate, next.defaultTemplate],
		['Icon', old.icon, next.icon],
		['Cover', old.cover, next.cover]
	];
	for (const [label, before, after] of settings) {
		changes.push(
			...changeOf(label, before ?? null, after ?? null).map((d) => ({
				label: d.label,
				details: [d]
			}))
		);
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

/** “Mood”, as change labels quote names */
function quoted(name: string): string {
	return `“${name}”`;
}

function detail(label: string, before: string | null, after: string | null): TSchemaDetail {
	return { label, before, after };
}

/**
 * Properties or views added, removed, renamed, changed and reordered. One item removed and one added in its
 * place, alike apart from the name, is a rename.
 */
function describeList<T extends { name: string }>(
	one: string,
	many: string,
	before: T[],
	after: T[],
	describe: { words: (item: T) => string; details: (before: T, after: T) => TSchemaDetail[] }
): TSchemaChange[] {
	const has = (items: T[], name: string): boolean => items.some((i) => i.name === name);
	let added = after.filter((a) => !has(before, a.name));
	let removed = before.filter((b) => !has(after, b.name));
	// Old names by the new ones: an added item alike a removed one, the one in its place or the only one
	const renamedFrom = new Map<string, string>();
	for (const to of added) {
		const alike = removed.filter(
			(r) => describe.words({ ...r, name: to.name }) === describe.words(to)
		);
		const from =
			alike.find((r) => before.indexOf(r) === after.indexOf(to)) ??
			(alike.length === 1 ? alike[0] : null);
		if (from != null) {
			renamedFrom.set(to.name, from.name);
			removed = removed.filter((r) => r !== from);
		}
	}
	added = added.filter((a) => !renamedFrom.has(a.name));
	const changes: TSchemaChange[] = added.map((item) => ({
		label: `${one} ${quoted(item.name)} added`,
		details: [detail('', null, describe.words(item))]
	}));
	for (const item of after) {
		const oldName = renamedFrom.get(item.name) ?? item.name;
		const was = before.find((b) => b.name === oldName);
		if (was == null) {
			continue;
		}
		const details = describe.details({ ...was, name: item.name }, item);
		if (oldName !== item.name) {
			changes.push({ label: `${one} ${quoted(oldName)} renamed to ${quoted(item.name)}`, details });
		} else if (details.length > 0) {
			changes.push({ label: `${one} ${quoted(item.name)}`, details });
		}
	}
	changes.push(
		...removed.map((item) => ({ label: `${one} ${quoted(item.name)} removed`, details: [] }))
	);
	// The names both sides have, in each side's order, by their names now
	const order = (items: T[], nameOf: (item: T) => string): string =>
		items
			.map(nameOf)
			.filter((n) => has(after, n) && has(before, renamedFrom.get(n) ?? n))
			.join('\n');
	const newName = (name: string): string =>
		[...renamedFrom].find(([, old]) => old === name)?.[0] ?? name;
	if (order(before, (i) => newName(i.name)) !== order(after, (i) => i.name)) {
		changes.push({ label: `${many} reordered`, details: [] });
	}
	return changes;
}

/** "select: Calm, Tense", "relation to Pillars", "number" */
function propertyKind(property: TProperty): string {
	return describeProperty(property).slice(property.name.length + 2, -1);
}

/** A property's options added, removed or reordered, and its type or settings changed */
function propertyDetails(before: TProperty, after: TProperty): TSchemaDetail[] {
	const details: TSchemaDetail[] = [];
	if (before.type !== after.type) {
		details.push(detail('Type changed', propertyKind(before), propertyKind(after)));
		return details;
	}
	const was = before.options ?? [];
	const now = after.options ?? [];
	details.push(
		...now.filter((o) => !was.includes(o)).map((o) => detail('Option added', null, o)),
		...was.filter((o) => !now.includes(o)).map((o) => detail('Option removed', o, null))
	);
	const kept = (options: string[], other: string[]): string =>
		options.filter((o) => other.includes(o)).join('\n');
	if (kept(was, now) !== kept(now, was)) {
		details.push(detail('Options reordered', null, null));
	}
	// Anything else, such as a formula, a relation's database or a number's format
	const rest = (p: TProperty): string => JSON.stringify({ ...p, options: null, groups: null });
	if (!details.length && rest(before) !== rest(after)) {
		const [was, now] = [propertyKind(before), propertyKind(after)];
		details.push(detail('Settings changed', was === now ? null : was, was === now ? null : now));
	}
	return details;
}

/** What changed in a view: its filters one by one, sort, grouping, layout and shown properties */
function viewDetails(before: TView, after: TView, properties: TProperty[]): TSchemaDetail[] {
	const oldRoot = filterRoot({ ...DEFAULT_VIEW, ...before });
	const newRoot = filterRoot({ ...DEFAULT_VIEW, ...after });
	const words = (nodes: TFilterNode[]): string[] => nodes.map((n) => describeFilter(n, properties));
	const was = words(oldRoot.items);
	const now = words(newRoot.items);
	const added = now.filter((f) => !was.includes(f));
	const removed = was.filter((f) => !now.includes(f));
	const details =
		added.length === 1 && removed.length === 1
			? [detail('Filter changed', removed[0] ?? null, added[0] ?? null)]
			: [
					...added.map((f) => detail('Filter added', null, f)),
					...removed.map((f) => detail('Filter removed', f, null))
				];
	if (oldRoot.conjunction !== newRoot.conjunction && was.length > 1 && now.length > 1) {
		details.push(detail('Filters match', oldRoot.conjunction, newRoot.conjunction));
	}
	const sortWords = (view: TView): string | null =>
		view.sorts.length > 0
			? view.sorts.map((s) => describeSort(s, properties)).join(', then ')
			: null;
	const groupWords = (view: TView): string | null =>
		view.groupBy == null ? null : (viewParts(view, properties, GROUP_PART)[0] ?? null);
	const layout = (view: TView): string => LAYOUTS[view.type ?? 'table'];
	details.push(
		...changeOf('Sort', sortWords(before), sortWords(after)),
		...changeOf('Grouping', groupWords(before), groupWords(after)),
		...(layout(before) !== layout(after)
			? [detail('Layout changed', layout(before), layout(after))]
			: []),
		...columnDetails(before, after, properties)
	);
	// Widths in the order of their names, as Rust reads them and the app writes them in column order
	const widths = (view: TView): string =>
		JSON.stringify(Object.entries(view.widths ?? {}).sort(([a], [b]) => a.localeCompare(b)));
	if (widths(before) !== widths(after)) {
		details.push(detail('Column widths changed', null, null));
	}
	if (!details.length && JSON.stringify(before) !== JSON.stringify(after)) {
		// Such as the order cards were dragged into, or which columns wrap
		details.push(detail('Settings changed', null, null));
	}
	return details;
}

const GROUP_PART = new Set(['group'] as const);

/** "Sort added", "Sort removed" or "Sort changed", by what was and is */
function changeOf(what: string, before: string | null, after: string | null): TSchemaDetail[] {
	if (before === after) {
		return [];
	}
	const how = before == null ? 'added' : after == null ? 'removed' : 'changed';
	return [detail(`${what} ${how}`, before, after)];
}

/** Properties a view shows or hides, or shows in another order. A view without `columns` shows them all. */
function columnDetails(before: TView, after: TView, properties: TProperty[]): TSchemaDetail[] {
	const all = [TITLE, ...properties.map((p) => p.name)];
	const was = before.columns ?? all;
	const now = after.columns ?? all;
	const shown = now.filter((c) => !was.includes(c));
	const hidden = was.filter((c) => !now.includes(c));
	const details: TSchemaDetail[] = [];
	if (shown.length > 0) {
		details.push(detail('Shows', null, shown.join(', ')));
	}
	if (hidden.length > 0) {
		details.push(detail('Hides', hidden.join(', '), null));
	}
	const kept = (columns: string[], other: string[]): string =>
		columns.filter((c) => other.includes(c)).join('\n');
	if (kept(was, now) !== kept(now, was)) {
		details.push(detail('Properties reordered', null, null));
	}
	return details;
}

/** Templates that start or stop repeating, or repeat differently */
function describeRepeats(before: TRepeat[], after: TRepeat[]): TSchemaChange[] {
	const names = [...new Set([...after, ...before].map((r) => r.template))];
	return names.flatMap((name): TSchemaChange[] => {
		const words = (repeats: TRepeat[]): string | null => {
			const repeat = repeats.find((r) => r.template === name);
			return repeat == null ? null : describeRepeat(repeat);
		};
		const details = changeOf('Repeat', words(before), words(after));
		return details.length > 0 ? [{ label: `Template ${quoted(name)}`, details }] : [];
	});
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
