import { InputRule } from '@milkdown/kit/prose/inputrules';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type NodeView } from '@milkdown/kit/prose/view';
import { $inputRule, $nodeSchema, $prose, $view } from '@milkdown/kit/utils';
import { FileSymlink } from 'lucide-react';
import type { Node, Root } from 'mdast';
import { inlineGroups } from '../../kit/inline-sets';
import { visitParents } from '../../kit/mdast';
import type { TBlockHost, TBlockSpec, TLinkIcon } from '../../types';

/*
 * Page link: `[[Page]]` in text, an inline atom that keeps the link as written, so `[[Page#Heading|label]]`
 * survives editing. It reads like Notion's page mention: the page's emoji, or a page glyph, then its title in the
 * text colour, underlined. A line holding only a link reads as Notion's link to page, a row that highlights as a
 * whole and opens the page from anywhere on it. Clicking one opens the page; typing `[[` or picking Link to page in
 * the / menu opens the page search, see `editor/link-search.ts`.
 */

export const wikiLink: TBlockSpec = {
	kind: 'inline',
	id: 'page-link',
	label: 'Link to page',
	icon: FileSymlink,
	matches: (node) => node.type.name === 'wiki_link',
	remark: [remarkWikiLinks],
	editor: ({ host }) => [
		wikiLinkSchema,
		wikiLinkView(host),
		wikiLinkInputRule,
		wikiLinkClick(host.openLink)
	],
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

/** The link with its page's emoji or image icon, which follows the page's icon as it changes */
function wikiLinkView(host: TBlockHost) {
	return $view(wikiLinkSchema.node, () => (initial) => {
		const value = String(initial.attrs['value']);
		const dom = document.createElement('a');
		dom.className = 'kioku-wikilink';
		dom.href = '#';
		dom.contentEditable = 'false';
		// Kept on the link itself, which the page's ⌘-click and middle click read to open it in a tab
		dom.dataset['type'] = 'wikilink';
		dom.dataset['value'] = value;
		const icon = document.createElement('span');
		icon.className = 'kioku-wikilink-icon icon-glyph';
		icon.setAttribute('aria-hidden', 'true');
		const label = document.createElement('span');
		label.className = 'kioku-wikilink-label';
		label.textContent = wikiLinkLabel(value);
		dom.append(icon, label);
		const unwatch = host.watchLinkIcon(value, (next) => paintLinkIcon(icon, next));
		return {
			dom,
			// The value is the node's identity here, so another value gets a new view
			update: (next) => next.type === initial.type && next.attrs['value'] === value,
			ignoreMutation: () => true,
			destroy: unwatch
		} satisfies NodeView;
	});
}

/**
 * Shows a page's icon in a link's icon element: its emoji or image, or the page glyph when it has none. A link that
 * more than one page fits gets a muted chip after its label, `2 pages`, and `data-ambiguous` on the link, which the
 * page reads to ask which one is meant.
 */
export function paintLinkIcon(icon: HTMLElement, next: TLinkIcon | null): void {
	const link = icon.parentElement;
	const ambiguous = next != null && 'ambiguous' in next ? next.ambiguous : null;
	link?.querySelector(':scope > .kioku-wikilink-chip')?.remove();
	if (link != null && ambiguous != null) {
		link.dataset['ambiguous'] = String(ambiguous);
		const chip = document.createElement('span');
		chip.className = 'kioku-wikilink-chip';
		chip.textContent = `${ambiguous} pages`;
		chip.title = 'More than one page has this title. Click to pick one.';
		link.append(chip);
	} else if (link != null) {
		delete link.dataset['ambiguous'];
	}
	if (next == null || 'ambiguous' in next) {
		icon.innerHTML = PAGE_GLYPH;
		icon.dataset['glyph'] = '';
	} else if ('image' in next) {
		const image = document.createElement('img');
		image.src = next.image;
		image.alt = '';
		image.draggable = false;
		icon.replaceChildren(image);
		delete icon.dataset['glyph'];
	} else {
		const emoji = document.createElement('span');
		emoji.textContent = next.emoji;
		icon.replaceChildren(emoji);
		delete icon.dataset['glyph'];
	}
}

// Lucide's file-text, the page glyph Notion shows for a page without an emoji
const PAGE_GLYPH =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>';

/** Typing `[[Page]]` by hand makes it a link */
const wikiLinkInputRule = $inputRule(
	(ctx) =>
		new InputRule(/\[\[([^[\]\n]+)\]\]$/, (state, match, start, end) => {
			const value = match[1] ?? '';
			return state.tr.replaceWith(start, end, wikiLinkSchema.type(ctx).create({ value }));
		})
);

/**
 * Opens the page a clicked link points at, or the link of a clicked link row. Pressing one never selects it or
 * places the caret, so nothing flashes before the page opens.
 */
function wikiLinkClick(onOpen: (value: string) => void) {
	return $prose(
		() =>
			new Plugin({
				key: new PluginKey('kioku-wikilink-click'),
				state: {
					init: (_config, state) => linkRows(state.doc),
					apply: (tr, rows) => (tr.docChanged ? linkRows(tr.doc) : rows)
				},
				props: {
					decorations(state) {
						return this.getState(state);
					},
					handleDOMEvents: {
						mousedown: (_view, event) => {
							const isPlain = event.button === 0 && !event.shiftKey;
							if (!isPlain || clickedLink(event.target) == null) {
								return false;
							}
							event.preventDefault();
							return true;
						},
						click: (_view, event) => {
							const link = clickedLink(event.target);
							if (link == null || event.shiftKey) {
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

/** The link under a click: the link itself, or the one on a link row */
function clickedLink(target: EventTarget | null): HTMLElement | null {
	if (!(target instanceof Element)) {
		return null;
	}
	const link = target.closest<HTMLElement>('a[data-type="wikilink"]');
	return (
		link ??
		target.closest('.kioku-link-row')?.querySelector<HTMLElement>('a[data-type="wikilink"]') ??
		null
	);
}

/**
 * Lines holding only a page link, as Notion's link to page blocks, which read as a row that highlights as a whole.
 * Not in list items and table cells, where a link stays a mention in the text.
 */
function linkRows(doc: ProseNode): DecorationSet {
	const rows: Decoration[] = [];
	doc.descendants((node, pos, parent) => {
		if (node.type.name !== 'paragraph') {
			return !node.isTextblock;
		}
		const isInText =
			parent != null && ['list_item', 'table_cell', 'table_header'].includes(parent.type.name);
		const links = node.content.content.filter((child) => child.type.name === 'wiki_link');
		const isOnlyLink =
			links.length === 1 &&
			node.content.content.every(
				(child) => child.type.name === 'wiki_link' || child.text?.trim() === ''
			);
		if (isOnlyLink && !isInText) {
			rows.push(Decoration.node(pos, pos + node.nodeSize, { class: 'kioku-link-row' }));
		}
		return false;
	});
	return DecorationSet.create(doc, rows);
}
