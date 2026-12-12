import { Schema, type MarkType, type Node, type NodeSpec, type NodeType } from 'prosemirror-model';
import { dateText, isoDay } from '@/lib';
import { wikiLinkLabel } from '../inline/link-icon';
import type { TSpan } from '../markdown/ast';
import type { TBlockAttrs } from '../spec/types';
import { safeHref } from './href';

/*
 * The kernel's document: one `block` node for every block, whatever its kind. A block holds its first line (rich
 * text), its code, or an atom, then optionally a `group` of nested blocks. Which kinds may hold a group comes from the
 * block specs and is kept by the block operations, never by the schema, so every block moves, nests and selects the
 * same way.
 *
 *   doc   := block+
 *   block := (line | code_text | atom | table) group?
 *   group := block+
 *   line  := inline*
 *   table := table_row+, the header first
 *   table_row  := table_cell+
 *   table_cell := inline*
 *
 * Bookkeeping attributes tie each block and line to the bytes it was read from, see `read.ts` and `write.ts`. They
 * never show, and the block view ignores them, so updating them after a save redraws nothing.
 */

export interface TBlockNodeAttrs {
	/** The spec's id, or `source` for a block the editor keeps as written */
	kind: string;
	/** The spec's attributes, native fields and `{key=value}` ones alike */
	data: TBlockAttrs;
	/** Native details the spec has no attribute for, kept for writing: a setext heading, a callout's metadata */
	form: Record<string, unknown>;
	/** `{…}` entries no spec attribute reads: unknown keys, ids and classes */
	extra: unknown[];
	/** The block's span in the text the editor last read or wrote, `null` for a new block */
	span: TSpan | null;
	/**
	 * The revision of the page's text `span` refers to. Undo can bring back a node from before a save, whose span
	 * points into older text; such a span counts as unknown. See `PageSource`.
	 */
	rev: number;
	/**
	 * The kind it was last read or written as. A block turned into another Markdown form is written without its
	 * origin, since the crate keeps an origin's bytes that the new form can't hold.
	 */
	read: string | null;
	/** Its `{attrs}` as read: their span and entries, and the attributes they gave */
	attrsOrigin: { span: TSpan; entries: unknown[]; sig: string } | null;
	/** Whether the line is a callout's title (`> [!note] Title`) or its first block */
	lineFrom: 'title' | 'child' | null;
	/** A source block's own tree, for writing it when it lost its origin */
	md: unknown;
	/**
	 * The anchor's id it was read with, ` ^id` ending its lead line, by which links and embeds name it; `null` without
	 * one. Its origin keeps it in the file, and the window never writes one: Rust gives a block its anchor.
	 */
	anchor: string | null;
}

/** Nodes that keep a span of their own and are copied by it while unchanged: blocks, lines, table rows and cells */
export const SPANNED = new Set(['block', 'line', 'table_row', 'table_cell']);

/** Nodes whose content is a line of text with origin marks: lines and table cells */
export function isTextLine(node: Node): boolean {
	return node.type.name === 'line' || node.type.name === 'table_cell';
}

/**
 * Every node above the text, by the position before it, from one walk: `doc.nodeAt` scans a node's children from the
 * first, so looking up each block of a long page with it is quadratic
 */
export function nodesByPos(doc: Node): Map<number, Node> {
	const nodes = new Map<number, Node>();
	doc.descendants((node, pos) => {
		if (node.isInline) {
			return false;
		}
		nodes.set(pos, node);
		return !node.isTextblock;
	});
	return nodes;
}

export interface TLineNodeAttrs {
	/** The span of the line's paragraph or title */
	span: TSpan | null;
	rev: number;
	/** Which line its origin marks belong to, see `read.ts` */
	key: number;
}

/** A block's or line's span, when it refers to revision `rev` of the text */
export function spanAt(node: Node, rev: number): TSpan | null {
	return node.attrs['rev'] === rev ? (node.attrs['span'] as TSpan | null) : null;
}

export const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		block: {
			content: '(line | code_text | atom | table) group?',
			defining: true,
			attrs: {
				kind: { default: 'text' },
				data: { default: {} },
				form: { default: {} },
				extra: { default: [] },
				span: { default: null },
				rev: { default: -1 },
				read: { default: null },
				attrsOrigin: { default: null },
				lineFrom: { default: null },
				md: { default: null },
				anchor: { default: null }
			},
			toDOM: (node) => [
				'div',
				{ 'class': 'kk-block', 'data-kind': node.attrs['kind'] as string },
				0
			]
		},
		line: {
			content: 'inline*',
			attrs: { span: { default: null }, rev: { default: -1 }, key: { default: 0 } },
			// Each line reads in the direction of its first strong letter, so a Hebrew or Arabic line is right to left
			toDOM: () => ['div', { class: 'kk-line', dir: 'auto' }, 0]
		},
		code_text: {
			content: 'text*',
			marks: '',
			code: true,
			attrs: { span: { default: null } },
			toDOM: () => ['pre', { class: 'kk-code-text kioku-source-code' }, ['code', 0]]
		},
		atom: {
			atom: true,
			selectable: false,
			attrs: { text: { default: '' } },
			toDOM: (node) => [
				'div',
				{
					'class': 'kk-atom',
					'contenteditable': 'false',
					'data-text': node.attrs['text'] as string
				},
				node.attrs['text'] as string
			]
		},
		group: { content: 'block+', toDOM: () => ['div', { class: 'kk-group' }, 0] },
		// A GFM table edited cell by cell; `align` per column, as `none`, `left`, `center` or `right`
		table: {
			content: 'table_row+',
			isolating: true,
			attrs: { align: { default: [] } },
			toDOM: () => ['div', { class: 'kioku-table' }, ['table', ['tbody', 0]]]
		},
		// Rows and cells keep their spans like lines, so a save copies every row the person didn't change
		table_row: {
			content: 'table_cell+',
			attrs: { span: { default: null }, rev: { default: -1 } },
			toDOM: () => ['tr', 0]
		},
		table_cell: {
			content: 'inline*',
			isolating: true,
			attrs: { span: { default: null }, rev: { default: -1 }, key: { default: 0 } },
			toDOM: () => ['td', { dir: 'auto' }, 0]
		},
		text: { group: 'inline' },
		hard_break: {
			inline: true,
			group: 'inline',
			selectable: false,
			toDOM: () => ['br']
		},
		// A line ending inside a paragraph as written; shows as one, and stays one in the file
		soft_break: {
			inline: true,
			group: 'inline',
			selectable: false,
			toDOM: () => ['br', { 'data-soft': '' }]
		},
		// `[[target#heading|label]]`; `md` is the node as read, which it is written as while its fields are the same
		wiki_link: {
			inline: true,
			group: 'inline',
			atom: true,
			attrs: {
				target: { default: '' },
				heading: { default: null },
				label: { default: null },
				embed: { default: false },
				md: { default: null }
			},
			toDOM: (node) => [
				'a',
				{ 'class': 'kioku-wikilink', 'data-type': 'wikilink', 'data-target': linkOf(node).target },
				wikiLinkLabel(linkOf(node))
			]
		},
		// `@2026-12-02`, a date mention: its day, or a range's first and last, as the engine read them; without `start`, a
		// template's mention of the day a page is made from it. The engine writes it from them.
		date: {
			inline: true,
			group: 'inline',
			atom: true,
			attrs: { start: { default: null }, end: { default: null }, md: { default: null } },
			toDOM: (node) => [
				'span',
				{ 'class': 'kioku-date-mention', 'data-type': 'date-mention' },
				`@${mentionWords(node.attrs as { start: string | null; end: string | null }, isoDay(new Date()))}`
			]
		},
		// `$…$`, an equation in text
		math_inline: {
			inline: true,
			group: 'inline',
			atom: true,
			attrs: { text: { default: '' }, md: { default: null } },
			toDOM: (node) => ['span', { class: 'kioku-math-inline' }, node.attrs['text'] as string]
		},
		// An inline node the kernel doesn't edit, such as raw html or an embed, kept as written
		inline_atom: {
			inline: true,
			group: 'inline',
			atom: true,
			attrs: { md: { default: null }, label: { default: '' } },
			toDOM: (node) => [
				'span',
				{ class: 'kk-inline-atom', contenteditable: 'false' },
				node.attrs['label'] as string
			]
		}
	},
	marks: {
		// First, so it wraps the other marks of its piece. See `read.ts`.
		origin: {
			inclusive: false,
			attrs: { key: {}, at: {}, len: {}, sig: {}, md: {} },
			toDOM: () => ['span', 0]
		},
		// Notion's text color or background, `[text]{color=red}`; `extra` are the span's other entries, kept
		color: {
			attrs: { color: { default: null }, background: { default: null }, extra: { default: [] } },
			toDOM: (mark) => {
				const attrs: Record<string, string> = { 'data-kioku-color': '' };
				if (mark.attrs['color'] != null) {
					attrs['data-color'] = mark.attrs['color'] as string;
				}
				if (mark.attrs['background'] != null) {
					attrs['data-background'] = mark.attrs['background'] as string;
				}
				return ['span', attrs, 0];
			}
		},
		link: {
			inclusive: false,
			attrs: { url: {}, title: { default: '' }, autolink: { default: false } },
			// Drawn without its address unless it is one a link may open, see `safeHref`
			toDOM: (mark) => {
				const href = safeHref(mark.attrs['url'] as string);
				return ['a', { ...(href != null ? { href } : {}), class: 'kk-link' }, 0];
			}
		},
		strong: { toDOM: () => ['strong', 0] },
		em: { toDOM: () => ['em', 0] },
		strike: { toDOM: () => ['s', 0] },
		// `<u>text</u>`, Markdown's only underline
		underline: { toDOM: () => ['u', 0] },
		highlight: { toDOM: () => ['mark', { class: 'kioku-highlight' }, 0] },
		code: { excludes: '_', code: true, toDOM: () => ['code', 0] }
	}
});

/**
 * One line, such as a page's title or a text property's value: text, date mentions and page links, without marks, as
 * the workspace format's "Titles" says. The nodes are the kernel's own, so they draw and edit alike.
 */
export const lineSchema = new Schema({
	nodes: {
		// Its line breaks, where it holds any, are the text's own
		doc: { content: 'inline*', whitespace: 'pre' },
		text: nodeSpec('text'),
		date: nodeSpec('date'),
		wiki_link: nodeSpec('wiki_link')
	},
	marks: {}
});

function nodeSpec(name: string): NodeSpec {
	const spec = schema.spec.nodes.get(name);
	if (spec == null) {
		throw new Error(`The kernel's schema has no node "${name}"`);
	}
	return spec;
}

/** A page link's parts as the engine read them: the page it names, the heading after `#` and the label after `|` */
export interface TPageLink {
	target: string;
	heading: string | null;
	label: string | null;
}

export function linkOf(node: Node): TPageLink {
	return node.attrs as TPageLink;
}

/** A page link's parts for a link to `target` alone, such as a page picked or made, `null` for an empty target */
export function linkTo(target: string): TPageLink | null {
	return target.trim() === '' ? null : { target: target.trim(), heading: null, label: null };
}

/**
 * What a date mention says, relative to `today` as Notion's: "Today", "Tomorrow" or "Yesterday" on those days, with a
 * time after it, else the date, "Mar 14, 2027", and a range's two ends; a template's mention of the day it is used
 * says "Today"
 */
export function mentionWords(
	days: { start: string | null; end: string | null },
	today: string
): string {
	return days.start == null
		? 'Today'
		: dateText({ start: days.start, end: days.end }, 'relative', today);
}

/** A date mention's days as text, `2026-11-23 → 2026-11-29`, or `Today` for a template's mention of the day */
export function mentionText(node: Node): string {
	const start = node.attrs['start'] as string | null;
	const end = node.attrs['end'] as string | null;
	if (start == null) {
		return 'Today';
	}
	return end != null && end !== start ? `${start} → ${end}` : start;
}

export function nodeType(name: string): NodeType {
	const type = schema.nodes[name];
	if (type == null) {
		throw new Error(`The kernel's schema has no node "${name}"`);
	}
	return type;
}

export function markType(name: string): MarkType {
	const type = schema.marks[name];
	if (type == null) {
		throw new Error(`The kernel's schema has no mark "${name}"`);
	}
	return type;
}

export function blockAttrs(node: Node): TBlockNodeAttrs {
	return node.attrs as TBlockNodeAttrs;
}

export function lineAttrs(node: Node): TLineNodeAttrs {
	return node.attrs as TLineNodeAttrs;
}

let lastKey = 0;

/** A new line key, which no origin mark carries yet */
export function newLineKey(): number {
	lastKey += 1;
	return lastKey;
}
