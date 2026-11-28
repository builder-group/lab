import { isMap, isSeq, parseDocument, type Document, type YAMLMap } from 'yaml';
import type { TPeriod } from './templates';

/*
 * The `templates:` section of a database's database.yaml: the default template New uses and the templates that
 * repeat. Edits keep every other key and comment as written, like the edits of `properties:` and `views:`.
 *
 *   templates:
 *     default: Daily
 *     repeat:
 *       - template: Daily
 *         every: day
 *       - template: Weekly review
 *         every: week
 *         on: [monday]
 */

export const WEEKDAYS = [
	'monday',
	'tuesday',
	'wednesday',
	'thursday',
	'friday',
	'saturday',
	'sunday'
] as const;

export type TWeekday = (typeof WEEKDAYS)[number];

export interface TRepeat {
	/** The template's name in `Templates/<database name>/` */
	template: string;
	every: TPeriod;
	/** `on:` of a weekly repeat: the days a page is due, Monday when left out */
	weekdays?: TWeekday[];
	/** `on:` of a monthly repeat: the day of the month, 1 when left out, the last day in a shorter month */
	day?: number;
	/** `at:` the time of day from which the page is due, `HH:MM`; from the day's start when left out */
	at?: string;
	/** `title:` the new page's name with template variables, `{{date:iso}}` for a day when left out */
	title?: string;
}

export interface TTemplateSettings {
	/** The template New starts from, `null` for an empty page */
	default: string | null;
	repeats: TRepeat[];
}

const PERIODS = new Set<string>(['day', 'week', 'month', 'quarter', 'year']);

/** Reads `templates:`, and `default_template:`, which databases written before it still have */
export function readTemplateSettings(text: string): TTemplateSettings {
	const doc = parseDocument(text);
	const loaded: unknown = doc.errors.length ? null : doc.toJS();
	const root = isRecord(loaded) ? loaded : {};
	const section = isRecord(root['templates']) ? root['templates'] : {};
	const name = (value: unknown): string | null =>
		typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
	const list = Array.isArray(section['repeat']) ? (section['repeat'] as unknown[]) : [];
	return {
		default: name(section['default']) ?? name(root['default_template']),
		repeats: list.flatMap((item): TRepeat[] => {
			const repeat = isRecord(item) ? parseRepeat(item) : null;
			return repeat != null ? [repeat] : [];
		})
	};
}

/** Sets the template New starts from, `null` for an empty page, moving an old `default_template:` here */
export function withDefaultTemplate(text: string, name: string | null): string {
	return edit(text, (doc) => {
		doc.delete('default_template');
		if (name == null) {
			doc.deleteIn(['templates', 'default']);
		} else {
			section(doc).set('default', name);
		}
	});
}

/** Sets how a template repeats, replacing its repeat if it has one; `null` stops it repeating */
export function withRepeat(text: string, template: string, repeat: TRepeat | null): string {
	return edit(text, (doc) => {
		const list = doc.getIn(['templates', 'repeat']);
		const items = isSeq(list) ? list.items : [];
		const index = items.findIndex((item) => isMap(item) && item.get('template') === template);
		if (repeat == null) {
			if (isSeq(list) && index >= 0) {
				list.items.splice(index, 1);
			}
			return;
		}
		const node = repeatNode(doc, repeat);
		if (isSeq(list)) {
			if (index >= 0) {
				list.items[index] = node;
			} else {
				list.add(node);
			}
		} else {
			section(doc).set('repeat', doc.createNode([node]));
		}
	});
}

/** Follows a template's rename in its default and repeat */
export function withTemplateRenamed(text: string, from: string, to: string): string {
	const settings = readTemplateSettings(text);
	const isNamed = settings.default === from || settings.repeats.some((r) => r.template === from);
	if (!isNamed) {
		return text;
	}
	return edit(text, (doc) => {
		if (settings.default === from) {
			doc.delete('default_template');
			section(doc).set('default', to);
		}
		const list = doc.getIn(['templates', 'repeat']);
		for (const item of isSeq(list) ? list.items : []) {
			if (isMap(item) && item.get('template') === from) {
				item.set('template', to);
			}
		}
	});
}

/** Drops a deleted template's default and repeat */
export function withTemplateRemoved(text: string, name: string): string {
	const settings = readTemplateSettings(text);
	const withoutDefault = settings.default === name ? withDefaultTemplate(text, null) : text;
	return settings.repeats.some((r) => r.template === name)
		? withRepeat(withoutDefault, name, null)
		: withoutDefault;
}

function parseRepeat(item: Record<string, unknown>): TRepeat | null {
	const template = item['template'];
	const every = item['every'];
	if (typeof template !== 'string' || typeof every !== 'string' || !PERIODS.has(every)) {
		return null;
	}
	const repeat: TRepeat = { template, every: every as TPeriod };
	const on = item['on'];
	if (every === 'week') {
		const days = (Array.isArray(on) ? on : [on])
			.map((d) => (typeof d === 'string' ? d.trim().toLowerCase() : ''))
			.filter((d): d is TWeekday => (WEEKDAYS as readonly string[]).includes(d));
		if (days.length > 0) {
			repeat.weekdays = WEEKDAYS.filter((d) => days.includes(d));
		}
	}
	if (every === 'month' && typeof on === 'number' && Number.isInteger(on) && on >= 1 && on <= 31) {
		repeat.day = on;
	}
	const at = item['at'];
	if (typeof at === 'string' && /^\d{1,2}:\d{2}$/.test(at.trim())) {
		repeat.at = at.trim().padStart(5, '0');
	}
	const title = item['title'];
	if (typeof title === 'string' && title.trim() !== '') {
		repeat.title = title;
	}
	return repeat;
}

function repeatNode(doc: Document, repeat: TRepeat): YAMLMap {
	const node = doc.createNode({ template: repeat.template, every: repeat.every }) as YAMLMap;
	if (repeat.every === 'week') {
		const days = doc.createNode(repeat.weekdays ?? ['monday']);
		days.flow = true;
		node.set('on', days);
	}
	if (repeat.every === 'month' && repeat.day != null && repeat.day !== 1) {
		node.set('on', repeat.day);
	}
	if (repeat.at != null) {
		node.set('at', repeat.at);
	}
	if (repeat.title != null) {
		node.set('title', repeat.title);
	}
	return node;
}

function section(doc: Document): YAMLMap {
	const current = doc.get('templates', true);
	if (isMap(current)) {
		return current;
	}
	const created = doc.createNode({}) as YAMLMap;
	doc.set('templates', created);
	return created;
}

function edit(text: string, change: (doc: Document) => void): string {
	const doc = parseDocument(text);
	if (doc.errors.length || (doc.contents != null && !isMap(doc.contents))) {
		// Never rewrite a file that doesn't parse: the person or an agent is mid-edit
		throw new Error('database.yaml has a syntax error, so it was not changed');
	}
	change(doc);
	// An empty list or section goes, rather than staying as `[]` or `{}`
	const list = doc.getIn(['templates', 'repeat'], true);
	if (isSeq(list) && !list.items.length) {
		doc.deleteIn(['templates', 'repeat']);
	}
	const current = doc.get('templates', true);
	if (isMap(current) && !current.items.length) {
		doc.delete('templates');
	}
	return doc.toString({ lineWidth: 0, flowCollectionPadding: false });
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value != null && typeof value === 'object' && !Array.isArray(value);
}
