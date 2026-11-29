import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView, NodeView } from '@milkdown/kit/prose/view';
import { $nodeSchema, $view } from '@milkdown/kit/utils';
import { CalendarDays } from 'lucide-react';
import type { Node, Root } from 'mdast';
import type { BlockPortals } from '../../kit/BlockPortals';
import { inlineGroups } from '../../kit/inline-sets';
import { visitParents } from '../../kit/mdast';
import type { TBlockSpec } from '../../types';
import { DateMention } from './DateMention';
import { readDateMention, TEMPLATE_TODAY } from './mention-value';

/*
 * Date mention: `@2026-12-02` in text, Notion's @Today. A time follows as `@2026-12-02T09:00`, and a range is
 * ISO 8601's interval, `@2026-11-23/2026-11-29`. It shows as a muted chip that reads "Today", "Tomorrow" or
 * "2 Dec 2026", and clicking it opens the date picker. In a template, `@{{date:iso}}` is the day a page is made
 * from it, which the template's variables fill in.
 *
 * The `@` must start a word, so `me@2026-12-02.com` and `@2026` stay text, as does a date that doesn't exist.
 * Typing `@` opens the mention menu, see `page/editor/link-search.ts`.
 */

export const dateMention: TBlockSpec = {
	kind: 'inline',
	id: 'date-mention',
	label: 'Date',
	icon: CalendarDays,
	matches: (node) => node.type.name === 'date_mention',
	remark: [remarkDateMentions],
	editor: ({ portals }) => [dateMentionSchema, dateMentionView(portals)],
	menu: { group: 'Kioku', hint: '@', keywords: ['today', 'mention', 'reminder', 'day'] },
	run: (view) => {
		view.dispatch(view.state.tr.insertText('@'));
	}
};

export interface TDateMentionNode extends Node {
	type: 'dateMention';
	/** What follows the `@`, such as `2026-12-02` or `2026-11-23/2026-11-29` */
	value: string;
}

// MARK: - Markdown

const DATE = String.raw`\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?`;
// Not after a letter, digit or `@`, as in an email; not followed by more of a word, path or time
const MENTION = new RegExp(
	String.raw`(?<![\w@./-])@(${DATE}(?:/${DATE})?|\{\{date:iso\}\})(?![\w/:-]|\.\w)`,
	'g'
);

/** Splits text on `@YYYY-MM-DD` into date mention nodes */
export function remarkDateMentions() {
	return (tree: Root): void => {
		visitParents(tree, (parent) => {
			if (!parent.children.some((c) => c.type === 'text')) {
				return;
			}
			parent.children = parent.children.flatMap((child) =>
				child.type === 'text'
					? splitMentions((child as unknown as { value: string }).value)
					: [child]
			);
		});
	};
}

function splitMentions(value: string): Node[] {
	const nodes: Node[] = [];
	let last = 0;
	for (const match of value.matchAll(MENTION)) {
		const mention = match[1] ?? '';
		if (mention !== TEMPLATE_TODAY && readDateMention(mention) == null) {
			continue;
		}
		if (match.index > last) {
			nodes.push({ type: 'text', value: value.slice(last, match.index) } as Node);
		}
		nodes.push({ type: 'dateMention', value: mention } as TDateMentionNode);
		last = match.index + match[0].length;
	}
	if (!nodes.length) {
		return [{ type: 'text', value } as Node];
	}
	if (last < value.length) {
		nodes.push({ type: 'text', value: value.slice(last) } as Node);
	}
	return nodes;
}

// MARK: - Editor

export const dateMentionSchema = $nodeSchema('date_mention', () => ({
	// Allowed in the text blocks whose inline set lists it
	group: inlineGroups('date-mention'),
	inline: true,
	atom: true,
	selectable: true,
	attrs: { value: { default: '', validate: 'string' } },
	parseDOM: [
		{
			tag: 'span[data-type="date-mention"]',
			getAttrs: (dom: HTMLElement) => ({ value: dom.dataset['value'] ?? '' })
		}
	],
	toDOM: (node: ProseNode) => {
		const value = String(node.attrs['value']);
		return ['span', { 'data-type': 'date-mention', 'data-value': value }, `@${value}`];
	},
	parseMarkdown: {
		match: ({ type }) => type === 'dateMention',
		runner: (state, node, type) => {
			state.addNode(type, { value: (node as unknown as TDateMentionNode).value });
		}
	},
	toMarkdown: {
		match: (node) => node.type.name === 'date_mention',
		runner: (state, node) => {
			// Raw, so a template's braces aren't escaped
			state.addNode('html', undefined, `@${String(node.attrs['value'])}`);
		}
	}
}));

function dateMentionView(portals: BlockPortals) {
	return $view(dateMentionSchema.node, () => (initial, view: EditorView, getPos) => {
		let current = initial;
		const dom = document.createElement('span');
		dom.className = 'kioku-date-mention';
		dom.contentEditable = 'false';
		dom.dataset['type'] = 'date-mention';
		const portal = portals.mount(dom, DateMention, {
			value: String(current.attrs['value']),
			onChange: (value) => {
				const pos = getPos();
				if (pos == null) {
					return;
				}
				const tr =
					value == null
						? view.state.tr.delete(pos, pos + current.nodeSize)
						: view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, value });
				// The caret after the mention, so typing goes on there once the picker closes
				const after = value == null ? pos : pos + current.nodeSize;
				view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after)));
			},
			onClose: () => {
				const pos = getPos();
				if (pos != null) {
					const { tr } = view.state;
					view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + current.nodeSize)));
				}
				view.focus();
			}
		});
		return {
			dom,
			update: (next) => {
				if (next.type !== current.type) {
					return false;
				}
				current = next;
				portal.update({ value: String(next.attrs['value']) });
				return true;
			},
			stopEvent: (event) => event.type === 'mousedown',
			ignoreMutation: () => true,
			destroy: () => portal.unmount()
		} satisfies NodeView;
	});
}
