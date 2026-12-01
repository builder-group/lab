import { isMap, isScalar, isSeq } from 'yaml';
import { addDays, isoDay } from '@/components';
import {
	RELATIVE_DAYS as RELATIVE_DAY_OFFSETS,
	type Database,
	type DatabaseProperty,
	type DatabaseView,
	type FilterNode,
	type FilterOp,
	type NumberFormat,
	type PropertyType,
	type RowQuery,
	type StatusGroup,
	type ViewFilter,
	type ViewGroupBy,
	type ViewSort,
	type ViewType
} from '@/environment';
import { titleOf } from '../workspace';
import { editYaml, mergeValue } from './yaml-edit';

/*
 * A database as Rust reads its database.yaml (`read_database`, `src-tauri/src/modules/database/definition.rs`):
 * its properties, the reverse sides other databases add, views, templates and diagnostics. The window never
 * parses the file itself; it edits it keeping its comments, see `withViews` and schema-edit.ts.
 */
export type TDatabaseSchema = Omit<Database, 'views'> & { views: TView[] };
export type TProperty = DatabaseProperty;
export type TPropertyType = PropertyType;
export type TStatusGroup = StatusGroup;
export type TNumberFormat = NumberFormat;
/** A saved way to look at a database: which rows show, in what order and how */
export type TView = Omit<DatabaseView, 'groups'> & { groups?: TFilterGroup[] | null };
export type TViewType = ViewType;
/** A condition on a property, or `TITLE` for the page title */
export type TFilter = ViewFilter;
// The bindings' `FilterGroup` as a plain union, so `'any' in node` narrows it. A `Database` from Rust is a
// `TDatabaseSchema` as it is.
export type TFilterGroup = { any: TFilterNode[] } | { all: TFilterNode[] };
export type TFilterNode = TFilter | TFilterGroup;
export type TGroupBy = ViewGroupBy;
export type TSort = ViewSort;

/** Status groups in order with their names in Notion */
export const STATUS_GROUPS: { group: TStatusGroup; label: string }[] = [
	{ group: 'todo', label: 'To-do' },
	{ group: 'doing', label: 'In progress' },
	{ group: 'done', label: 'Complete' }
];

/** Values the index works out; the app shows them but never writes them to files */
export const COMPUTED_TYPES = new Set<TPropertyType>([
	'created',
	'edited',
	'relation',
	'rollup',
	'formula'
]);

/** Whether a property holds days: a date, or when a row was created or last edited */
export function isDateType(type: TPropertyType | 'title' | undefined): boolean {
	return type === 'date' || type === 'created' || type === 'edited';
}

/** The title column. Files name their pages, so the title isn't a property in frontmatter */
export const TITLE = 'Name';

export const DEFAULT_VIEW: TView = { name: 'All', filters: [], sorts: [] };

/** The layouts as database.yaml names them, in the order Notion offers them */
export const VIEW_TYPES: readonly TViewType[] = ['table', 'board', 'list', 'gallery'];

/** The database's own properties, then the reverse sides other databases add */
export function allProperties(schema: TDatabaseSchema): TProperty[] {
	return [...schema.properties, ...schema.reverse];
}

/** What Rust found in the shown view and the file as a whole that changes what the view shows */
export function viewProblems(schema: TDatabaseSchema, view: string): string[] {
	return schema.diagnostics.flatMap((d) => {
		const isFile = d.kind === 'syntax' || d.kind === 'format';
		return (d.kind === 'view' && d.view === view) || isFile ? [d.message] : [];
	});
}

/**
 * The folder a ```kioku-view block's `database:` names: a folder path, or a folder name or a title when only one
 * database has it, compared without case, as Rust's `Schemas::find_folder` reads it. `null` when no database or
 * more than one matches. A relation's comes from Rust as `databaseFolder`.
 */
export function resolveDatabase(name: string, folders: readonly string[]): string | null {
	const key = nameKey(name.replace(/^\/+|\/+$/g, ''));
	const byPath = folders.find((f) => nameKey(f) === key);
	if (byPath != null) {
		return byPath;
	}
	const byName = folders.filter(
		(f) => nameKey(f.split('/').pop() ?? f) === key || nameKey(titleOf(f)) === key
	);
	return byName.length === 1 ? (byName[0] ?? null) : null;
}

// A name as names compare: NFC and lower case, accents kept (`kioku_format::names::fold`)
function nameKey(name: string): string {
	return name.normalize('NFC').toLowerCase();
}

/** Relations that store links can be edited; date matches are worked out */
export function isEditableRelation(property: TProperty): boolean {
	return property.type === 'relation' && property.matchDate == null;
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

/** A view's `group_by` as database.yaml and embedded views write it */
export function groupByToYaml(groupBy: TGroupBy): Record<string, unknown> {
	return {
		property: groupBy.property,
		...(groupBy.hideEmpty ? { hide_empty: true } : {}),
		...(groupBy.sort != null && groupBy.sort !== 'manual' ? { sort: groupBy.sort } : {}),
		...(groupBy.colors === false ? { colors: false } : {}),
		...(groupBy.showNoValue === true ? { show_no_value: true } : {}),
		...(groupBy.hidden != null && groupBy.hidden.length > 0 ? { hidden: groupBy.hidden } : {})
	};
}

/**
 * `written`, a view as the file has it, with each key whose value differs between `before` and `after` set to
 * `after`'s, or taken out where `after` has none
 */
function changedKeys(
	written: unknown,
	before: Record<string, unknown>,
	after: Record<string, unknown>
): unknown {
	if (typeof written !== 'object' || written == null || Array.isArray(written)) {
		return after;
	}
	const changed = new Set(
		[...Object.keys(before), ...Object.keys(after)].filter(
			(key) => JSON.stringify(before[key]) !== JSON.stringify(after[key])
		)
	);
	const next = Object.entries(written).filter(([key]) => !changed.has(key) || key in after);
	return Object.fromEntries([
		...next.map(([key, value]) => [key, changed.has(key) ? after[key] : value] as const),
		...[...changed]
			.filter((key) => key in after && !(key in written))
			.map((key) => [key, after[key]] as const)
	]);
}

function viewToYaml(view: TView, properties: TProperty[]): Record<string, unknown> {
	const filter = filtersToYaml(view, properties);
	const sort = sortsToYaml(view.sorts);
	return {
		name: view.name,
		...(view.type != null ? { type: view.type } : {}),
		...(filter.length ? { filter } : {}),
		...(sort.length ? { sort } : {}),
		...(view.groupBy != null ? { group_by: groupByToYaml(view.groupBy) } : {}),
		...(view.columns != null ? { columns: view.columns } : {}),
		...(view.order != null && view.order.length > 0 ? { order: view.order } : {}),
		...(view.wrap != null && view.wrap.length > 0 ? { wrap: view.wrap } : {}),
		...(view.open != null && view.open !== 'side_peek' ? { open: view.open } : {}),
		...(view.widths != null && Object.keys(view.widths).length > 0 ? { widths: view.widths } : {}),
		...(view.calculate != null && Object.keys(view.calculate).length > 0
			? { calculate: view.calculate }
			: {}),
		...(view.preview != null ? { preview: view.preview } : {}),
		...(view.cardSize != null && view.cardSize !== 'medium' ? { card_size: view.cardSize } : {})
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
	const isDate = isDateType(type);
	// The words database.yaml reads best in: `after: today` for a date, `at_least: 3` for a number
	const words: Partial<Record<FilterOp, string>> = isDate
		? { above: 'after', below: 'before' }
		: { on_or_after: 'at_least', on_or_before: 'at_most' };
	return { property: node.property, [words[node.op] ?? node.op]: node.value ?? null };
}

/**
 * Writes the views into database.yaml, changing only the lines of what changed: a filter added to a view is the
 * filter's lines. Every other key, comment and line stays as written. Given `before`, the views as they were read,
 * a view's key is written only when its value changed from `before`'s, so a view that changed nothing, or a key of
 * one that did, stays as written even where Kioku would write it otherwise, such as a filter's groups among its
 * conditions.
 */
export function withViews(
	text: string,
	views: TView[],
	properties: TProperty[],
	before?: TView[]
): string {
	const value = views.map((v) => viewToYaml(v, properties));
	return editYaml(
		text,
		(doc) => {
			const current = doc.get('views', true);
			if (current != null) {
				const written = isSeq(current) ? (current.toJSON() as unknown[]) : null;
				const next =
					before != null && written?.length === views.length && before.length === views.length
						? value.map((view, i) =>
								changedKeys(written[i], viewToYaml(before[i] as TView, properties), view)
							)
						: value;
				doc.set('views', mergeValue(doc, current, next));
				return;
			}
			const pair = doc.createPair('views', mergeValue(doc, null, value));
			if (!isMap(doc.contents)) {
				doc.contents = doc.createNode({});
			}
			// A new section gets a blank line before it, like the sections people write by hand
			if (isScalar(pair.key) && doc.contents.items.length > 0) {
				pair.key.spaceBefore = true;
			}
			doc.contents.items.push(pair);
		},
		'database.yaml has a syntax error, so views were not saved'
	);
}

/**
 * What the index needs to show a view. `thisPath` is the page showing it, which `contains: this` means, and
 * `search` the words typed in the view's search, which isn't saved.
 * The index reads property types from database.yaml itself, including reverse sides other databases add.
 */
export function toRowQuery(
	folder: string,
	schema: TDatabaseSchema,
	view: TView,
	limit: number,
	thisPath: string | null = null,
	search = ''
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
	const groupSort = view.groupBy?.sort;
	// A board's multi-select columns count their own cards, so it hides empty ones itself, see BoardView
	const isMultiBoard =
		view.type === 'board' && find(view.groupBy?.property ?? '')?.type === 'multi_select';
	const groupBy =
		view.groupBy == null
			? null
			: {
					property: property(view.groupBy.property),
					hideEmpty: view.groupBy.hideEmpty && !isMultiBoard,
					...(groupSort === 'ascending' || groupSort === 'descending'
						? { descending: groupSort === 'descending' }
						: {})
				};
	// A table's foot, worked out over every matching row
	const calculate =
		(view.type ?? 'table') === 'table'
			? Object.entries(view.calculate ?? {}).flatMap(([name, fn]) =>
					name === TITLE || find(name) != null ? [{ property: property(name), function: fn }] : []
				)
			: [];
	// A dragged order applies while the view has no sort, like Notion's manual order
	const order =
		sorts.length === 0 && view.order != null && view.order.length > 0 ? view.order : null;
	return {
		folder,
		filters,
		sorts,
		groupBy,
		...(order != null ? { order } : {}),
		limit,
		this: thisPath,
		today: isoDay(new Date()),
		...(calculate.length > 0 ? { calculate } : {}),
		...(search.trim() !== '' ? { search: search.trim() } : {})
	};
}

/** Days a date filter takes besides a date, by their distance from today, counted in the person's time zone */
export const RELATIVE_DAYS = new Map<string, number>(RELATIVE_DAY_OFFSETS);

/** `today`, `yesterday` or `tomorrow` as `YYYY-MM-DD`, `null` for anything else */
export function relativeDay(value: string, now: Date): string | null {
	const offset = RELATIVE_DAYS.get(value);
	return offset == null ? null : addDays(isoDay(now), offset);
}

/** A filter's value as the index compares it; `null` while it has none yet, which hides nothing */
function filterValue(type: TPropertyType, value: unknown): TFilterValue {
	if (Array.isArray(value)) {
		const items = value.flatMap((item) => {
			const one = filterValue(type, item);
			return one == null || typeof one === 'object' ? [] : [one];
		});
		return items.length > 0 ? items : null;
	}
	if (isDaySpan(value)) {
		return value.start !== '' && value.end !== '' ? value : null;
	}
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

type TFilterValue = string | number | boolean | (string | number | boolean)[] | TDaySpan | null;

/** The days `between` takes, both included */
export interface TDaySpan {
	start: string;
	end: string;
}

export function isDaySpan(value: unknown): value is TDaySpan {
	return typeof value === 'object' && value != null && !Array.isArray(value) && 'start' in value;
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
		const given = property == null ? null : filterValue(property.type, filter.value);
		// Of several ticked options, a new row takes the first, like Notion
		const value = Array.isArray(given) ? given[0] : given;
		if (
			property == null ||
			value == null ||
			typeof value === 'object' ||
			property.isReverse === true
		) {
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
}

/** The conditions a filter offers for a type, in Notion's words and order */
export function conditionsFor(type: TPropertyType | 'title'): TCondition[] {
	const empty: TCondition[] = [
		{ label: 'Is empty', op: 'is_empty' },
		{ label: 'Is not empty', op: 'is_not_empty' }
	];
	switch (type) {
		// Notion's Files & media filters by whether it has files
		case 'files':
			return empty;
		case 'title':
		case 'text':
		case 'url':
		case 'email':
		case 'phone':
			return [
				{ label: 'Is', op: 'is' },
				{ label: 'Is not', op: 'is_not' },
				{ label: 'Contains', op: 'contains' },
				{ label: 'Does not contain', op: 'does_not_contain' },
				{ label: 'Starts with', op: 'starts_with' },
				{ label: 'Ends with', op: 'ends_with' },
				...empty
			];
		case 'select':
			return [{ label: 'Is', op: 'is' }, { label: 'Is not', op: 'is_not' }, ...empty];
		case 'status':
			return [
				{ label: 'Is', op: 'is' },
				{ label: 'Is not', op: 'is_not' },
				{ label: 'Is in group', op: 'in_group' },
				...empty
			];
		case 'multi_select':
		case 'relation':
			return [
				{ label: 'Contains', op: 'contains' },
				{ label: 'Does not contain', op: 'does_not_contain' },
				...empty
			];
		case 'number':
		case 'rollup':
		case 'formula':
			return [
				{ label: '=', op: 'is' },
				{ label: '≠', op: 'is_not' },
				{ label: '>', op: 'above' },
				{ label: '<', op: 'below' },
				{ label: '≥', op: 'on_or_after' },
				{ label: '≤', op: 'on_or_before' },
				...empty
			];
		case 'date':
		case 'created':
		case 'edited':
			return [
				{ label: 'Is', op: 'is' },
				{ label: 'Is before', op: 'below' },
				{ label: 'Is after', op: 'above' },
				{ label: 'Is on or before', op: 'on_or_before' },
				{ label: 'Is on or after', op: 'on_or_after' },
				{ label: 'Is between', op: 'between' },
				{ label: 'Is relative to today', op: 'within' },
				...empty
			];
		case 'checkbox':
			return [{ label: 'Is', op: 'is' }];
	}
}

/** The condition a new filter starts with, as in Notion: contains for text, relative dates for a date */
export function defaultOp(type: TPropertyType | 'title'): FilterOp {
	switch (type) {
		case 'title':
		case 'text':
		case 'url':
		case 'email':
		case 'phone':
		case 'multi_select':
		case 'relation':
			return 'contains';
		case 'date':
		case 'created':
		case 'edited':
			return 'within';
		default:
			return 'is';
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

/**
 * The properties a view shows, in order: its `columns`, or by default every property in a table and the first
 * few in a list, board or gallery, which show one line or a small card per row
 */
export function shownProperties(view: TView, properties: TProperty[]): TProperty[] {
	if (view.columns != null) {
		return view.columns.flatMap((name) => properties.find((p) => p.name === name) ?? []);
	}
	const count =
		view.type === 'list' || view.type === 'board'
			? 3
			: view.type === 'gallery'
				? 4
				: Number.POSITIVE_INFINITY;
	return properties.slice(0, count);
}

/** Types a board makes its columns from first, like Notion, which offers a status, then a select */
const BOARD_TYPES: TPropertyType[] = ['status', 'select'];

/**
 * The view as its layout shows it: a board without `group_by` groups by the first status or select property,
 * as Notion picks one for a new board
 */
export function layoutView(view: TView, properties: TProperty[]): TView {
	if (view.type === 'board' && view.groupBy == null) {
		const first = BOARD_TYPES.flatMap((type) => properties.filter((p) => p.type === type))[0];
		return first == null ? view : { ...view, groupBy: { property: first.name, hideEmpty: false } };
	}
	return view;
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

/**
 * Whether a view grouped for the first time hides its empty groups: a table's and a list's do, as Notion's, so a
 * grouping shows only groups with pages; a board shows every column, since cards are dragged into empty ones
 */
export function hidesEmptyGroups(view: TView): boolean {
	return (view.type ?? 'table') !== 'board';
}

/**
 * Notion's Calculate, the functions a table's foot shows under a column, `calculate:` in the view by property name.
 * Every type counts; numbers add up and compare, and checkboxes count what is checked. Rust works them out over
 * every matching row, see `compute::calculate`.
 */
export const CALCULATIONS: readonly TCalculation[] = [
	{ id: 'count', label: 'Count all', short: 'Count' },
	{ id: 'count_values', label: 'Count values', short: 'Values' },
	{ id: 'empty', label: 'Count empty', short: 'Empty' },
	{ id: 'not_empty', label: 'Count not empty', short: 'Not empty' },
	{ id: 'sum', label: 'Sum', short: 'Sum', types: ['number'] },
	{ id: 'average', label: 'Average', short: 'Average', types: ['number'] },
	{ id: 'min', label: 'Min', short: 'Min', types: ['number'] },
	{ id: 'max', label: 'Max', short: 'Max', types: ['number'] },
	{ id: 'checked', label: 'Checked', short: 'Checked', types: ['checkbox'] },
	{ id: 'unchecked', label: 'Unchecked', short: 'Unchecked', types: ['checkbox'] },
	{ id: 'percent_checked', label: 'Percent checked', short: 'Checked', types: ['checkbox'] }
];

export interface TCalculation {
	id: string;
	label: string;
	/** What the foot says before the value */
	short: string;
	/** The types it works on; every type when missing */
	types?: readonly TPropertyType[];
}

/** The calculations a property offers, by its type; the title counts only */
export function calculationsFor(type: TPropertyType | null): TCalculation[] {
	return CALCULATIONS.filter((c) => c.types == null || (type != null && c.types.includes(type)));
}

/** A calculation's value as the foot shows it: a share as a percent, a number with at most two decimals */
export function calculatedText(function_: string, value: unknown): string {
	if (typeof value !== 'number') {
		return '–';
	}
	if (function_ === 'percent_checked') {
		return `${Math.round(value * 100)}%`;
	}
	return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}
