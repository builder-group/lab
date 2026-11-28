import { InputRule } from '@milkdown/kit/prose/inputrules';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { $inputRule, $nodeSchema, $prose } from '@milkdown/kit/utils';
import { FileSymlink } from 'lucide-react';
import type { Node, Root } from 'mdast';
import { inlineGroups } from '../../kit/inline-sets';
import { visitParents } from '../../kit/mdast';
import type { TBlockSpec } from '../../types';

/*
 * Page link: `[[Page]]` in text, an inline atom that keeps the link as written, so `[[Page#Heading|label]]`
 * survives editing. Clicking one opens the page; typing `[[` or picking Link to page in the / menu opens the
 * page search, see `editor/link-search.ts`.
 */

export const wikiLink: TBlockSpec = {
	kind: 'inline',
	id: 'page-link',
	label: 'Link to page',
	icon: FileSymlink,
	matches: (node) => node.type.name === 'wiki_link',
	remark: [remarkWikiLinks],
	editor: ({ host }) => [wikiLinkSchema, wikiLinkInputRule, wikiLinkClick(host.openLink)],
	menu: { group: 'Kioku', hint: '[[', keywords: ['wikilink', 'mention', 'page'] },
	run: (view) => {
		view.dispatch(view.state.tr.insertText('[['));
	}
};

export interface TWikiLinkNode extends Node {
	type: 'wikiLink';
	/** The link as written between the brackets, such as `Page`, `Folder/Page#Heading` or `Page|label` */
	value: string;
}

/** The text a link shows: its label, otherwise the page name without folder or heading */
export function wikiLinkLabel(value: string): string {
	const [target = '', label] = value.split('|');
	if (label != null && label.trim() !== '') {
		return label.trim();
	}
	return (target.split('#')[0] ?? '').split('/').pop()?.trim() ?? target;
}

/** The page a link points at, without heading and label */
export function wikiLinkTarget(value: string): string {
	return (value.split('|')[0] ?? '').split('#')[0]?.trim() ?? '';
}

// MARK: - Markdown

const WIKILINK = /\[\[([^[\]\n]+?)\]\]/g;

/** Splits text on `[[…]]` into wikilink nodes */
export function remarkWikiLinks() {
	return (tree: Root): void => {
		visitParents(tree, (parent) => {
			if (!parent.children.some((c) => c.type === 'text')) {
				return;
			}
			parent.children = parent.children.flatMap((child) =>
				child.type === 'text'
					? splitWikiLinks((child as unknown as { value: string }).value)
					: [child]
			);
		});
	};
}

function splitWikiLinks(value: string): Node[] {
	const nodes: Node[] = [];
	let last = 0;
	for (const match of value.matchAll(WIKILINK)) {
		const start = match.index;
		if (start > last) {
			nodes.push({ type: 'text', value: value.slice(last, start) } as Node);
		}
		const link: TWikiLinkNode = { type: 'wikiLink', value: match[1] ?? '' };
		nodes.push(link);
		last = start + match[0].length;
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

export const wikiLinkSchema = $nodeSchema('wiki_link', () => ({
	// Allowed in the text blocks whose inline set lists it
	group: inlineGroups('page-link'),
	inline: true,
	atom: true,
	selectable: true,
	attrs: { value: { default: '', validate: 'string' } },
	parseDOM: [
		{
			tag: 'a[data-type="wikilink"]',
			getAttrs: (dom: HTMLElement) => ({ value: dom.dataset['value'] ?? '' })
		}
	],
	toDOM: (node: ProseNode) => {
		const value = String(node.attrs['value']);
		return [
			'a',
			{ 'data-type': 'wikilink', 'data-value': value, 'href': '#', 'class': 'kioku-wikilink' },
			wikiLinkLabel(value)
		];
	},
	parseMarkdown: {
		match: ({ type }) => type === 'wikiLink',
		runner: (state, node, type) => {
			state.addNode(type, { value: (node as unknown as TWikiLinkNode).value });
		}
	},
	toMarkdown: {
		match: (node) => node.type.name === 'wiki_link',
		runner: (state, node) => {
			// Raw, so the brackets aren't escaped
			state.addNode('html', undefined, `[[${String(node.attrs['value'])}]]`);
		}
	}
}));

/** Typing `[[Page]]` by hand makes it a link */
const wikiLinkInputRule = $inputRule(
	(ctx) =>
		new InputRule(/\[\[([^[\]\n]+)\]\]$/, (state, match, start, end) => {
			const value = match[1] ?? '';
			return state.tr.replaceWith(start, end, wikiLinkSchema.type(ctx).create({ value }));
		})
);

/** Opens the page a clicked link points at */
function wikiLinkClick(onOpen: (value: string) => void) {
	return $prose(
		() =>
			new Plugin({
				key: new PluginKey('kioku-wikilink-click'),
				props: {
					handleDOMEvents: {
						click: (_view, event) => {
							const link = (event.target as HTMLElement | null)?.closest<HTMLElement>(
								'a[data-type="wikilink"]'
							);
							if (link == null) {
								return false;
							}
							event.preventDefault();
							onOpen(link.dataset['value'] ?? '');
							return true;
						}
					}
				}
			})
	);
}
