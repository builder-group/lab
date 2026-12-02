import { Document, isMap, isSeq, parse, parseDocument } from 'yaml';
import { FILTER_OPERATORS, VIEW_TYPES } from '@/environment';
import {
	DEFAULT_VIEW,
	filtersToYaml,
	groupByToYaml,
	sortsToYaml,
	type TFilter,
	type TFilterGroup,
	type TFilterNode,
	type TGroupBy,
	type TProperty,
	type TSort,
	type TView,
	type TViewType
} from '../database';
import { layoutOf } from '../layouts';

/**
 * A ` ```kioku-view ` block: a database's saved view shown in a page, with this block's own filters added and its
 * sort, layout, grouping, columns and dragged order replacing the view's. See
 * crates/kioku-markdown/SPEC.md, "View".
 */
export interface TEmbedSpec {
	/** The database folder, or its name when only one database has it */
	database: string | null;
	/** A saved view's name; all rows without one */
	view: string | null;
	type?: TViewType;
	/** This block's own filters and `any:` / `all:` groups */
	filters: Pick<TView, 'filters' | 'groups'>;
	sorts?: TSort[];
	/** `null` for `group_by: none`, which turns the view's grouping off */
	groupBy?: TGroupBy | null;
	columns?: string[];
	order?: string[];
	/** Columns dragged to a width of their own, in px by property name */
	widths?: Record<string, number>;
	/** Rows shown before "Load more", which adds as many again; the embed's default when left out */
	limit?: number;
}

export function parseEmbed(source: string): TEmbedSpec {
	return readSpec(loadBlock(source));
}

/** A tab of a block with `tabs:`: its label and the view it shows */
export interface TEmbedTab {
	name: string;
	spec: TEmbedSpec;
}

/**
 * The tabs of a block that has `tabs:`, like a Notion linked view's, or `null` for a block of one view. Each tab
 * holds the keys of a one-view block and `name`, its label; a tab without `database:` shows the block's. A tab
 * without a name is called by its view, else by its database. Two tabs of one name are told apart with ` 2`, since
 * the view bar picks tabs by name.
 */
export function parseEmbedTabs(source: string): TEmbedTab[] | null {
	const loaded = loadBlock(source);
	const list = loaded['tabs'];
	if (!Array.isArray(list)) {
		return null;
	}
	const shared = loaded['database'];
	const taken = new Set<string>();
	return (list as unknown[]).map((item) => {
		const tab = asRecord(item) ?? {};
		const spec = readSpec(tab['database'] == null ? { ...tab, database: shared } : tab);
		const written = tab['name'];
		const base =
			(typeof written === 'string' && written.trim()) ||
			spec.view ||
			spec.database?.split('/').pop() ||
			'View';
		let name = base;
		for (let n = 2; taken.has(name); n++) {
			name = `${base} ${String(n)}`;
		}
		taken.add(name);
		return { name, spec };
	});
}

function loadBlock(source: string): Record<string, unknown> {
	try {
		const value: unknown = parse(source, { schema: 'core' });
		return asRecord(value) ?? {};
	} catch {
		// A block halfway through a hand edit shows the database picker
		return {};
	}
}

function readSpec(loaded: Record<string, unknown>): TEmbedSpec {
	const text = (key: string): string | null => {
		const value = loaded[key];
		return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
	};
	const parsed = readBlockView(loaded);
	const spec: TEmbedSpec = {
		database: text('database'),
		view: text('view'),
		filters: {
			filters: parsed.filters,
			...(parsed.groups != null ? { groups: parsed.groups } : {})
		}
	};
	if (parsed.type != null) {
		spec.type = parsed.type;
	}
	if (Array.isArray(loaded['sort'])) {
		spec.sorts = parsed.sorts;
	}
	if (loaded['group_by'] === 'none') {
		spec.groupBy = null;
	} else if (parsed.groupBy != null) {
		spec.groupBy = parsed.groupBy;
	}
	if (parsed.columns != null) {
		spec.columns = parsed.columns;
	}
	if (parsed.order != null) {
		spec.order = parsed.order;
	}
	if (parsed.widths != null) {
		spec.widths = parsed.widths;
	}
	const limit = loaded['limit'];
	if (typeof limit === 'number' && Number.isInteger(limit) && limit > 0) {
		spec.limit = limit;
	}
	return spec;
}

/*
 * The block's own view settings, read like `read_view` in `src-tauri/src/modules/database/definition.rs` reads a
 * saved view, with its operator words from there. Note: the block is read here, synchronously, because its edits
 * are worked out from what it shows as the person types; database.yaml's views come from Rust, and Rust checks a
 * block (`definition::check_block`) for agents. Moves to Rust with the database view block.
 */
function readBlockView(loaded: Record<string, unknown>): TView {
	const view: TView = { name: '', filters: [], sorts: [] };
	const type = loaded['type'];
	if (typeof type === 'string' && VIEW_TYPES.includes(type as TViewType)) {
		view.type = type as TViewType;
	}
	// `filter:` is a list, and a lone `any:` or `all:` group counts as a list of one
	const filter = loaded['filter'];
	const items: unknown[] = Array.isArray(filter) ? filter : filter != null ? [filter] : [];
	const groups: TFilterGroup[] = [];
	for (const node of items.flatMap(readFilter)) {
		if ('op' in node) {
			view.filters.push(node);
		} else {
			groups.push(node);
		}
	}
	if (groups.length > 0) {
		view.groups = groups;
	}
	const sort = loaded['sort'];
	view.sorts = (Array.isArray(sort) ? (sort as unknown[]) : []).flatMap((value): TSort[] => {
		const s = asRecord(value);
		return typeof s?.['property'] === 'string'
			? [{ property: s['property'], descending: s['order'] === 'descending' }]
			: [];
	});
	// `group_by: Status` is short for `group_by: { property: Status }`
	const groupBy = loaded['group_by'];
	const group = typeof groupBy === 'string' ? { property: groupBy } : asRecord(groupBy);
	if (typeof group?.['property'] === 'string' && group['property'] !== 'none') {
		const hidden = group['hidden'];
		view.groupBy = {
			property: group['property'],
			hideEmpty: group['hide_empty'] === true,
			...(Array.isArray(hidden) ? { hidden: hidden as unknown[] } : {}),
			...(group['show_no_value'] === true ? { showNoValue: true } : {})
		};
	}
	const columns = loaded['columns'];
	if (Array.isArray(columns)) {
		view.columns = columns.map(String);
	}
	const order = loaded['order'];
	if (Array.isArray(order)) {
		view.order = order.map(String);
	}
	// Whole px only, as Rust's `read_view` reads them
	const widths = Object.entries(asRecord(loaded['widths']) ?? {}).filter(
		(entry): entry is [string, number] => Number.isInteger(entry[1]) && (entry[1] as number) > 0
	);
	if (widths.length > 0) {
		view.widths = Object.fromEntries(widths);
	}
	return view;
}

function readFilter(value: unknown): TFilterNode[] {
	const f = asRecord(value);
	if (f == null) {
		return [];
	}
	for (const key of ['any', 'all'] as const) {
		const list = f[key];
		if (Array.isArray(list)) {
			const nodes = (list as unknown[]).flatMap(readFilter);
			return [key === 'any' ? { any: nodes } : { all: nodes }];
		}
	}
	const property = f['property'];
	const found = FILTER_OPERATORS.find(([word]) => word in f);
	if (typeof property !== 'string' || found == null) {
		return [];
	}
	const [word, op] = found;
	const written = f[word];
	// `is_empty: false` reads as "is not empty"
	if (op === 'is_empty' || op === 'is_not_empty') {
		const isEmpty = op === 'is_empty' && written !== false;
		return [{ property, op: isEmpty ? 'is_empty' : 'is_not_empty', value: null }];
	}
	const condition: TFilter = { property, op, value: written };
	return [condition];
}

function asRecord(value: unknown): Record<string, unknown> | null {
	return value != null && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

/**
 * The view a block shows: the saved one with the block's filters added and its sort, layout, grouping and
 * columns replacing the view's
 */
export function embedView(spec: TEmbedSpec, views: TView[]): TView {
	const saved =
		spec.view == null ? DEFAULT_VIEW : (views.find((v) => v.name === spec.view) ?? DEFAULT_VIEW);
	const { groupBy: savedGroupBy, ...rest } = saved;
	const groupBy = spec.groupBy === undefined ? savedGroupBy : spec.groupBy;
	const groups = [...(saved.groups ?? []), ...(spec.filters.groups ?? [])];
	return {
		...rest,
		...(spec.type != null ? { type: spec.type } : {}),
		filters: [...saved.filters, ...spec.filters.filters],
		...(groups.length ? { groups } : {}),
		sorts: spec.sorts ?? saved.sorts,
		...(groupBy != null ? { groupBy } : {}),
		...(spec.columns != null ? { columns: spec.columns } : {}),
		...(spec.order != null ? { order: spec.order } : {}),
		...(spec.widths != null ? { widths: { ...saved.widths, ...spec.widths } } : {})
	};
}

export interface TEmbedChange {
	database?: string;
	/** `null` shows all rows */
	view?: string | null;
	filters?: Pick<TView, 'filters' | 'groups'>;
	/** `null` goes back to the saved view's sort */
	sorts?: TSort[] | null;
	type?: TViewType | null;
	/** `none` turns the view's grouping off; `null` goes back to the saved view's */
	groupBy?: TGroupBy | 'none' | null;
	/** `null` goes back to the saved view's columns; an empty list hides every property */
	columns?: string[] | null;
	/** `null` goes back to the saved view's */
	order?: string[] | null;
	/** The block's own column widths; `null` goes back to the saved view's */
	widths?: Record<string, number> | null;
	/** `null` goes back to the embed's default */
	limit?: number | null;
}

/**
 * A change the block's editors made, from the view it showed to the next: only what changed is written, and a
 * value that matches the saved view's goes back to it, so the block stays as short as it can
 */
export function embedChange(current: TView, next: TView, saved: TView): TEmbedChange {
	const same = (a: unknown, b: unknown): boolean =>
		JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
	const change: TEmbedChange = {};
	if (!same(current.filters, next.filters) || !same(current.groups, next.groups)) {
		change.filters = {
			filters: next.filters,
			...(next.groups != null ? { groups: next.groups } : {})
		};
	}
	if (!same(current.sorts, next.sorts)) {
		change.sorts = same(next.sorts, saved.sorts) ? null : next.sorts;
	}
	if (!same(current.groupBy, next.groupBy)) {
		change.groupBy = same(next.groupBy, saved.groupBy) ? null : (next.groupBy ?? 'none');
	}
	if (!same(current.columns, next.columns)) {
		change.columns = same(next.columns, saved.columns) ? null : (next.columns ?? null);
	}
	if (!same(current.order, next.order)) {
		change.order = same(next.order, saved.order) ? null : (next.order ?? null);
	}
	if (!same(current.widths, next.widths)) {
		// Only the widths the view doesn't have
		const own = Object.entries(next.widths ?? {}).filter(([name, w]) => saved.widths?.[name] !== w);
		change.widths = own.length > 0 ? Object.fromEntries(own) : null;
	}
	const layout = layoutOf(next);
	if (layoutOf(current) !== layout) {
		change.type = layout === layoutOf(saved) ? null : layout.type;
	}
	return change;
}

/**
 * The block's YAML with a change, keeping its other keys, comments and formatting as written. `tab` is the index
 * of the tab under `tabs:` the change is for, in a block with tabs.
 */
export function withEmbed(
	source: string,
	change: TEmbedChange,
	properties: TProperty[],
	tab?: number
): string {
	let doc: Document = parseDocument(source);
	if (doc.errors.length || !isMap(doc.contents)) {
		if (tab != null) {
			return source;
		}
		// A block map, so keys are written one per line
		doc = new Document({});
	}
	const target = tab == null ? doc.contents : doc.getIn(['tabs', tab], true);
	if (!isMap(target)) {
		return source;
	}
	const set = (key: string, value: unknown): void => {
		if (value == null || (Array.isArray(value) && !value.length)) {
			target.delete(key);
		} else {
			target.set(key, doc.createNode(value));
		}
	};
	if (change.database !== undefined) {
		set('database', change.database);
	}
	if (change.view !== undefined) {
		set('view', change.view);
	}
	if (change.type !== undefined) {
		set('type', change.type);
	}
	if (change.filters !== undefined) {
		set('filter', filtersToYaml(change.filters, properties));
	}
	if (change.sorts !== undefined) {
		set('sort', change.sorts == null ? null : sortsToYaml(change.sorts));
	}
	if (change.groupBy !== undefined) {
		const { groupBy } = change;
		set('group_by', groupBy == null || groupBy === 'none' ? groupBy : groupByToYaml(groupBy));
	}
	if (change.order !== undefined) {
		set('order', change.order);
	}
	if (change.limit !== undefined) {
		set('limit', change.limit);
	}
	if (change.widths !== undefined) {
		set('widths', change.widths);
	}
	if (change.columns === null) {
		target.delete('columns');
	} else if (change.columns !== undefined) {
		// On one line, like database.yaml's examples; an empty list stays, since it hides every property
		const node = doc.createNode(change.columns);
		if (isSeq(node)) {
			node.flow = true;
		}
		target.set('columns', node);
	}
	// A fence's text has no final newline
	return toText(doc)
		.replace(/^\{\}\n?$/, '')
		.trimEnd();
}

/**
 * The block's settings as text, in the style people write by hand: `[A, B]` lists and `{ name: A }` maps. The YAML
 * library pads both kinds or neither. Template variables such as `{{start:DD.MM}}` stay as written.
 */
function toText(doc: Document): string {
	return doc
		.toString({ lineWidth: 0, flowCollectionPadding: false })
		.replace(/(?<!\{)\{(\w[^{}\n]*?:[^{}\n]*)\}(?!\})/g, '{ $1 }');
}
