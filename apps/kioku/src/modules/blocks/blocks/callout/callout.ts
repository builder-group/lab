import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import type { NodeView } from '@milkdown/kit/prose/view';
import { $nodeSchema, $view } from '@milkdown/kit/utils';
import { MessageSquareText } from 'lucide-react';
import type { Blockquote, Node, Paragraph, PhrasingContent, Root, RootContent } from 'mdast';
import { htmlContainer, lineParagraph } from '../../kit/build';
import { visitParents } from '../../kit/mdast';
import type { TBlockSpec } from '../../types';

/*
 * Callout: a blockquote whose first line names its kind, as GitHub and Obsidian write them.
 *
 *   > [!note] Title
 *   > Body
 */

export const callout: TBlockSpec = {
	id: 'callout',
	label: 'Callout',
	icon: MessageSquareText,
	matches: (node) => node.type.name === 'callout',
	remark: [remarkCallouts],
	editor: () => [calloutSchema, calloutView, htmlContainer('callout')],
	nesting: { callout: 1 },
	menu: { group: 'Kioku', hint: '> [!note]', keywords: ['note', 'tip', 'warning', 'admonition'] },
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
	/** Whether the first line had a title, which is then the first child paragraph */
	titled: boolean;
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

// The kinds clicking the icon cycles through, the ones GitHub and Obsidian render
const CALLOUT_KINDS = ['note', 'tip', 'important', 'warning', 'caution'] as const;
const CALLOUT_MARKER = /^\[!([A-Za-z][\w-]*)\]([+-]?)[ \t]*/;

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
		paragraphs.push({ type: 'paragraph', children: trimText(body) });
	}
	return {
		type: 'callout',
		kind: marker[1] ?? 'note',
		fold: marker[2] ?? '',
		titled,
		children: [...paragraphs, ...rest],
		position: quote.position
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
		titled: { default: false, validate: 'boolean' }
	},
	parseDOM: [
		{
			tag: 'div[data-type="callout"]',
			getAttrs: (dom: HTMLElement) => ({
				kind: dom.dataset['kind'] ?? 'note',
				titled: dom.dataset['titled'] === 'true'
			})
		}
	],
	toDOM: (node: ProseNode) => [
		'div',
		{
			'data-type': 'callout',
			'data-kind': String(node.attrs['kind']),
			'data-titled': String(node.attrs['titled'])
		},
		0
	],
	parseMarkdown: {
		match: ({ type }) => type === 'callout',
		runner: (state, node, type) => {
			const callout = node as unknown as TCalloutNode;
			state
				.openNode(type, { kind: callout.kind, fold: callout.fold, titled: callout.titled })
				.next(callout.children as never)
				.closeNode();
		}
	},
	toMarkdown: {
		match: (node) => node.type.name === 'callout',
		runner: (state, node) => {
			// `> [!kind] Title` and the first body line share a paragraph, as GitHub and Obsidian write them
			const marker = `[!${String(node.attrs['kind'])}]${String(node.attrs['fold'])}`;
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
				rest = children.slice(1);
			} else {
				state.addNode('html', undefined, marker);
			}
			const body = rest[0];
			if (isParagraph(body)) {
				if (body.content.size > 0) {
					state.addNode('html', undefined, '\n');
					state.next(body.content);
				}
				rest = rest.slice(1);
			}
			state.closeNode();
			rest.forEach((child) => state.next(child));
			state.closeNode();
		}
	}
}));

const calloutView: MilkdownPlugin = $view(calloutSchema.node, () => (initial, view, getPos) => {
	let node = initial;
	const dom = document.createElement('div');
	dom.className = 'kioku-callout';
	const icon = document.createElement('button');
	icon.type = 'button';
	icon.contentEditable = 'false';
	icon.className = 'kioku-callout-icon';
	const contentDOM = document.createElement('div');
	contentDOM.className = 'kioku-callout-content';
	dom.append(icon, contentDOM);
	const render = (): void => {
		const kind = String(node.attrs['kind']).toLowerCase();
		dom.dataset['kind'] = kind;
		dom.dataset['titled'] = String(node.attrs['titled']);
		icon.textContent = CALLOUT_ICONS[kind] ?? CALLOUT_ICONS['note'] ?? '';
		icon.setAttribute('aria-label', `Callout: ${kind}`);
	};
	render();
	// Like Notion's icon picker, but cycling through the kinds GitHub and Obsidian render
	icon.addEventListener('mousedown', (event) => {
		event.preventDefault();
		const pos = getPos();
		if (pos == null || !view.editable) {
			return;
		}
		const kind = String(node.attrs['kind']).toLowerCase();
		const index = CALLOUT_KINDS.indexOf(kind as (typeof CALLOUT_KINDS)[number]);
		const next = CALLOUT_KINDS[(index + 1) % CALLOUT_KINDS.length] ?? 'note';
		view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, kind: next }));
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
			return true;
		},
		ignoreMutation: (mutation) =>
			mutation.type !== 'selection' && !contentDOM.contains(mutation.target)
	} satisfies NodeView;
});
