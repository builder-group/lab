import { isMap, isScalar, isSeq, visit, type Document, type YAMLMap, type YAMLSeq } from 'yaml';
import type { TPropertyType, TStatusGroup } from './database';
import { editYaml, mergeValue } from './yaml-edit';

/*
 * Edits of database.yaml's `properties:` that keep every other key, comment and its formatting as written, like
 * `withViews`. Each takes the file's text and returns the new text, changing only the lines of what it changes
 * (`editYaml`), and refuses a file that doesn't parse.
 */

export interface TOption {
	name: string;
	/** Status options only */
	group?: TStatusGroup;
	/** One of `OPTION_COLORS`, kept as written */
	color?: string;
}

/** A new property's settings beyond name and type, by their key in database.yaml */
export type TPropertyConfig = Record<string, string | null>;

const OPTION_TYPES = new Set<TPropertyType>(['select', 'multi_select', 'status']);

/** Options a new status property starts with, like Notion */
export const DEFAULT_STATUS_OPTIONS: TOption[] = [
	{ name: 'Not started', group: 'todo' },
	{ name: 'In progress', group: 'doing' },
	{ name: 'Done', group: 'done' }
];

export function withPropertyAdded(
	text: string,
	name: string,
	type: TPropertyType,
	config: TPropertyConfig = {}
): string {
	return edit(text, (doc) => {
		const item = doc.createNode({ name, type }) as YAMLMap;
		for (const [key, value] of Object.entries(config)) {
			if (value != null) {
				item.set(key, value);
			}
		}
		if (type === 'status') {
			item.set('options', optionsNode(doc, 'status', DEFAULT_STATUS_OPTIONS));
		}
		const properties = doc.get('properties');
		if (isSeq(properties)) {
			properties.add(item);
		} else {
			doc.set('properties', doc.createNode([item]));
		}
	});
}

/**
 * Renames a property and every view, rollup and formula in this file that names it. Rows keep their values
 * under the old key until `renameProperty` renames them in every row.
 */
export function withPropertyRenamed(text: string, from: string, to: string): string {
	return edit(text, (doc) => {
		propertyNode(doc, from).set('name', to);
		visit(doc, {
			Pair: (_key, pair) => {
				const key = isScalar(pair.key) ? pair.key.value : null;
				// Views name properties in `property:`, rollups name their relation in `relation:`
				if ((key === 'property' || key === 'relation') && isScalar(pair.value)) {
					if (pair.value.value === from) {
						pair.value.value = to;
					}
				}
				if ((key === 'columns' || key === 'wrap') && isSeq(pair.value)) {
					for (const item of pair.value.items) {
						if (isScalar(item) && item.value === from) {
							item.value = to;
						}
					}
				}
				// A view's column widths are keyed by property name
				if (key === 'widths' && isMap(pair.value)) {
					for (const width of pair.value.items) {
						if (isScalar(width.key) && width.key.value === from) {
							width.key.value = to;
						}
					}
				}
				if (key === 'formula' && isScalar(pair.value) && typeof pair.value.value === 'string') {
					pair.value.value = renameInFormula(pair.value.value, from, to);
				}
				return undefined;
			}
		});
	});
}

/**
 * Changes a property's type. Options carry over between select, multi-select and status, which then puts
 * every option in To-do; other types drop them.
 */
export function withPropertyType(
	text: string,
	name: string,
	type: TPropertyType,
	config: TPropertyConfig = {}
): string {
	return edit(text, (doc) => {
		const item = propertyNode(doc, name);
		const previous = item.get('type');
		const options = readOptions(item);
		item.set('type', type);
		for (const key of ['database', 'reverse', 'match_date', 'relation', 'property', 'function']) {
			if (type !== 'relation' && type !== 'rollup') {
				item.delete(key);
			}
		}
		if (type !== 'formula') {
			item.delete('formula');
		}
		if (!['number', 'formula', 'rollup'].includes(type)) {
			item.delete('format');
			item.delete('currency');
		}
		if (!OPTION_TYPES.has(type)) {
			item.delete('options');
		} else if (previous !== type && options.length > 0) {
			item.set(
				'options',
				optionsNode(
					doc,
					type,
					options.map((o) => ({ name: o.name, group: o.group ?? 'todo' }))
				)
			);
		} else if (type === 'status' && !options.length) {
			item.set('options', optionsNode(doc, 'status', DEFAULT_STATUS_OPTIONS));
		}
		setConfig(item, config);
	});
}

/** Sets or, for `null`, removes settings such as `format`, `database` or `formula` */
export function withPropertyConfig(text: string, name: string, config: TPropertyConfig): string {
	return edit(text, (doc) => setConfig(propertyNode(doc, name), config));
}

/** Replaces a select, multi-select or status property's options, in order */
export function withOptions(text: string, name: string, options: TOption[]): string {
	return edit(text, (doc) => {
		const item = propertyNode(doc, name);
		const type = item.get('type') as TPropertyType;
		const next = optionsNode(doc, type, options);
		const current = item.get('options', true);
		// Options written in the same form change in place, so one new option is one new line
		const isSameForm =
			isSeq(current) && current.items.every((o) => isMap(o) === isMap(next.items[0]));
		item.set('options', isSameForm ? mergeValue(doc, current, next.toJSON()) : next);
	});
}

/** Adds a copy of a property's settings and options under another name, right after it. Rows keep no values. */
export function withPropertyDuplicated(text: string, name: string, copy: string): string {
	return edit(text, (doc) => {
		const item = propertyNode(doc, name);
		const clone = item.clone() as YAMLMap;
		clone.set('name', copy);
		// A reverse side names one property only, so the copy has none
		clone.delete('reverse');
		const properties = doc.get('properties') as YAMLSeq;
		properties.items.splice(properties.items.indexOf(item) + 1, 0, clone);
	});
}

/** Removes a property and the views' columns, sorts, grouping and filters naming it. Rows keep their values. */
export function withPropertyRemoved(text: string, name: string): string {
	return edit(text, (doc) => {
		const properties = doc.get('properties') as YAMLSeq;
		properties.items = properties.items.filter(
			(item) => !(isMap(item) && item.get('name') === name)
		);
		const views = doc.get('views');
		if (!isSeq(views)) {
			return;
		}
		for (const view of views.items) {
			if (!isMap(view)) {
				continue;
			}
			for (const key of ['columns', 'wrap']) {
				const list = view.get(key);
				if (isSeq(list)) {
					list.items = list.items.filter((c) => !(isScalar(c) && c.value === name));
					if (key === 'wrap' && !list.items.length) {
						view.delete(key);
					}
				}
			}
			const widths = view.get('widths');
			if (isMap(widths)) {
				widths.delete(name);
				if (!widths.items.length) {
					view.delete('widths');
				}
			}
			const groupBy = view.get('group_by');
			if (isMap(groupBy) && groupBy.get('property') === name) {
				view.delete('group_by');
			}
			for (const key of ['sort', 'filter']) {
				const list = view.get(key);
				if (isSeq(list) || isMap(list)) {
					removeConditions(list, name);
				}
				const after = view.get(key);
				if (isSeq(after) && !after.items.length) {
					view.delete(key);
				}
			}
		}
	});
}

function removeConditions(node: YAMLSeq | YAMLMap, name: string): void {
	if (isMap(node)) {
		for (const key of ['any', 'all']) {
			const list = node.get(key);
			if (isSeq(list)) {
				removeConditions(list, name);
			}
		}
		return;
	}
	node.items = node.items.filter((item) => !(isMap(item) && item.get('property') === name));
	for (const item of node.items) {
		if (isMap(item)) {
			removeConditions(item, name);
		}
	}
}

/** `prop("Old")` becomes `prop("New")`, leaving other text alone */
function renameInFormula(formula: string, from: string, to: string): string {
	return formula
		.split(`prop("${from}")`)
		.join(`prop(${JSON.stringify(to)})`)
		.split(`prop('${from}')`)
		.join(`prop(${JSON.stringify(to)})`);
}

function setConfig(item: YAMLMap, config: TPropertyConfig): void {
	for (const [key, value] of Object.entries(config)) {
		if (value == null || value === '') {
			item.delete(key);
		} else {
			item.set(key, value);
		}
	}
}

function readOptions(item: YAMLMap): TOption[] {
	const options = item.get('options');
	if (!isSeq(options)) {
		return [];
	}
	return options.items.flatMap((o): TOption[] => {
		if (isScalar(o)) {
			return [{ name: String(o.value) }];
		}
		if (isMap(o)) {
			const group = o.get('group');
			const color = o.get('color');
			return [
				{
					name: String(o.get('name')),
					...(typeof group === 'string' ? { group: group as TStatusGroup } : {}),
					...(typeof color === 'string' ? { color } : {})
				}
			];
		}
		return [];
	});
}

/**
 * Select options as `[A, B]`, status options and options with a color as `- { name: A, group: todo }`, the
 * way people write them
 */
function optionsNode(doc: Document, type: TPropertyType, options: TOption[]): YAMLSeq {
	const hasColors = options.some((o) => o.color != null);
	if (type === 'status' || hasColors) {
		const seq = doc.createNode(
			options.map((o) => ({
				name: o.name,
				...(type === 'status' ? { group: o.group ?? 'todo' } : {}),
				...(o.color != null ? { color: o.color } : {})
			}))
		) as YAMLSeq;
		for (const item of seq.items) {
			if (isMap(item)) {
				item.flow = true;
			}
		}
		return seq;
	}
	const seq = doc.createNode(options.map((o) => o.name)) as YAMLSeq;
	seq.flow = true;
	return seq;
}

/**
 * Sets or removes a database's `icon:`, `cover:` or `cover_position:`, put first so the file still opens with what it
 * is
 */
export function withDatabaseKey(
	text: string,
	key: 'icon' | 'cover' | 'cover_position',
	value: string | number | null
): string {
	return edit(text, (doc) => {
		if (value == null) {
			const map = isMap(doc.contents) ? doc.contents : null;
			const index = map?.items.findIndex((p) => isScalar(p.key) && p.key.value === key) ?? -1;
			const removed = map?.items[index]?.key;
			const next = map?.items[index + 1]?.key;
			// Keep the comment of a removed first key on the key that now comes first
			if (isScalar(removed) && removed.commentBefore != null && isScalar(next)) {
				next.commentBefore = removed.commentBefore;
			}
			doc.delete(key);
			return;
		}
		if (doc.has(key)) {
			doc.set(key, value);
			return;
		}
		const map = doc.contents as YAMLMap | null;
		if (map == null) {
			doc.set(key, value);
			return;
		}
		const pair = doc.createPair(key, value) as (typeof map.items)[number];
		// A comment at the top of the file belongs above the new first key, not under it
		const first = map.items[0]?.key;
		if (isScalar(first) && first.commentBefore != null && isScalar(pair.key)) {
			pair.key.commentBefore = first.commentBefore;
			first.commentBefore = undefined;
		}
		map.items.unshift(pair);
	});
}

function propertyNode(doc: Document, name: string): YAMLMap {
	const properties = doc.get('properties');
	const item = isSeq(properties)
		? properties.items.find((p) => isMap(p) && p.get('name') === name)
		: undefined;
	if (!isMap(item)) {
		throw new Error(`database.yaml has no property ${name}`);
	}
	return item;
}

function edit(text: string, change: (doc: Document) => void): string {
	return editYaml(text, change);
}
