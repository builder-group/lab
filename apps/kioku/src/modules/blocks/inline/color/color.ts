import type { Mark } from '@milkdown/kit/prose/model';
import { $markSchema } from '@milkdown/kit/utils';
import { Palette } from 'lucide-react';
import type { Node, Root, Text } from 'mdast';
import type { Options as TStringifyOptions } from 'remark-stringify';
import type { Processor } from 'unified';
import {
	COLOR_ATTR_SPECS,
	colorAttrsText,
	colorDOMAttrs,
	parseAttributes,
	toColorAttrs,
	type TAttributes
} from '../../kit/attributes';
import { visitParents } from '../../kit/mdast';
import type { TBlockSpec } from '../../types';

/*
 * Coloured text: Pandoc's bracketed span with attributes, `[text]{color=red}` or `[text]{background=yellow}`, and
 * `==text==` for a plain highlight, as Obsidian writes it. The text inside keeps its own formatting and links.
 * Marks, not atoms, so the kind is `inline` without a node to match.
 */
export const textColor: TBlockSpec = {
	kind: 'inline',
	id: 'color',
	label: 'Color',
	icon: Palette,
	matches: () => false,
	remark: [remarkColorSpans],
	editor: () => [colorSchema, highlightSchema]
};

export interface TColorSpanNode extends Node {
	type: 'kiokuSpan';
	attributes: TAttributes;
	children: Node[];
}

export interface THighlightNode extends Node {
	type: 'kiokuHighlight';
	children: Node[];
}

// MARK: - Markdown

/** Reads `[text]{…}` spans and `==highlights==` in text, and writes them back */
export function remarkColorSpans(this: Processor) {
	const data = this.data();
	data.toMarkdownExtensions ??= [];
	data.toMarkdownExtensions.push({ handlers: HANDLERS } as never);
	return (tree: Root): void => {
		visitParents(tree, (parent) => {
			if (!parent.children.some((child) => child.type === 'text')) {
				return;
			}
			parent.children = wrapHighlights(wrapSpans(parent.children));
		});
	};
}

type TStringifyHandle = (
	node: never,
	parent: unknown,
	state: TStringifyState,
	info: TTrackFields
) => string;
type TStringifyState = Parameters<
	NonNullable<NonNullable<TStringifyOptions['handlers']>['text']>
>[2];
type TTrackFields = Parameters<NonNullable<NonNullable<TStringifyOptions['handlers']>['text']>>[3];

const HANDLERS: Record<string, TStringifyHandle> = {
	// `written` is the span's `{…}` as the editor writes it
	kiokuSpan: (node: { written?: string } & Node, _parent, state, info) =>
		wrapPhrasing(node, state, info, '[', `]${node.written ?? ''}`),
	kiokuHighlight: (node: Node, _parent, state, info) => wrapPhrasing(node, state, info, '==', '==')
};

function wrapPhrasing(
	node: Node,
	state: TStringifyState,
	info: TTrackFields,
	open: string,
	close: string
): string {
	const tracker = state.createTracker(info);
	let value = tracker.move(open);
	value += tracker.move(
		state.containerPhrasing(node as never, {
			before: value,
			after: close[0] ?? '',
			...tracker.current()
		})
	);
	return value + tracker.move(close);
}

/** Text nodes split at `[` … `]{…}` into spans, the brackets matched across formatting and links between them */
function wrapSpans(children: Node[]): Node[] {
	let nodes = children;
	for (let j = 0; j < nodes.length; j++) {
		const close = nodes[j];
		if (close?.type !== 'text') {
			continue;
		}
		const value = (close as Text).value;
		for (const match of value.matchAll(/\]\{([^{}\n]*)\}/g)) {
			const attributes = parseAttributes(match[1] ?? '');
			const open = attributes != null ? openingBracket(nodes, j, match.index) : null;
			if (attributes == null || open == null) {
				continue;
			}
			const span = (inner: Node[]): TColorSpanNode => ({
				type: 'kiokuSpan',
				attributes,
				children: inner
			});
			const result = wrap(
				nodes,
				open,
				{ index: j, at: match.index, length: match[0].length },
				span
			);
			nodes = result.nodes;
			j = result.after - 1;
			break;
		}
	}
	return nodes;
}

/** The `[` that a `]` at `at` in text node `index` closes, skipping pairs of brackets between them */
function openingBracket(
	nodes: Node[],
	index: number,
	at: number
): { index: number; at: number; length: number } | null {
	let depth = 0;
	for (let i = index; i >= 0; i--) {
		const node = nodes[i];
		if (node?.type !== 'text') {
			continue;
		}
		const value = (node as Text).value;
		for (let p = (i === index ? at : value.length) - 1; p >= 0; p--) {
			if (value[p] === ']') {
				depth++;
			} else if (value[p] === '[') {
				if (depth === 0) {
					return { index: i, at: p, length: 1 };
				}
				depth--;
			}
		}
	}
	return null;
}

/** Text nodes split at `==` … `==` into highlights, flanked like emphasis so `a == b` stays text */
function wrapHighlights(children: Node[]): Node[] {
	let nodes = children;
	for (let i = 0; i < nodes.length; i++) {
		const node = nodes[i];
		if (node?.type !== 'text') {
			continue;
		}
		for (const match of (node as Text).value.matchAll(/(?<![=])==(?=[^\s=])/g)) {
			const close = closingMarker(nodes, i, match.index + 2);
			if (close == null) {
				continue;
			}
			const highlight = (inner: Node[]): THighlightNode => ({
				type: 'kiokuHighlight',
				children: inner
			});
			const result = wrap(nodes, { index: i, at: match.index, length: 2 }, close, highlight);
			nodes = result.nodes;
			i = result.after - 1;
			break;
		}
	}
	return nodes;
}

/** The `==` closing a highlight opened before `from` in text node `index` */
function closingMarker(
	nodes: Node[],
	index: number,
	from: number
): { index: number; at: number; length: number } | null {
	for (let j = index; j < nodes.length; j++) {
		const node = nodes[j];
		if (node?.type !== 'text') {
			continue;
		}
		const value = (node as Text).value;
		const pattern = /(?<=[^\s=])==(?!=)/g;
		pattern.lastIndex = j === index ? from : 0;
		const match = pattern.exec(value);
		if (match != null) {
			return { index: j, at: match.index, length: 2 };
		}
	}
	return null;
}

/**
 * The nodes with everything between an opening and a closing marker, both in text nodes, wrapped in `make`'s node,
 * and the index of the first node after it
 */
function wrap(
	nodes: Node[],
	open: { index: number; at: number; length: number },
	close: { index: number; at: number; length: number },
	make: (inner: Node[]) => Node
): { nodes: Node[]; after: number } {
	const text = (index: number): string => (nodes[index] as Text).value;
	const textNode = (value: string): Text[] => (value !== '' ? [{ type: 'text', value }] : []);
	const before = textNode(text(open.index).slice(0, open.at));
	const after = textNode(text(close.index).slice(close.at + close.length));
	const inner =
		open.index === close.index
			? textNode(text(open.index).slice(open.at + open.length, close.at))
			: [
					...textNode(text(open.index).slice(open.at + open.length)),
					...nodes.slice(open.index + 1, close.index),
					...textNode(text(close.index).slice(0, close.at))
				];
	const next = [
		...nodes.slice(0, open.index),
		...before,
		make(inner),
		...after,
		...nodes.slice(close.index + 1)
	];
	return { nodes: next, after: open.index + before.length + 1 };
}

// MARK: - Editor

/** Notion's text colour or background on text, `[text]{color=red}` */
export const colorSchema = $markSchema('kioku_color', () => ({
	attrs: COLOR_ATTR_SPECS,
	// Opened before bold and the like, so a colour around formatted text is one span: `[**a** b]{color=red}`
	priority: 10,
	parseDOM: [
		{
			tag: 'span[data-kioku-color]',
			getAttrs: (dom: HTMLElement) => ({
				color: dom.dataset['color'] ?? null,
				background: dom.dataset['background'] ?? null,
				attributes: dom.dataset['attributes'] ?? ''
			})
		}
	],
	toDOM: (mark: Mark) => [
		'span',
		{
			'data-kioku-color': '',
			...colorDOMAttrs(mark.attrs),
			...(mark.attrs['attributes'] !== '' ? { 'data-attributes': mark.attrs['attributes'] } : {})
		}
	],
	parseMarkdown: {
		match: (node) => node.type === 'kiokuSpan',
		runner: (state, node, markType) => {
			state.openMark(markType, toColorAttrs((node as unknown as TColorSpanNode).attributes));
			state.next(node.children);
			state.closeMark(markType);
		}
	},
	toMarkdown: {
		match: (mark) => mark.type.name === 'kioku_color',
		runner: (state, mark) => {
			state.withMark(mark, 'kiokuSpan', undefined, { written: colorAttrsText(mark.attrs) });
		}
	}
}));

/** A plain highlight, `==text==`, in Notion's yellow background */
export const highlightSchema = $markSchema('highlight', () => ({
	priority: 10,
	parseDOM: [{ tag: 'mark' }],
	toDOM: () => ['mark', { class: 'kioku-highlight' }],
	parseMarkdown: {
		match: (node) => node.type === 'kiokuHighlight',
		runner: (state, node, markType) => {
			state.openMark(markType);
			state.next(node.children);
			state.closeMark(markType);
		}
	},
	toMarkdown: {
		match: (mark) => mark.type.name === 'highlight',
		runner: (state, mark) => {
			state.withMark(mark, 'kiokuHighlight');
		}
	}
}));
