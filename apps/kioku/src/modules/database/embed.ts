import yaml from 'js-yaml';
import { Document, isMap, isSeq, parseDocument } from 'yaml';
import {
	DEFAULT_VIEW,
	filtersToYaml,
	parseViewYaml,
	sortsToYaml,
	type TGroupBy,
	type TProperty,
	type TSort,
	type TView,
	type TViewType
} from './database';
import { toText } from './schema-edit';

/**
 * A ` ```kioku-view ` block: a database's saved view shown in a page, with this block's own filters added and its
 * sort, layout, grouping and columns replacing the view's. See docs/workspace-format.md, "Embedded views".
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
}

export function parseEmbed(source: string): TEmbedSpec {
	let loaded: Record<string, unknown> = {};
	try {
		const value = yaml.load(source, { schema: yaml.CORE_SCHEMA });
		if (value != null && typeof value === 'object' && !Array.isArray(value)) {
			loaded = value as Record<string, unknown>;
		}
	} catch {
		// A block halfway through a hand edit shows the database picker
	}
	const text = (key: string): string | null => {
		const value = loaded[key];
		return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
	};
	const parsed = parseViewYaml(
		{
			filter: loaded['filter'],
			sort: loaded['sort'],
			type: loaded['type'],
			group_by: loaded['group_by'],
			columns: loaded['columns']
		},
		''
	);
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
	return spec;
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
		...(spec.columns != null ? { columns: spec.columns } : {})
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
	if ((current.type ?? 'table') !== (next.type ?? 'table')) {
		change.type =
			(next.type ?? 'table') === (saved.type ?? 'table') ? null : (next.type ?? 'table');
	}
	return change;
}

/** The block's YAML with a change, keeping its other keys, comments and formatting as written */
export function withEmbed(source: string, change: TEmbedChange, properties: TProperty[]): string {
	let doc: Document = parseDocument(source);
	if (doc.errors.length || !isMap(doc.contents)) {
		// A block map, so keys are written one per line
		doc = new Document({});
	}
	const set = (key: string, value: unknown): void => {
		if (value == null || (Array.isArray(value) && !value.length)) {
			doc.delete(key);
		} else {
			doc.set(key, doc.createNode(value));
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
		set(
			'group_by',
			groupBy == null || groupBy === 'none'
				? groupBy
				: { property: groupBy.property, ...(groupBy.hideEmpty ? { hide_empty: true } : {}) }
		);
	}
	if (change.columns === null) {
		doc.delete('columns');
	} else if (change.columns !== undefined) {
		// On one line, like database.yaml's examples; an empty list stays, since it hides every property
		const node = doc.createNode(change.columns);
		if (isSeq(node)) {
			node.flow = true;
		}
		doc.set('columns', node);
	}
	// A fence's text has no final newline
	return toText(doc)
		.replace(/^\{\}\n?$/, '')
		.trimEnd();
}
