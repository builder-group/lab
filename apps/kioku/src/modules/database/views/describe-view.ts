import type { PageProperty, PropertyVisibility } from '@/environment';
import {
	allProperties,
	columnName,
	conditionsFor,
	DEFAULT_VIEW,
	isDateType,
	TITLE,
	VISIBILITIES,
	type TDatabaseSchema,
	type TFilterNode,
	type TProperty,
	type TSort,
	type TView
} from '../database';
import { filterValueText, OPERATOR_WORDS } from '../filters/filter-words';
import { filterRoot, groupOf, isCondition, needsValue } from '../filters/filters';
import { layoutOf } from '../layouts';
import { describeRepeat } from '../templates/repeat';
import type { TRepeat } from '../templates/template-settings';
import type { TViewBlockSpec } from './view-block';

/*
 * Views and database.yaml changes in words, for reviewing a change, such as an agent's, without reading YAML:
 * "Gallery · Date is within next 7 days · sorted by Date, newest first".
 */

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
	const name = columnName(node.property);
	return needsValue(node.op)
		? `${name} ${words} ${filterValueText(node, property, 'sentence')}`
		: `${name} ${words}`;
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
	return `${columnName(sort.property)}, ${sort.direction === 'descending' ? descending : ascending}`;
}

/**
 * The parts of a view in words: layout, filter, sort, grouping and shown properties. `parts` limits it to the
 * ones a block sets, for a view block.
 */
function viewParts(
	view: Partial<TView>,
	properties: TProperty[],
	parts: ReadonlySet<'type' | 'filter' | 'sort' | 'group' | 'columns'> = ALL_PARTS
): string[] {
	const words: string[] = [];
	if (parts.has('type')) {
		words.push(layoutOf(view).label);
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
		const hidden = (view.groupBy?.hide ?? []).map((v) =>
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
 * A ` ```kioku.view ` block in words: its database and view, then what the block sets itself, such as
 * "Media › To consume · Gallery · Status is Not started". `database` is its database's title, its folder's name without
 * one. `tab` names a tab of a block with tabs, in place of its view.
 */
export function describeViewBlock(
	spec: TViewBlockSpec,
	properties: TProperty[],
	database: string | null = null,
	tab: string | null = null
): string {
	const parts = new Set<'type' | 'filter' | 'sort' | 'group' | 'columns'>(['filter']);
	const { own } = spec;
	if (own.type != null) {
		parts.add('type');
	}
	if (own.sorts != null) {
		parts.add('sort');
	}
	// `null` is `group_by: none`
	if (own.groupBy !== undefined) {
		parts.add('group');
	}
	if (own.columns != null) {
		parts.add('columns');
	}
	const title = `${database ?? spec.database?.split('/').at(-1) ?? 'No database'} › ${tab ?? spec.view ?? 'All'}`;
	const view = { ...own, filters: own.filters ?? [], sorts: own.sorts ?? [] };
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
		...describePage(old, next),
		...describeRepeats(old.repeats, next.repeats)
	];
	const settings: [string, string | null | undefined, string | null | undefined][] = [
		['Default template', old.defaultTemplate, next.defaultTemplate],
		['Icon', old.icon?.value, next.icon?.value],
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
	const layout = (view: TView): string => layoutOf(view).label;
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
		details.push(detail('Shows', null, shown.map(columnName).join(', ')));
	}
	if (hidden.length > 0) {
		details.push(detail('Hides', hidden.map(columnName).join(', '), null));
	}
	const kept = (columns: string[], other: string[]): string =>
		columns.filter((c) => other.includes(c)).join('\n');
	if (kept(was, now) !== kept(now, was)) {
		details.push(detail('Properties reordered', null, null));
	}
	return details;
}

/** Properties a row's page shows in another order, or shows or hides */
function describePage(old: TDatabaseSchema, next: TDatabaseSchema): TSchemaChange[] {
	const before = old.page.filter((a) => next.page.some((b) => b.name === a.name));
	const after = next.page.filter((b) => old.page.some((a) => a.name === b.name));
	// A database's own order is the one its properties come in, whose change says so itself
	const isOwn = (schema: TDatabaseSchema): boolean =>
		allProperties(schema).every((p, i) => p.name === schema.page[i]?.name);
	const order = (page: PageProperty[]): string => page.map((p) => p.name).join(', ');
	const words = (shown: PropertyVisibility): string | null =>
		VISIBILITIES.find((v) => v.value === shown)?.label ?? null;
	const details = [
		...(isOwn(old) && isOwn(next) ? [] : changeOf('Order', order(before), order(after))),
		...after.flatMap(({ name, visibility }) => {
			const was = before.find((p) => p.name === name)?.visibility ?? visibility;
			return changeOf(name, words(was), words(visibility));
		})
	];
	return details.length > 0 ? [{ label: 'Properties on a page', details }] : [];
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
						? `: ${property.function ?? 'show'} of ${property.relation} › ${columnName(property.property ?? '')}`
						: '';
	return `${property.name} (${type}${details})`;
}
