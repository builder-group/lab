import {
	PROPERTY_TYPE_RULES,
	RELATIVE_DAYS as RELATIVE_DAY_LIST,
	TITLE,
	type Database,
	type DatabaseProperty,
	type DatabaseView,
	type Diagnostic,
	type FilterOp,
	type NumberFormat,
	type PropertyType,
	type PropertyVisibility,
	type StatusGroup,
	type ViewFilter,
	type ViewGroupBy,
	type ViewSort,
	type ViewType
} from '@/environment';
import { addDays, addMonths, decimal, foldText, isoDay, percent } from '@/lib';
import type { TLayout } from './layouts/types';

/*
 * A database as Rust reads its database.yaml (`read_database`, `src-tauri/src/modules/database/definition.rs`):
 * its properties, the reverse sides other databases add, views, templates and diagnostics. The window never
 * parses or writes the file itself: it sends edits Rust makes (`DatabaseWrites.edit`).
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

/** When a row's page shows a property, in Notion's words */
export const VISIBILITIES: { value: PropertyVisibility; label: string }[] = [
	{ value: 'show', label: 'Always show' },
	{ value: 'hide_when_empty', label: 'Hide when empty' },
	{ value: 'hide', label: 'Always hide' }
];

/** Whether a property holds days: a date, or when a row was created or last edited */
export function isDateType(type: TPropertyType | 'title' | undefined): boolean {
	return type === 'date' || type === 'created' || type === 'edited';
}

/** The title's column as files call it, which isn't a property in a row's frontmatter */
export { TITLE };

/** What people see for the title's column */
const TITLE_NAME = 'Name';

/** A column's name as people see it, its property's, or Name for the title's */
export function columnName(column: string): string {
	return column === TITLE ? TITLE_NAME : column;
}

/** The names a new property can't have: its database's others and the title's */
export function takenNames(properties: readonly TProperty[]): string[] {
	return [TITLE, TITLE_NAME, ...properties.map((p) => p.name)];
}

export const DEFAULT_VIEW: TView = { name: 'All', filters: [], sorts: [] };

/** Whether a table's view wraps the column `name`, `TITLE` for the title: `wrap: true` wraps every column */
export function wraps(view: TView, name: string): boolean {
	return view.wrap === true || (Array.isArray(view.wrap) && view.wrap.includes(name));
}

/**
 * A table view's `wrap` once the column `name` wraps or stops: under Wrap all content the other columns of `all` are
 * listed, so they keep wrapping, and a list holding every column of `all` is Wrap all content again
 */
export function withWrap(
	view: TView,
	name: string,
	isWrapped: boolean,
	all: readonly string[]
): TView['wrap'] {
	const listed = view.wrap === true ? all : Array.isArray(view.wrap) ? view.wrap : [];
	const next = [...listed.filter((n) => n !== name), ...(isWrapped ? [name] : [])];
	if (next.length === 0) {
		return null;
	}
	return all.every((n) => next.includes(n)) ? true : next;
}

/** The database's own properties, then the reverse sides other databases add */
export function allProperties(schema: TDatabaseSchema): TProperty[] {
	return [...schema.properties, ...schema.reverse];
}

/** Whether a property of a type can hold several values, each a group its row is in where a view groups by it */
export function isManyValued(type: TPropertyType | undefined): boolean {
	return type === 'multi_select' || type === 'relation';
}

/** A property a row's page lists, and when it shows it */
export interface TPageProperty {
	property: TProperty;
	visibility: PropertyVisibility;
}

/** The properties a row's page lists, reverse sides included, in its order */
export function pageProperties(schema: TDatabaseSchema): TPageProperty[] {
	const byName = new Map(allProperties(schema).map((property) => [property.name, property]));
	return schema.page.flatMap(({ name, visibility }) => {
		const property = byName.get(name);
		return property == null ? [] : [{ property, visibility }];
	});
}

/** What Rust found that changes what the view `view` shows: in it, and in its file or view block as a whole */
export function viewProblems(diagnostics: readonly Diagnostic[], view: string): string[] {
	return diagnostics.flatMap((d) => {
		const isOfView = d.kind === 'view' && (d.view == null || d.view === view);
		return isOfView || d.kind === 'syntax' ? [d.message] : [];
	});
}

/**
 * Days a date filter takes besides a date, as Notion's relative dates, in the order the filter offers them, by their
 * distance from today in months and then days, counted in the person's time zone
 */
export const RELATIVE_DAYS = new Map<string, { months: number; days: number }>(
	RELATIVE_DAY_LIST.map(({ name, months, days }) => [name, { months, days }])
);

/** A relative day such as `today` or `one_month_ago` as `YYYY-MM-DD`, `null` for anything else */
export function relativeDay(value: string, now: Date): string | null {
	const distance = RELATIVE_DAYS.get(value);
	return distance == null ? null : addDays(addMonths(isoDay(now), distance.months), distance.days);
}

/** The days `between` takes, both included */
export interface TDaySpan {
	start: string;
	end: string;
}

export function isDaySpan(value: unknown): value is TDaySpan {
	return typeof value === 'object' && value != null && !Array.isArray(value) && 'start' in value;
}

export interface TCondition {
	label: string;
	op: FilterOp;
}

// What a type takes in a view, from Rust (`database::property_types`); the window adds the words
type TTypeRules = (typeof PROPERTY_TYPE_RULES)[number];

function rulesOf(type: TPropertyType | 'title' | null): TTypeRules {
	const kind = type === 'title' ? null : type;
	// Rust lists the title column first and every type after it
	return PROPERTY_TYPE_RULES.find((rules) => rules.type === kind) ?? PROPERTY_TYPE_RULES[0];
}

/** The conditions a filter offers for a type, in Notion's words and order */
export function conditionsFor(type: TPropertyType | 'title'): TCondition[] {
	const operators: readonly FilterOp[] = rulesOf(type).operators;
	// A type that compares dates says so, one that compares numbers says it with signs
	const words = operators.includes('between')
		? DATE_CONDITIONS
		: operators.includes('above')
			? NUMBER_CONDITIONS
			: {};
	return operators.map((op) => ({ op, label: words[op] ?? CONDITIONS[op] }));
}

/** The condition a new filter starts with, as in Notion: contains for text, relative dates for a date */
export function defaultOp(type: TPropertyType | 'title'): FilterOp {
	return rulesOf(type).defaultOperator;
}

/** Whether a type's values are worked out on reading, so the app shows them but never writes them to files */
export function isComputedType(type: TPropertyType): boolean {
	return rulesOf(type).isComputed;
}

/** Whether a view can group by a type, like Notion's boards and grouped tables */
export function isGroupableType(type: TPropertyType): boolean {
	return rulesOf(type).isGroupable;
}

const CONDITIONS: Record<FilterOp, string> = {
	is: 'Is',
	is_not: 'Is not',
	contains: 'Contains',
	does_not_contain: 'Does not contain',
	starts_with: 'Starts with',
	ends_with: 'Ends with',
	above: 'Is above',
	below: 'Is below',
	on_or_after: 'Is at least',
	on_or_before: 'Is at most',
	is_empty: 'Is empty',
	is_not_empty: 'Is not empty',
	in_group: 'Is in group',
	within: 'Is relative to today',
	between: 'Is between'
};

const NUMBER_CONDITIONS: Partial<Record<FilterOp, string>> = {
	is: '=',
	is_not: '≠',
	above: '>',
	below: '<',
	on_or_after: '≥',
	on_or_before: '≤'
};

const DATE_CONDITIONS: Partial<Record<FilterOp, string>> = {
	below: 'Is before',
	above: 'Is after',
	on_or_before: 'Is on or before',
	on_or_after: 'Is on or after'
};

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
		return listItems(trimmed);
	}
	return trimmed;
}

/**
 * The items of a list typed or pasted as text, split at commas outside `[[…]]`, so a link whose page's title holds a
 * comma stays one item, each trimmed and without empty ones
 */
export function listItems(text: string): string[] {
	const items: string[] = [];
	let current = '';
	let depth = 0;
	for (const char of text) {
		if (char === '[') {
			depth++;
		} else if (char === ']') {
			depth = Math.max(0, depth - 1);
		}
		if (char === ',' && depth === 0) {
			items.push(current);
			current = '';
		} else {
			current += char;
		}
	}
	items.push(current);
	return items.map((item) => item.trim()).filter((item) => item !== '');
}

/** The properties `columns` names, in their order, such as those a view shows as Rust works them out */
export function columnsOf(columns: readonly string[], properties: TProperty[]): TProperty[] {
	return columns.flatMap((name) => properties.find((p) => p.name === name) ?? []);
}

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
 * `view` grouped by `name`. A first grouping hides empty groups where the layout's groups are optional sections, as
 * Notion's tables and lists do, and shows them where they are its columns, see `TLayout.groups`.
 */
export function groupedBy(view: TView, name: string, groups: TLayout['groups']): TView {
	return {
		...view,
		groupBy: { property: name, hideEmpty: view.groupBy?.hideEmpty ?? groups === 'optional' }
	};
}

/**
 * Databases to pick from, as Notion lists them: by title, A to Z, each with its folder as `detail` only where another
 * has the same title, so people pick by the names they know
 */
export function databaseChoices(
	folders: Iterable<string>,
	titleOf: (folder: string) => string
): TDatabaseChoice[] {
	const choices = [...folders].map((folder) => ({ folder, title: titleOf(folder) }));
	const count = new Map<string, number>();
	for (const { title } of choices) {
		count.set(foldText(title), (count.get(foldText(title)) ?? 0) + 1);
	}
	return choices
		.map((c) => ({ ...c, detail: (count.get(foldText(c.title)) ?? 0) > 1 ? c.folder : null }))
		.sort((a, b) => a.title.localeCompare(b.title) || a.folder.localeCompare(b.folder));
}

export interface TDatabaseChoice {
	folder: string;
	title: string;
	/** Its folder, where another database has its title */
	detail: string | null;
}

/** A function of Notion's Calculate, a table's foot under a column, `calculate:` in the view by property name */
export type TCalculationFunction = TTypeRules['calculations'][number];

export interface TCalculation {
	id: TCalculationFunction;
	label: string;
	/** What the foot says before the value */
	short: string;
}

const CALCULATIONS: Record<TCalculationFunction, Omit<TCalculation, 'id'>> = {
	count: { label: 'Count all', short: 'Count' },
	count_values: { label: 'Count values', short: 'Values' },
	empty: { label: 'Count empty', short: 'Empty' },
	not_empty: { label: 'Count not empty', short: 'Not empty' },
	sum: { label: 'Sum', short: 'Sum' },
	average: { label: 'Average', short: 'Average' },
	min: { label: 'Min', short: 'Min' },
	max: { label: 'Max', short: 'Max' },
	checked: { label: 'Checked', short: 'Checked' },
	unchecked: { label: 'Unchecked', short: 'Unchecked' },
	percent_checked: { label: 'Percent checked', short: 'Checked' }
};

/**
 * The calculations a property offers by its type, as Rust lists them: every type counts, numbers add up and
 * compare, and checkboxes count what is checked. The title counts only. Rust works them out over every matching
 * row, see `compute::calculate`.
 */
export function calculationsFor(type: TPropertyType | null): TCalculation[] {
	return rulesOf(type).calculations.map((id) => ({ id, ...CALCULATIONS[id] }));
}

/** The calculation `calculate:` names, `null` for a name Kioku doesn't know */
export function calculationNamed(id: string | null | undefined): TCalculation | null {
	const isKnown = id != null && Object.hasOwn(CALCULATIONS, id);
	return isKnown
		? { id: id as TCalculationFunction, ...CALCULATIONS[id as TCalculationFunction] }
		: null;
}

/** `view` calculating the column `name` with `fn`, or no longer calculating it for `null` */
export function withCalculation(view: TView, name: string, fn: TCalculationFunction | null): TView {
	const { [name]: _old, ...rest } = view.calculate ?? {};
	const calculate = fn == null ? rest : { ...rest, [name]: fn };
	return { ...view, calculate: Object.keys(calculate).length > 0 ? calculate : null };
}

/** A calculation's value as the foot shows it: a share as a percent, a number with at most two decimals */
export function calculatedText(function_: string, value: unknown): string {
	if (typeof value !== 'number') {
		return '–';
	}
	if (function_ === 'percent_checked') {
		return percent(value);
	}
	return decimal(value);
}
