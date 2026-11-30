import { isMap, isScalar, isSeq, parse, type Document, type YAMLMap } from 'yaml';
import type { TProperty, TPropertyType } from './database';
import { readDate } from './format';
import type { TOption } from './schema-edit';
import { editYaml } from './yaml-edit';

/*
 * Properties of pages outside a database. Their values are the page's frontmatter. Their types are the workspace's,
 * one per name in `properties:` of kioku.yaml, as Obsidian keeps one type per name for a vault, so every page's "Due"
 * is a date and a select's options are the same on every page. A name without a type there is typed by its value.
 * See docs/decisions/plain-page-properties.md.
 */

/** How a property of a page outside a database shows and edits */
export type TPlainProperty =
	| { kind: 'field'; property: TProperty }
	| { kind: 'links'; items: string[] }
	| { kind: 'list'; items: string[] }
	| { kind: 'other'; text: string };

/** A property type of the workspace, `properties:` in kioku.yaml */
export interface TPlainType {
	type: TPropertyType;
	/** A select's or multi-select's options, in order */
	options: TOption[];
}

/** The workspace's property types by name */
export type TPlainTypes = ReadonlyMap<string, TPlainType>;

/**
 * Frontmatter keys a page uses for itself, which aren't its properties: its icon, cover, `created:` from an import,
 * the `order:` of its subpages, and its Full width and Lock page settings, `width:` and `locked:`
 */
export const PAGE_KEYS = new Set(['icon', 'cover', 'created', 'order', 'width', 'locked']);

/** The types a page outside a database offers, those that need no database: Notion's order */
export const PLAIN_TYPES: TPropertyType[] = [
	'text',
	'number',
	'select',
	'multi_select',
	'date',
	'checkbox',
	'url',
	'email',
	'phone'
];

/** The names of a page's properties, in its frontmatter's order */
export function plainNames(values: Record<string, unknown>): string[] {
	return Object.keys(values).filter((name) => !PAGE_KEYS.has(name));
}

/**
 * How a property shows and edits: as its workspace type says, else by its YAML value: `true` or `false` is a
 * checkbox, a number a number, `YYYY-MM-DD` a date, a web address a link, `[[Page]]` or a list of them page links,
 * another list its items, and anything else text. Values that are none of these, such as a map, only show.
 */
export function plainProperty(name: string, value: unknown, types: TPlainTypes): TPlainProperty {
	const typed = types.get(name);
	if (typed != null) {
		return { kind: 'field', property: typedProperty(name, typed) };
	}
	const field = (type: TPropertyType): TPlainProperty => ({
		kind: 'field',
		property: { name, type }
	});
	if (typeof value === 'boolean') {
		return field('checkbox');
	}
	if (typeof value === 'number') {
		return field('number');
	}
	if (readDate(value) != null) {
		return field('date');
	}
	if (typeof value === 'string') {
		if (isLink(value)) {
			return { kind: 'links', items: [value] };
		}
		return field(/^https?:\/\/\S+$/i.test(value.trim()) ? 'url' : 'text');
	}
	if (Array.isArray(value) && value.every((item) => typeof item !== 'object' || item == null)) {
		const items = value.filter((item) => item != null && item !== '').map(String);
		return items.length > 0 && items.every(isLink)
			? { kind: 'links', items }
			: { kind: 'list', items };
	}
	return value == null ? field('text') : { kind: 'other', text: JSON.stringify(value) };
}

function typedProperty(name: string, typed: TPlainType): TProperty {
	const colors = Object.fromEntries(
		typed.options.flatMap((o) => (o.color != null ? [[o.name, o.color]] : []))
	);
	return {
		name,
		type: typed.type,
		options: typed.options.map((o) => o.name),
		colors: Object.keys(colors).length > 0 ? (colors as TProperty['colors']) : null
	};
}

// MARK: - kioku.yaml

/**
 * The workspace's property types from kioku.yaml's `properties:`, each `Name: type` or, with options,
 * `Name: { type: select, options: [A, B] }`. An entry of a type a page outside a database can't have is left out.
 */
export function readPlainTypes(settings: string): TPlainTypes {
	const types = new Map<string, TPlainType>();
	let properties: unknown;
	try {
		properties = (parse(settings) as Record<string, unknown> | null)?.['properties'];
	} catch {
		return types;
	}
	if (properties == null || typeof properties !== 'object' || Array.isArray(properties)) {
		return types;
	}
	for (const [name, entry] of Object.entries(properties)) {
		const type = typeof entry === 'string' ? entry : (entry as { type?: unknown } | null)?.type;
		if (typeof type !== 'string' || !PLAIN_TYPES.includes(type as TPropertyType)) {
			continue;
		}
		const options = (entry as { options?: unknown } | null)?.options;
		types.set(name, {
			type: type as TPropertyType,
			options: Array.isArray(options) ? options.flatMap(readOption) : []
		});
	}
	return types;
}

function readOption(option: unknown): TOption[] {
	if (typeof option === 'string' || typeof option === 'number') {
		return [{ name: String(option) }];
	}
	const { name, color } = (option ?? {}) as { name?: unknown; color?: unknown };
	return typeof name === 'string'
		? [{ name, ...(typeof color === 'string' ? { color } : {}) }]
		: [];
}

/**
 * kioku.yaml with property `name` of `type`: `Name: type`, keeping its options while the new type has options too.
 * Every other line stays as written.
 */
export function withPlainType(settings: string, name: string, type: TPropertyType): string {
	return editSettings(settings, (properties) => {
		const entry = properties.get(name, true);
		const hasOptions = type === 'select' || type === 'multi_select';
		if (hasOptions && isMap(entry) && entry.has('options')) {
			entry.set('type', type);
		} else {
			properties.set(name, type);
		}
	});
}

/** kioku.yaml with option `option` added at the end of a select's or multi-select's options */
export function withPlainOption(settings: string, name: string, option: string): string {
	return editSettings(settings, (properties, doc) => {
		const entry = properties.get(name, true);
		if (isMap(entry)) {
			const options = entry.get('options', true);
			if (isSeq(options)) {
				options.add(doc.createNode(option));
			} else {
				entry.set('options', doc.createNode([option], { flow: true }));
			}
			return;
		}
		const type = isScalar(entry) ? String(entry.value) : 'select';
		const node = doc.createNode({ type, options: [option] }) as YAMLMap;
		node.flow = true;
		properties.set(name, node);
	});
}

function editSettings(
	settings: string,
	change: (properties: YAMLMap, doc: Document) => void
): string {
	// A workspace without kioku.yaml gets one with its format tag, as Kioku writes it
	const text = settings.trim() === '' ? 'kioku: workspace@1\n' : settings;
	return editYaml(
		text,
		(doc) => {
			let properties = doc.get('properties', true);
			if (!isMap(properties)) {
				properties = doc.createNode({}) as YAMLMap;
				doc.set('properties', properties);
			}
			change(properties as YAMLMap, doc);
		},
		'kioku.yaml has a syntax error, so the property type was not changed'
	);
}

// MARK: - Values

/**
 * A list's or links' value from the text it is edited as, items split at commas outside `[[…]]`: one item stays a
 * plain value as it was, more become a list, none leaves the property empty
 */
export function plainListValue(text: string, wasList: boolean): unknown {
	const items = splitItems(text);
	if (!items.length) {
		return null;
	}
	return items.length === 1 && !wasList ? items[0] : items;
}

/** The text a list's or links' items are edited as */
export function plainListText(items: string[]): string {
	return items.join(', ');
}

function isLink(text: string): boolean {
	return /^\[\[[^\]]+\]\]$/.test(text.trim());
}

function splitItems(text: string): string[] {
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
