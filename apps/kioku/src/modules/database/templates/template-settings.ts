import { isMap, isScalar, isSeq, parseDocument, type Document, type YAMLMap } from 'yaml';
import type { Repeat, Weekday } from '@/environment';
import { editYaml } from '../yaml-edit';

/*
 * Edits of the `templates:` section of a database's database.yaml: the default template New uses and the templates
 * that repeat. Like the edits of `properties:` and `views:`, they change only the lines of what they change.
 * Rust reads the section, into a database's `defaultTemplate` and `repeats`.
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

export const WEEKDAYS: readonly TWeekday[] = [
	'monday',
	'tuesday',
	'wednesday',
	'thursday',
	'friday',
	'saturday',
	'sunday'
];

export type TWeekday = Weekday;

/** A template that makes a page every day, week, month, quarter or year */
export type TRepeat = Repeat;

/** The templates the section names: its default, an old `default_template:`, and the ones that repeat */
function namedTemplates(doc: Document): { default: string | null; repeats: string[] } {
	const name = (value: unknown): string | null => {
		const text = isScalar(value) ? value.value : value;
		return typeof text === 'string' && text.trim() !== '' ? text.trim() : null;
	};
	const list = doc.getIn(['templates', 'repeat']);
	return {
		default: name(doc.getIn(['templates', 'default'])) ?? name(doc.get('default_template')),
		repeats: (isSeq(list) ? list.items : []).flatMap((item) => {
			const template = isMap(item) ? name(item.get('template')) : null;
			return template != null ? [template] : [];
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

/** Drops a deleted template's default and repeat */
export function withTemplateRemoved(text: string, name: string): string {
	const settings = namedTemplates(parseDocument(text));
	const withoutDefault = settings.default === name ? withDefaultTemplate(text, null) : text;
	return settings.repeats.includes(name) ? withRepeat(withoutDefault, name, null) : withoutDefault;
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
	return editYaml(text, (doc) => {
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
	});
}
