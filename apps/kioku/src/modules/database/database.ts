import yaml from 'js-yaml';
import { isMap, parseDocument, stringify } from 'yaml';
import type { FilterNode, FilterOp, RowQuery } from '@/environment';
import { readTemplateSettings, type TRepeat } from '../workspace';
import { isOptionColor, type TOptionColor } from './option-colors';
import { toText } from './schema-edit';

export type TPropertyType =
	| 'text'
	| 'number'
	| 'select'
	| 'multi_select'
	| 'status'
	| 'date'
	| 'checkbox'
	| 'url'
	| 'email'
	| 'phone'
	| 'created'
	| 'edited'
	| 'relation'
	| 'rollup'
	| 'formula';

export type TStatusGroup = 'todo' | 'doing' | 'done';

/** Status groups in order with their names in Notion */
export const STATUS_GROUPS: { group: TStatusGroup; label: string }[] = [
	{ group: 'todo', label: 'To-do' },
	{ group: 'doing', label: 'In progress' },
	{ group: 'done', label: 'Complete' }
];
export type TNumberFormat = 'number' | 'percent' | 'currency';

export interface TProperty {
	name: string;
	type: TPropertyType;
	/** Option names in order, for select, multi-select and status */
	options?: string[];
	/** Status options by group */
	groups?: Record<string, TStatusGroup>;
	/** Options' colours from their `color:`, see `optionColor` */
	colors?: Record<string, TOptionColor>;
	/** How numbers, rollups and formulas show */
	format?: TNumberFormat;
	currency?: string;
	/** Relation: the target database folder, the name of its reverse side, the date it matches by */
	database?: string;
	reverse?: string;
	matchDate?: string;
	/** Rollup: the relation, the property of the related rows and how they combine */
	relation?: string;
	property?: string;
	function?: string;
	formula?: string;
	/** A reverse side another database adds with `reverse:`; `database` is then the folder declaring it */
	isReverse?: boolean;
}

/** Values the index works out; the app shows them but never writes them to files */
export const COMPUTED_TYPES = new Set<TPropertyType>([
	'created',
	'edited',
	'relation',
	'rollup',
	'formula'
]);

export type TViewType = 'table' | 'list' | 'gallery';

/** A saved way to look at a database: which rows show, in what order and how */
export interface TView {
	name: string;
	type?: TViewType;
	/** Rows must match every filter and every group */
	filters: TFilter[];
	/** The filter's `any:` and `all:` items, nested to any depth */
	groups?: TFilterGroup[];
	sorts: TSort[];
	groupBy?: TGroupBy;
	/** Shown properties in order; all when missing */
	columns?: string[];
}

export interface TFilter {
	/** A property name, or `TITLE` for the page title */
	property: string;
	op: FilterOp;
	value: unknown;
}

export type TFilterNode = TFilter | TFilterGroup;
export type TFilterGroup = { any: TFilterNode[] } | { all: TFilterNode[] };

export interface TGroupBy {
	/** A property name, or `TITLE` for the page title */
	property: string;
	hideEmpty: boolean;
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
	/** The template a new row starts from, by its name in `Templates/<database name>/` */
	defaultTemplate?: string;
	/** The templates that make a page every day, week, month, quarter or year */
	repeats?: TRepeat[];
	/** An emoji, as `icon:` on a page */
	icon?: string;
	/** A built-in cover's name or an image path relative to the database folder, as `cover:` on a page */
	cover?: string;
}

/** The title column. Files name their pages, so the title isn't a property in frontmatter */
export const TITLE = 'Name';

export const DEFAULT_VIEW: TView = { name: 'All', filters: [], sorts: [] };

const TYPES = new Set<TPropertyType>([
	'text',
	'number',
	'select',
	'multi_select',
	'status',
	'date',
	'checkbox',
	'url',
	'email',
	'phone',
	...COMPUTED_TYPES
]);
const GROUP_NAMES = new Set<TStatusGroup>(['todo', 'doing', 'done']);

export function parseSchema(text: string): TDatabaseSchema {
	const loaded = loadYaml(text) as {
		properties?: unknown;
		views?: unknown;
		icon?: unknown;
		cover?: unknown;
	};
	const rawProperties: unknown[] = Array.isArray(loaded.properties) ? loaded.properties : [];
	const properties = rawProperties.flatMap((value): TProperty[] => {
		const item = asObject<Record<string, unknown>>(value);
		return typeof item?.['name'] === 'string' ? [parseProperty(item['name'], item)] : [];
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
	const schema: TDatabaseSchema = { properties, views: views.length ? views : [DEFAULT_VIEW] };
	const templates = readTemplateSettings(text);
	if (templates.default != null) {
		schema.defaultTemplate = templates.default;
	}
	if (templates.repeats.length > 0) {
		schema.repeats = templates.repeats;
	}
	for (const key of ['icon', 'cover'] as const) {
		const value = loaded[key];
		if (typeof value === 'string' && value.trim() !== '') {
			schema[key] = value.trim();
		}
	}
	return schema;
}

/**
 * The folder a relation's `database:` names: a folder path, or a folder name when only one database has it.
 * `null` when no database or more than one matches.
 */
export function resolveDatabase(name: string, folders: readonly string[]): string | null {
	if (folders.includes(name)) {
		return name;
	}
	const byName = folders.filter((f) => f.split('/').pop() === name);
	return byName.length === 1 ? (byName[0] ?? null) : null;
}

/**
 * The reverse sides other databases add to `folder` with `reverse:`, as relation properties whose `database` is
 * the folder declaring the relation. A property `folder` declares itself wins over a reverse one with its name.
 */
export function reverseProperties(
	folder: string,
	schemas: ReadonlyMap<string, TDatabaseSchema>
): TProperty[] {
	const own = new Set(schemas.get(folder)?.properties.map((p) => p.name));
	const folders = [...schemas.keys()];
	const reverse: TProperty[] = [];
	for (const [source, schema] of schemas) {
		for (const property of schema.properties) {
			const name = property.reverse;
			const target =
				property.type === 'relation' && property.database != null
					? resolveDatabase(property.database, folders)
					: null;
			if (name != null && target === folder && !own.has(name)) {
				own.add(name);
				reverse.push({
					name,
					type: 'relation',
					database: source,
					isReverse: true,
					// Date matches are worked out, so their reverse side can't be edited either
					...(property.matchDate != null ? { matchDate: property.matchDate } : {})
				});
			}
		}
	}
	return reverse;
}

/** Relations that store links can be edited; date matches are worked out */
export function isEditableRelation(property: TProperty): boolean {
	return property.type === 'relation' && property.matchDate == null;
}

// Keys that pass through as text, by their name in TProperty and in database.yaml
const TEXT_KEYS: [keyof TProperty, string][] = [
	['currency', 'currency'],
	['database', 'database'],
	['reverse', 'reverse'],
	['matchDate', 'match_date'],
	['relation', 'relation'],
	['property', 'property'],
	['function', 'function'],
	['formula', 'formula']
];

function parseProperty(name: string, item: Record<string, unknown>): TProperty {
	const type: TPropertyType = TYPES.has(item['type'] as TPropertyType)
		? (item['type'] as TPropertyType)
		: 'text';
	const property: TProperty = { name, type };
	if (Array.isArray(item['options'])) {
		// Options are names, or `{ name, group, color }`
		const options = item['options'].map((o: unknown) => {
			const option = asObject<{ name?: unknown; group?: unknown; color?: unknown }>(o);
			return option == null
				? { name: String(o), group: undefined, color: undefined }
				: { name: String(option.name), group: option.group, color: option.color };
		});
		property.options = options.map((o) => o.name);
		const colors = options.flatMap((o) => (isOptionColor(o.color) ? [[o.name, o.color]] : []));
		if (colors.length > 0) {
			property.colors = Object.fromEntries(colors) as Record<string, TOptionColor>;
		}
		if (type === 'status') {
			property.groups = Object.fromEntries(
				options.map((o) => [
					o.name,
					GROUP_NAMES.has(o.group as TStatusGroup) ? (o.group as TStatusGroup) : 'todo'
				])
			);
		}
	}
	const format = item['format'];
	if (format === 'number' || format === 'percent' || format === 'currency') {
		property.format = format;
	}
	for (const [key, yamlKey] of TEXT_KEYS) {
		const value = item[yamlKey];
		if (typeof value === 'string') {
			Object.assign(property, { [key]: value });
		}
	}
	return property;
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
 *           on_or_after: 2026-01-01
 *       sort:
 *         - property: Rating
 *           order: descending
 */
const FILTER_KEYS: Record<string, FilterOp> = {
	is: 'is',
	is_not: 'is_not',
	contains: 'contains',
	above: 'above',
	after: 'above',
	below: 'below',
	before: 'below',
	on_or_after: 'on_or_after',
	on_or_before: 'on_or_before',
	in_group: 'in_group',
	within: 'within'
};

const VIEW_TYPES = new Set<TViewType>(['table', 'list', 'gallery']);

interface TYamlView {
	name?: unknown;
	type?: unknown;
	filter?: unknown;
	sort?: unknown;
	group_by?: unknown;
	columns?: unknown;
}

function parseView(item: TYamlView, fallbackName: string): TView {
	const name = typeof item.name === 'string' && item.name.trim() !== '' ? item.name : fallbackName;
	const view: TView = { name, filters: [], sorts: [] };
	if (VIEW_TYPES.has(item.type as TViewType)) {
		view.type = item.type as TViewType;
	}
	// `filter:` is a list, and a lone `any:` or `all:` group counts as a list of one
	const rawFilters: unknown[] = Array.isArray(item.filter)
		? item.filter
		: item.filter != null
			? [item.filter]
			: [];
	const groups: TFilterGroup[] = [];
	for (const node of rawFilters.flatMap(parseFilterNode)) {
		if ('op' in node) {
			view.filters.push(node);
		} else {
			groups.push(node);
		}
	}
	if (groups.length > 0) {
		view.groups = groups;
	}
	const rawSorts: unknown[] = Array.isArray(item.sort) ? item.sort : [];
	view.sorts = rawSorts.flatMap((value): TSort[] => {
		const s = asObject<{ property?: unknown; order?: unknown }>(value);
		return typeof s?.property === 'string'
			? [{ property: s.property, descending: s.order === 'descending' }]
			: [];
	});
	// `group_by: Status` is short for `group_by: { property: Status }`, and `group_by: none` groups by nothing
	const groupBy: { property?: unknown; hide_empty?: unknown } | null =
		typeof item.group_by === 'string' ? { property: item.group_by } : asObject(item.group_by);
	if (typeof groupBy?.property === 'string' && groupBy.property !== 'none') {
		view.groupBy = { property: groupBy.property, hideEmpty: groupBy.hide_empty === true };
	}
	if (Array.isArray(item.columns)) {
		view.columns = item.columns.map(String);
	}
	return view;
}

function parseFilterNode(value: unknown): TFilterNode[] {
	const f = asObject<Record<string, unknown>>(value);
	if (f == null) {
		return [];
	}
	if (Array.isArray(f['any'])) {
		return [{ any: (f['any'] as unknown[]).flatMap(parseFilterNode) }];
	}
	if (Array.isArray(f['all'])) {
		return [{ all: (f['all'] as unknown[]).flatMap(parseFilterNode) }];
	}
	const property = f['property'];
	if (typeof property !== 'string') {
		return [];
	}
	if (typeof f['is_empty'] === 'boolean') {
		return [{ property, op: f['is_empty'] ? 'is_empty' : 'is_not_empty', value: null }];
	}
	const key = Object.keys(FILTER_KEYS).find((k) => k in f);
	const op = key == null ? undefined : FILTER_KEYS[key];
	return key == null || op == null ? [] : [{ property, op, value: f[key] }];
}

/** A view written in database.yaml's style, or in an embedded view's block, from its parsed YAML */
export function parseViewYaml(value: unknown, fallbackName: string): TView {
	return parseView(asObject<TYamlView>(value) ?? {}, fallbackName);
}

/** A view's filters and groups as the YAML list database.yaml and embedded views use */
export function filtersToYaml(
	view: Pick<TView, 'filters' | 'groups'>,
	properties: TProperty[]
): Record<string, unknown>[] {
	return [...view.filters, ...(view.groups ?? [])].map((node) => filterToYaml(node, properties));
}

export function sortsToYaml(sorts: TSort[]): Record<string, unknown>[] {
	return sorts.map((s) => ({
		property: s.property,
		order: s.descending ? 'descending' : 'ascending'
	}));
}

function viewToYaml(view: TView, properties: TProperty[]): Record<string, unknown> {
	const filter = filtersToYaml(view, properties);
	const sort = sortsToYaml(view.sorts);
	const groupBy =
		view.groupBy == null
			? null
			: {
					property: view.groupBy.property,
					...(view.groupBy.hideEmpty ? { hide_empty: true } : {})
				};
	return {
		name: view.name,
		...(view.type != null ? { type: view.type } : {}),
		...(filter.length ? { filter } : {}),
		...(sort.length ? { sort } : {}),
		...(groupBy != null ? { group_by: groupBy } : {}),
		...(view.columns != null ? { columns: view.columns } : {})
	};
}

function filterToYaml(node: TFilterNode, properties: TProperty[]): Record<string, unknown> {
	if ('any' in node) {
		return { any: node.any.map((n) => filterToYaml(n, properties)) };
	}
	if ('all' in node) {
		return { all: node.all.map((n) => filterToYaml(n, properties)) };
	}
	if (node.op === 'is_empty' || node.op === 'is_not_empty') {
		return { property: node.property, is_empty: node.op === 'is_empty' };
	}
	const type = properties.find((p) => p.name === node.property)?.type;
	const isDate = type === 'date' || type === 'created' || type === 'edited';
	const key =
		node.op === 'above'
			? isDate
				? 'after'
				: 'above'
			: node.op === 'below'
				? isDate
					? 'before'
					: 'below'
				: node.op;
	return { property: node.property, [key]: node.value ?? null };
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
	const next = toText(doc);
	// A new section gets a blank line before it, like the sections people write by hand
	return hadViews ? next : next.replace(/\n(views:)/, '\n\n$1');
}

/**
 * What the index needs to show a view. `thisPath` is the page showing it, which `contains: this` means.
 * The index reads property types from database.yaml itself, including reverse sides other databases add.
 */
export function toRowQuery(
	folder: string,
	schema: TDatabaseSchema,
	view: TView,
	limit: number,
	thisPath: string | null = null
): RowQuery {
	const find = (name: string): TProperty | undefined =>
		schema.properties.find((p) => p.name === name);
	const property = (name: string): string | null => (name === TITLE ? null : name);
	const condition = (filter: TFilter): FilterNode[] => {
		if (filter.op === 'is_empty' || filter.op === 'is_not_empty') {
			return [{ property: property(filter.property), op: filter.op, value: null }];
		}
		const type = filter.property === TITLE ? 'text' : (find(filter.property)?.type ?? 'text');
		const value = filterValue(type, filter.value);
		// Like Notion, a filter without a value yet doesn't hide anything
		return value == null ? [] : [{ property: property(filter.property), op: filter.op, value }];
	};
	const node = (n: TFilterNode): FilterNode[] => {
		if ('any' in n) {
			return [{ any: n.any.flatMap(node) }];
		}
		if ('all' in n) {
			return [{ all: n.all.flatMap(node) }];
		}
		return condition(n);
	};
	// The filter editor only offers declared properties, so a removed one is skipped. Groups are written
	// by hand and may name reverse relations, which only the index knows about.
	const filters = [
		...view.filters
			.filter((f) => f.property === TITLE || find(f.property) != null)
			.flatMap(condition),
		...(view.groups ?? []).flatMap(node)
	];
	const sorts = view.sorts.flatMap((sort): NonNullable<RowQuery['sorts']> =>
		sort.property === TITLE || find(sort.property) != null
			? [{ property: property(sort.property), descending: sort.descending }]
			: []
	);
	const groupBy =
		view.groupBy == null
			? null
			: { property: property(view.groupBy.property), hideEmpty: view.groupBy.hideEmpty };
	return { folder, filters, sorts, groupBy, limit, this: thisPath, today: localDate(new Date()) };
}

/** Days a date filter takes besides a date, in the person's time zone, by their distance from today */
export const RELATIVE_DAYS = new Map([
	['today', 0],
	['yesterday', -1],
	['tomorrow', 1]
]);

/** `today`, `yesterday` or `tomorrow` as `YYYY-MM-DD`, `null` for anything else */
export function relativeDay(value: string, now: Date): string | null {
	const offset = RELATIVE_DAYS.get(value);
	if (offset == null) {
		return null;
	}
	const day = new Date(now);
	day.setDate(day.getDate() + offset);
	return localDate(day);
}

/** `YYYY-MM-DD` in this computer's time zone, so relative dates follow the person's day */
export function localDate(date: Date): string {
	const pad = (n: number): string => String(n).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function filterValue(type: TPropertyType, value: unknown): string | number | boolean | null {
	if (value == null || value === '') {
		return null;
	}
	if (type === 'checkbox') {
		return value === true || value === 'true';
	}
	if (typeof value === 'number' || typeof value === 'boolean') {
		return value;
	}
	if (type === 'number') {
		const n = Number(value);
		return Number.isFinite(n) ? n : null;
	}
	return String(value);
}

/**
 * Properties for a new row, so it shows in the view it was added to: values its filters ask for, also in `all:`
 * groups. `thisTitle` is the page showing the view, which `contains: this` means.
 */
export function newRowProperties(
	schema: TDatabaseSchema,
	view: TView,
	thisTitle: string | null = null
): Record<string, unknown> {
	const properties: Record<string, unknown> = {};
	const apply = (filter: TFilter): void => {
		const property = schema.properties.find((p) => p.name === filter.property);
		const value = property == null ? null : filterValue(property.type, filter.value);
		if (property == null || value == null || property.isReverse === true) {
			return;
		}
		if (filter.op === 'is' && property.type === 'date') {
			properties[filter.property] = relativeDay(String(value), new Date()) ?? value;
		} else if (filter.op === 'is' && property.type !== 'relation') {
			properties[filter.property] = property.type === 'multi_select' ? [value] : value;
		} else if (filter.op === 'in_group' && property.type === 'status') {
			// The group's first option, like Notion
			const option = property.options?.find((o) => property.groups?.[o] === value);
			if (option != null) {
				properties[filter.property] = option;
			}
		} else if (filter.op === 'contains' && property.type === 'multi_select') {
			properties[filter.property] = [value];
		} else if (filter.op === 'contains' && isEditableRelation(property)) {
			const title = value === 'this' ? thisTitle : String(value);
			if (title != null) {
				properties[filter.property] = [`[[${title}]]`];
			}
		}
	};
	const visit = (node: TFilterNode): void => {
		if ('all' in node) {
			node.all.forEach(visit);
		} else if (!('any' in node)) {
			apply(node);
		}
	};
	view.filters.forEach(apply);
	view.groups?.forEach(visit);
	return properties;
}

export interface TCondition {
	label: string;
	op: FilterOp;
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
		case 'url':
		case 'email':
		case 'phone':
			return [{ label: 'contains', op: 'contains' }, { label: 'is', op: 'is' }, ...empty];
		case 'select':
			return [{ label: 'is', op: 'is' }, { label: 'is not', op: 'is_not' }, ...empty];
		case 'status':
			return [
				{ label: 'is', op: 'is' },
				{ label: 'is not', op: 'is_not' },
				{ label: 'is in group', op: 'in_group' },
				...empty
			];
		case 'multi_select':
		case 'relation':
			return [{ label: 'contains', op: 'contains' }, ...empty];
		case 'number':
		case 'rollup':
		case 'formula':
			return [
				{ label: '=', op: 'is' },
				{ label: '≠', op: 'is_not' },
				{ label: '>', op: 'above' },
				{ label: '<', op: 'below' },
				...empty
			];
		case 'date':
		case 'created':
		case 'edited':
			return [
				{ label: 'is', op: 'is' },
				{ label: 'is before', op: 'below' },
				{ label: 'is after', op: 'above' },
				{ label: 'is on or before', op: 'on_or_before' },
				{ label: 'is on or after', op: 'on_or_after' },
				{ label: 'is within', op: 'within' },
				...empty
			];
		case 'checkbox':
			return [
				{ label: 'is checked', op: 'is', value: true },
				{ label: 'is not checked', op: 'is', value: false }
			];
	}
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
	if (type === 'multi_select') {
		return trimmed
			.split(',')
			.map((item) => item.trim())
			.filter((item) => item !== '');
	}
	return trimmed;
}

/** `name`, or `name 2`, `name 3` and so on when another view already has it */
/**
 * The properties a view shows, in order: its `columns`, or by default every property in a table and the first
 * few in a list or gallery, which show one line or a small card per row
 */
export function shownProperties(view: TView, properties: TProperty[]): TProperty[] {
	if (view.columns != null) {
		return view.columns.flatMap((name) => properties.find((p) => p.name === name) ?? []);
	}
	const count = view.type === 'list' ? 3 : view.type === 'gallery' ? 4 : Number.POSITIVE_INFINITY;
	return properties.slice(0, count);
}

/** Types a view can group by, like Notion's boards and grouped tables */
export const GROUP_TYPES = new Set<TPropertyType>([
	'select',
	'status',
	'multi_select',
	'relation',
	'checkbox'
]);

/** `name`, or `name 2`, `name 3` and so on when it is taken */
export function freeName(taken: readonly string[], name: string): string {
	const set = new Set(taken);
	if (!set.has(name)) {
		return name;
	}
	let n = 2;
	while (set.has(`${name} ${n}`)) {
		n++;
	}
	return `${name} ${n}`;
}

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
