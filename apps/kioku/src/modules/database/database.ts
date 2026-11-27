import yaml from 'js-yaml';
import { isMap, parseDocument, stringify } from 'yaml';
import type { TFilterOp, TRowQuery } from '@/environment';

export type TPropertyType = 'text' | 'number' | 'select' | 'date' | 'checkbox';

export interface TProperty {
	name: string;
	type: TPropertyType;
	options?: string[];
}

/** A saved way to look at a database: which rows show and in what order */
export interface TView {
	name: string;
	filters: TFilter[];
	sorts: TSort[];
}

export interface TFilter {
	/** A property name, or `TITLE` for the page title */
	property: string;
	op: TFilterOp;
	value: unknown;
}

export interface TSort {
	/** A property name, or `TITLE` for the page title */
	property: string;
	descending: boolean;
}

export interface TDatabaseSchema {
	properties: TProperty[];
	/** Never empty: a database without saved views has one that shows every row */
	views: TView[];
}

/** The title column. Files name their pages, so the title isn't a property in frontmatter */
export const TITLE = 'Name';

export const DEFAULT_VIEW: TView = { name: 'All', filters: [], sorts: [] };

const TYPES = new Set<TPropertyType>(['text', 'number', 'select', 'date', 'checkbox']);

export function parseSchema(text: string): TDatabaseSchema {
	const loaded = loadYaml(text) as { properties?: unknown; views?: unknown };
	const rawProperties: unknown[] = Array.isArray(loaded.properties) ? loaded.properties : [];
	const properties = rawProperties.flatMap((value): TProperty[] => {
		const item = asObject<{ name?: unknown; type?: unknown; options?: unknown }>(value);
		if (typeof item?.name !== 'string') {
			return [];
		}
		const type: TPropertyType = TYPES.has(item.type as TPropertyType)
			? (item.type as TPropertyType)
			: 'text';
		const options = Array.isArray(item.options) ? item.options.map(String) : undefined;
		return [{ name: item.name, type, options }];
	});
	const rawViews: unknown[] = Array.isArray(loaded.views) ? loaded.views : [];
	const views: TView[] = [];
	rawViews.forEach((value, i) => {
		const item = asObject<TYamlView>(value);
		if (item != null) {
			const view = parseView(item, `View ${i + 1}`);
			// Tabs are told apart by name, so a hand-written duplicate gets a number
			views.push({ ...view, name: uniqueName(views, view.name) });
		}
	});
	return { properties, views: views.length ? views : [DEFAULT_VIEW] };
}

/*
 * Views in database.yaml read like sentences, so agents and people can edit them by hand:
 *
 *   views:
 *     - name: Finished
 *       filter:
 *         - property: Status
 *           is: Done
 *         - property: Finished
 *           after: 2026-01-01
 *       sort:
 *         - property: Rating
 *           order: descending
 */
const FILTER_KEYS: Record<string, TFilterOp> = {
	is: 'is',
	is_not: 'is_not',
	contains: 'contains',
	above: 'above',
	after: 'above',
	below: 'below',
	before: 'below'
};

interface TYamlView {
	name?: unknown;
	filter?: unknown;
	sort?: unknown;
}

function parseView(item: TYamlView, fallbackName: string): TView {
	const name = typeof item.name === 'string' && item.name.trim() !== '' ? item.name : fallbackName;
	const rawFilters: unknown[] = Array.isArray(item.filter) ? item.filter : [];
	const filters = rawFilters.flatMap((value): TFilter[] => {
		const f = asObject<{ property?: unknown; is_empty?: unknown }>(value);
		if (f == null || typeof f.property !== 'string') {
			return [];
		}
		if (typeof f.is_empty === 'boolean') {
			return [{ property: f.property, op: f.is_empty ? 'is_empty' : 'is_not_empty', value: null }];
		}
		const key = Object.keys(FILTER_KEYS).find((k) => k in f);
		const op = key == null ? undefined : FILTER_KEYS[key];
		return key == null || op == null
			? []
			: [{ property: f.property, op, value: (f as Record<string, unknown>)[key] }];
	});
	const rawSorts: unknown[] = Array.isArray(item.sort) ? item.sort : [];
	const sorts = rawSorts.flatMap((value): TSort[] => {
		const s = asObject<{ property?: unknown; order?: unknown }>(value);
		return typeof s?.property === 'string'
			? [{ property: s.property, descending: s.order === 'descending' }]
			: [];
	});
	return { name, filters, sorts };
}

function viewToYaml(view: TView, properties: TProperty[]): Record<string, unknown> {
	const typeOf = (name: string): TPropertyType | undefined =>
		properties.find((p) => p.name === name)?.type;
	const filter = view.filters.map((f) => {
		if (f.op === 'is_empty' || f.op === 'is_not_empty') {
			return { property: f.property, is_empty: f.op === 'is_empty' };
		}
		const isDate = typeOf(f.property) === 'date';
		const key =
			f.op === 'above'
				? isDate
					? 'after'
					: 'above'
				: f.op === 'below'
					? isDate
						? 'before'
						: 'below'
					: f.op;
		return { property: f.property, [key]: f.value ?? null };
	});
	const sort = view.sorts.map((s) => ({
		property: s.property,
		order: s.descending ? 'descending' : 'ascending'
	}));
	return {
		name: view.name,
		...(filter.length ? { filter } : {}),
		...(sort.length ? { sort } : {})
	};
}

/** Replaces the views in database.yaml, keeping every other key, comment and its formatting as written */
export function withViews(text: string, views: TView[], properties: TProperty[]): string {
	const doc = parseDocument(text);
	if (doc.errors.length || (doc.contents != null && !isMap(doc.contents))) {
		// Never rewrite a file that doesn't parse: the person or an agent is mid-edit
		throw new Error('database.yaml has a syntax error, so views were not saved');
	}
	const value = views.map((v) => viewToYaml(v, properties));
	if (doc.contents == null) {
		return stringify({ views: value }, { lineWidth: 0 });
	}
	const hadViews = doc.has('views');
	doc.set('views', doc.createNode(value));
	const next = doc.toString({ lineWidth: 0, flowCollectionPadding: false });
	// A new section gets a blank line before it, like the sections people write by hand
	return hadViews ? next : next.replace(/\n(views:)/, '\n\n$1');
}

/** What the index needs to show a view: property types decide how values compare */
export function toRowQuery(
	folder: string,
	schema: TDatabaseSchema,
	view: TView,
	limit: number
): TRowQuery {
	const find = (name: string): TProperty | undefined =>
		schema.properties.find((p) => p.name === name);
	const filters = view.filters.flatMap((filter): TRowQuery['filters'] => {
		const isTitle = filter.property === TITLE;
		const property = isTitle ? undefined : find(filter.property);
		if (!isTitle && property == null) {
			return [];
		}
		if (filter.op === 'is_empty' || filter.op === 'is_not_empty') {
			return [{ property: isTitle ? null : filter.property, op: filter.op, value: null }];
		}
		const value = filterValue(property?.type ?? 'text', filter.value);
		// Like Notion, a filter without a value yet doesn't hide anything
		return value == null
			? []
			: [{ property: isTitle ? null : filter.property, op: filter.op, value }];
	});
	const sorts = view.sorts.flatMap((sort): TRowQuery['sorts'] => {
		if (sort.property === TITLE) {
			return [{ property: null, descending: sort.descending, options: null }];
		}
		const property = find(sort.property);
		if (property == null) {
			return [];
		}
		const options = property.type === 'select' ? (property.options ?? null) : null;
		return [{ property: property.name, descending: sort.descending, options }];
	});
	return { folder, filters, sorts, limit };
}

function filterValue(type: TPropertyType, value: unknown): string | number | boolean | null {
	if (value == null || value === '') {
		return null;
	}
	if (type === 'checkbox') {
		return value === true || value === 'true';
	}
	if (type === 'number') {
		const n = Number(value);
		return Number.isFinite(n) ? n : null;
	}
	return String(value);
}

/** Properties for a new row, so it shows in a view filtered to one value */
export function newRowProperties(schema: TDatabaseSchema, view: TView): Record<string, unknown> {
	const properties: Record<string, unknown> = {};
	for (const filter of view.filters) {
		const property = schema.properties.find((p) => p.name === filter.property);
		const value = property == null ? null : filterValue(property.type, filter.value);
		if (filter.op === 'is' && value != null) {
			properties[filter.property] = value;
		}
	}
	return properties;
}

export interface TCondition {
	label: string;
	op: TFilterOp;
	/** Set when the condition carries its value, like "is checked" */
	value?: unknown;
}

/** The conditions a filter offers for a type, worded like Notion */
export function conditionsFor(type: TPropertyType | 'title'): TCondition[] {
	const empty: TCondition[] = [
		{ label: 'is empty', op: 'is_empty' },
		{ label: 'is not empty', op: 'is_not_empty' }
	];
	switch (type) {
		case 'title':
			return [
				{ label: 'contains', op: 'contains' },
				{ label: 'is', op: 'is' },
				{ label: 'is not', op: 'is_not' }
			];
		case 'text':
			return [
				{ label: 'contains', op: 'contains' },
				{ label: 'is', op: 'is' },
				{ label: 'is not', op: 'is_not' },
				...empty
			];
		case 'select':
			return [{ label: 'is', op: 'is' }, { label: 'is not', op: 'is_not' }, ...empty];
		case 'number':
			return [
				{ label: '=', op: 'is' },
				{ label: '≠', op: 'is_not' },
				{ label: '>', op: 'above' },
				{ label: '<', op: 'below' },
				...empty
			];
		case 'date':
			return [
				{ label: 'is', op: 'is' },
				{ label: 'is before', op: 'below' },
				{ label: 'is after', op: 'above' },
				...empty
			];
		case 'checkbox':
			return [
				{ label: 'is checked', op: 'is', value: true },
				{ label: 'is not checked', op: 'is', value: false }
			];
	}
}

/** Text shown in a table cell for a property value */
export function formatValue(value: unknown): string {
	if (value == null) {
		return '';
	}
	if (value instanceof Date) {
		return value.toISOString().slice(0, 10);
	}
	return String(value);
}

/** Converts what someone typed into the value stored for the property type */
export function parseInput(type: TPropertyType, input: string): unknown {
	const trimmed = input.trim();
	if (trimmed === '') {
		return null;
	}
	if (type === 'number') {
		const n = Number(trimmed);
		return Number.isFinite(n) ? n : trimmed;
	}
	return trimmed;
}

/** `name`, or `name 2`, `name 3` and so on when another view already has it */
export function uniqueName(views: TView[], name: string): string {
	const taken = new Set(views.map((v) => v.name));
	if (!taken.has(name)) {
		return name;
	}
	let n = 2;
	while (taken.has(`${name} ${n}`)) {
		n++;
	}
	return `${name} ${n}`;
}

function asObject<T extends object>(value: unknown): T | null {
	return value != null && typeof value === 'object' && !Array.isArray(value) ? (value as T) : null;
}

function loadYaml(text: string): object {
	try {
		return asObject<object>(yaml.load(text, { schema: yaml.CORE_SCHEMA })) ?? {};
	} catch {
		// A database.yaml someone is halfway through editing shows as an empty table
		return {};
	}
}
