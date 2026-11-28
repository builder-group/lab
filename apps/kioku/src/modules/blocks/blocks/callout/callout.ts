import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import type { NodeView } from '@milkdown/kit/prose/view';
import { $nodeSchema, $view } from '@milkdown/kit/utils';
import { MessageSquareText } from 'lucide-react';
import type { Blockquote, Node, Paragraph, PhrasingContent, Root, RootContent } from 'mdast';
import {
	COLOR_ATTR_SPECS,
	colorAttrsText,
	colorDOMAttrs,
	isColor,
	parseAttributes,
	setColorDataset,
	splitTrailingAttributes,
	toColorAttrs,
	type TAttributes,
	type TColor
} from '../../kit/attributes';
import {
	attributesOf,
	takeLineAttributes,
	writeLineWithAttributes
} from '../../kit/block-attributes';
import type { BlockPortals } from '../../kit/BlockPortals';
import { htmlContainer, lineParagraph } from '../../kit/build';
import { visitParents } from '../../kit/mdast';
import type { TBlockSpec } from '../../types';
import { CalloutIcon } from './CalloutIcon';

/*
 * Callout: a blockquote whose first line names its kind, as GitHub and Obsidian write them. Its colour and an
 * emoji other than its kind's end that line, like any block's attributes; Obsidian's `[!note|red]` reads as a
 * red background.
 *
 *   > [!note] Title {background=red icon=🌱}
 *   > Body
 */

export const callout: TBlockSpec = {
	id: 'callout',
	label: 'Callout',
	icon: MessageSquareText,
	matches: (node) => node.type.name === 'callout',
	remark: [remarkCallouts],
	editor: ({ portals }) => [calloutSchema, calloutView(portals), htmlContainer('callout')],
	nesting: { callout: 1 },
	color: 'self',
	menu: { group: 'Kioku', keywords: ['note', 'tip', 'warning', 'admonition'] },
	turnInto: (parts, schema) => {
		const kind = parts.node.type.name === 'callout' ? parts.node.attrs : { kind: 'note' };
		const node = schema.nodes['callout']?.create(kind, [
			lineParagraph(parts, schema),
			...parts.body
		]);
		return node != null ? [node] : null;
	}
};

export interface TCalloutNode extends Node {
	type: 'callout';
	/** The kind as written, such as `note` or `WARNING` */
	kind: string;
	/** Obsidian's fold marker after the kind, `+` or `-`, kept as written */
	fold: string;
	/** Obsidian's metadata after `|` that isn't a colour, kept as written */
	meta: string;
	/** Whether the first line had a title, which is then the first child paragraph */
	titled: boolean;
	attributes: TAttributes | null;
	children: RootContent[];
}

/** The emoji a callout of each kind shows, like Notion's callout icon */
export const CALLOUT_ICONS: Record<string, string> = {
	note: '💡',
	info: 'ℹ️',
	tip: '✅',
	important: '❗️',
	warning: '⚠️',
	caution: '🛑',
	danger: '🛑'
};

const CALLOUT_MARKER = /^\[!([A-Za-z][\w-]*)(?:\|([^\]\n]*))?\]([+-]?)[ \t]*/;

/** The emoji a callout shows: its own, or its kind's */
export function calloutIcon(attrs: Record<string, unknown>): string {
	const icon = attrs['icon'];
	if (typeof icon === 'string' && icon !== '') {
		return icon;
	}
	const kind = String(attrs['kind']).toLowerCase();
	return CALLOUT_ICONS[kind] ?? CALLOUT_ICONS['note'] ?? '';
}

/**
 * How a callout's first line as written, `> [!kind|meta] Title {…}`, looks on the page: its emoji and colours,
 * and how many characters of markup start and end it. `null` when the line doesn't start a callout.
 */
export function readCalloutLine(line: string): TCalloutLine | null {
	const quote = /^>[ \t]?/.exec(line)?.[0] ?? null;
	const marker = quote == null ? null : CALLOUT_MARKER.exec(line.slice(quote.length));
	if (quote == null || marker == null) {
		return null;
	}
	const prefix = quote.length + marker[0].length;
	const rest = line.slice(prefix);
	// The marker took the space before a `{…}` without a title, which the attributes need
	const trailing = splitTrailingAttributes(` ${rest}`);
	const titleLength = Math.max((trailing?.text.length ?? rest.length + 1) - 1, 0);
	const { icon, color, background } =
		withMetaColor(trailing?.attributes ?? null, marker[2] ?? '')?.values ?? {};
	const isShown = (value: string | undefined): value is TColor =>
		value != null && isColor(value) && value !== 'default';
	return {
		icon: calloutIcon({ kind: marker[1], icon }),
		color: isShown(color) ? color : null,
		background: isShown(background) ? background : null,
		prefix,
		suffix: rest.length - titleLength
	};
}

export interface TCalloutLine {
	icon: string;
	color: TColor | null;
	background: TColor | null;
	/** Characters of markup before the title, `> [!note] ` */
	prefix: number;
	/** Characters of markup after it, ` {background=red}` */
	suffix: number;
}

// MARK: - Markdown

/** Turns `> [!kind] Title` blockquotes into callouts */
export function remarkCallouts() {
	return (tree: Root): void => {
		visitParents(tree, (parent) => {
			parent.children = parent.children.map((child) =>
				child.type === 'blockquote' ? (toCallout(child as Blockquote) ?? child) : child
			);
		});
	};
}

function toCallout(quote: Blockquote): TCalloutNode | null {
	const [first, ...rest] = quote.children;
	if (first?.type !== 'paragraph') {
		return null;
	}
	const [head, ...inline] = first.children;
	const marker = head?.type === 'text' ? CALLOUT_MARKER.exec(head.value) : null;
	if (head?.type !== 'text' || marker == null) {
		return null;
	}
	// The first line after the marker is the title, the lines after it start the body
	const afterMarker: PhrasingContent[] = [
		{ type: 'text', value: head.value.slice(marker[0].length) },
		...inline
	];
	const title: PhrasingContent[] = [];
	let body: PhrasingContent[] = [];
	for (let i = 0; i < afterMarker.length; i++) {
		const node = afterMarker[i] as PhrasingContent;
		const newline = node.type === 'text' ? node.value.indexOf('\n') : -1;
		if (node.type === 'text' && newline >= 0) {
			title.push({ type: 'text', value: node.value.slice(0, newline) });
			body = [{ type: 'text', value: node.value.slice(newline + 1) }, ...afterMarker.slice(i + 1)];
			break;
		}
		if (node.type === 'break') {
			body = afterMarker.slice(i + 1);
			break;
		}
		title.push(node);
	}
	const isEmpty = (nodes: PhrasingContent[]): boolean =>
		nodes.every((n) => n.type === 'text' && n.value.trim() === '');
	const paragraphs: Paragraph[] = [];
	const titled = !isEmpty(title);
	if (titled) {
		paragraphs.push({ type: 'paragraph', children: trimText(title) });
	}
	if (!isEmpty(body)) {
		const paragraph: Paragraph = { type: 'paragraph', children: trimText(body) };
		// The body's first line shares the Markdown paragraph, so its `{…}` is read here
		takeLineAttributes(paragraph);
		paragraphs.push(paragraph);
	}
	// The text blocks' transform, which runs first, took the first line's `{…}` into its paragraph's data
	const meta = marker[2] ?? '';
	const attributes = withMetaColor(attributesOf(first), meta);
	return {
		type: 'callout',
		kind: marker[1] ?? 'note',
		fold: marker[3] ?? '',
		meta: isColor(meta.trim()) ? '' : meta,
		titled,
		attributes,
		children: [...paragraphs, ...rest],
		position: quote.position
	};
}

/** Obsidian's `[!note|red]` as a red background, unless the attributes name one */
function withMetaColor(attributes: TAttributes | null, meta: string): TAttributes | null {
	const color = meta.trim();
	if (!isColor(color) || attributes?.values['background'] != null) {
		return attributes;
	}
	return {
		values: { background: color, ...attributes?.values },
		tokens: attributes?.tokens ?? []
	};
}

function trimText(nodes: PhrasingContent[]): PhrasingContent[] {
	const copy = [...nodes];
	const first = copy[0];
	if (first?.type === 'text') {
		copy[0] = { ...first, value: first.value.replace(/^[ \t]+/, '') };
	}
	const last = copy[copy.length - 1];
	if (last?.type === 'text') {
		copy[copy.length - 1] = { ...last, value: last.value.replace(/[ \t]+$/, '') };
	}
	return copy.filter((n) => n.type !== 'text' || n.value !== '');
}

// MARK: - Editor

export const calloutSchema = $nodeSchema('callout', () => ({
	content: 'block+',
	group: 'block',
	defining: true,
	attrs: {
		kind: { default: 'note', validate: 'string' },
		fold: { default: '', validate: 'string' },
		meta: { default: '', validate: 'string' },
		titled: { default: false, validate: 'boolean' },
		// An emoji other than the kind's
		icon: { default: null },
		...COLOR_ATTR_SPECS
	},
	parseDOM: [
		{
			tag: 'div[data-type="callout"]',
			getAttrs: (dom: HTMLElement) => ({
				kind: dom.dataset['kind'] ?? 'note',
				titled: dom.dataset['titled'] === 'true',
				icon: dom.dataset['icon'] ?? null,
				color: dom.dataset['color'] ?? null,
				background: dom.dataset['background'] ?? null
			})
		}
	],
	toDOM: (node: ProseNode) => [
		'div',
		{
			'data-type': 'callout',
			'data-kind': String(node.attrs['kind']),
			'data-titled': String(node.attrs['titled']),
			...(node.attrs['icon'] != null ? { 'data-icon': String(node.attrs['icon']) } : {}),
			...colorDOMAttrs(node.attrs)
		},
		0
	],
	parseMarkdown: {
		match: ({ type }) => type === 'callout',
		runner: (state, node, type) => {
			const callout = node as unknown as TCalloutNode;
			const { icon, ...values } = callout.attributes?.values ?? {};
			state
				.openNode(type, {
					kind: callout.kind,
					fold: callout.fold,
					meta: callout.meta,
					titled: callout.titled,
					icon: icon ?? null,
					...toColorAttrs(
						callout.attributes != null ? { values, tokens: callout.attributes.tokens } : null
					)
				})
				.next(callout.children as never)
				.closeNode();
		}
	},
	toMarkdown: {
		match: (node) => node.type.name === 'callout',
		runner: (state, node) => {
			// `> [!kind] Title {…}` and the first body line share a paragraph, as GitHub and Obsidian write them
			const meta = String(node.attrs['meta']);
			const marker = `[!${String(node.attrs['kind'])}${meta !== '' ? `|${meta}` : ''}]${String(node.attrs['fold'])}`;
			const attributes = calloutAttributes(node.attrs);
			const children: ProseNode[] = [];
			node.forEach((child) => children.push(child));
			const isParagraph = (n: ProseNode | undefined): n is ProseNode =>
				n?.type.name === 'paragraph';
			let rest = children;
			state.openNode('blockquote').openNode('paragraph');
			const first = children[0];
			if (node.attrs['titled'] === true && isParagraph(first) && first.content.size > 0) {
				state.addNode('html', undefined, `${marker} `);
				state.next(first.content);
				if (attributes !== '') {
					state.addNode('html', undefined, ` ${attributes}`);
				}
				rest = children.slice(1);
			} else {
				state.addNode('html', undefined, attributes !== '' ? `${marker} ${attributes}` : marker);
			}
			const body = rest[0];
			if (isParagraph(body)) {
				if (body.content.size > 0) {
					state.addNode('html', undefined, '\n');
					writeLineWithAttributes(state, body, colorAttrsText(body.attrs));
				}
				rest = rest.slice(1);
			}
			state.closeNode();
			rest.forEach((child) => state.next(child));
			state.closeNode();
		}
	}
}));

/** A callout's `{…}`: its colours, its own emoji and the rest as read */
function calloutAttributes(attrs: Record<string, unknown>): string {
	const icon = attrs['icon'];
	if (typeof icon !== 'string' || icon === '') {
		return colorAttrsText(attrs);
	}
	const rest = parseAttributes(String(attrs['attributes'])) ?? { values: {}, tokens: [] };
	const withIcon = toColorAttrs({ values: { icon, ...rest.values }, tokens: rest.tokens });
	return colorAttrsText({ ...attrs, attributes: withIcon.attributes });
}

/** The callout's box, with its emoji as a button that opens the emoji picker, like Notion's */
function calloutView(portals: BlockPortals): MilkdownPlugin {
	return $view(calloutSchema.node, () => (initial, view, getPos) => {
		let node = initial;
		const dom = document.createElement('div');
		dom.className = 'kioku-callout';
		const icon = document.createElement('div');
		icon.contentEditable = 'false';
		icon.className = 'kioku-callout-icon';
		const contentDOM = document.createElement('div');
		contentDOM.className = 'kioku-callout-content';
		dom.append(icon, contentDOM);
		const render = (): void => {
			dom.dataset['kind'] = String(node.attrs['kind']).toLowerCase();
			dom.dataset['titled'] = String(node.attrs['titled']);
			setColorDataset(dom, node.attrs);
		};
		render();
		const portal = portals.mount(icon, CalloutIcon, {
			emoji: calloutIcon(node.attrs),
			onPick: (emoji) => {
				const pos = getPos();
				if (pos == null || !view.editable) {
					return;
				}
				// The kind's own emoji is written as no emoji, so the Markdown stays plain
				const kind = String(node.attrs['kind']).toLowerCase();
				const next = emoji === CALLOUT_ICONS[kind] ? null : emoji;
				view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, icon: next }));
				view.focus();
			}
		});
		return {
			dom,
			contentDOM,
			update: (next) => {
				if (next.type !== node.type) {
					return false;
				}
				node = next;
				render();
				portal.update({ emoji: calloutIcon(node.attrs) });
				return true;
			},
			stopEvent: (event) => icon.contains(event.target as globalThis.Node | null),
			ignoreMutation: (mutation) =>
				mutation.type !== 'selection' && !contentDOM.contains(mutation.target),
			destroy: () => portal.unmount()
		} satisfies NodeView;
	});
}
