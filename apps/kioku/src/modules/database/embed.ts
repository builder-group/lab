import yaml from 'js-yaml';
import { Document, isMap, parseDocument } from 'yaml';
import {
	DEFAULT_VIEW,
	filtersToYaml,
	parseViewYaml,
	sortsToYaml,
	type TProperty,
	type TSort,
	type TView,
	type TViewType
} from './database';
import { toText } from './schema-edit';

/**
 * A ` ```kioku-view ` block: a database's saved view shown in a page, with this block's own filters added and its
 * sort and layout replacing the view's. See docs/workspace-format.md, "Embedded views".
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
		{ filter: loaded['filter'], sort: loaded['sort'], type: loaded['type'] },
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
	return spec;
}

/** The view a block shows: the saved one with the block's filters added and its sort and layout replacing */
export function embedView(spec: TEmbedSpec, views: TView[]): TView {
	const saved =
		spec.view == null ? DEFAULT_VIEW : (views.find((v) => v.name === spec.view) ?? DEFAULT_VIEW);
	const groups = [...(saved.groups ?? []), ...(spec.filters.groups ?? [])];
	return {
		...saved,
		...(spec.type != null ? { type: spec.type } : {}),
		filters: [...saved.filters, ...spec.filters.filters],
		...(groups.length ? { groups } : {}),
		sorts: spec.sorts ?? saved.sorts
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
	// A fence's text has no final newline
	return toText(doc)
		.replace(/^\{\}\n?$/, '')
		.trimEnd();
}
