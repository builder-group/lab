import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import { paragraphSchema } from '@milkdown/kit/preset/commonmark';
import type { NodeView } from '@milkdown/kit/prose/view';
import { $nodeSchema, $view } from '@milkdown/kit/utils';
import { ListCollapse } from 'lucide-react';
import type { Html, Node, Root, RootContent } from 'mdast';
import {
	COLOR_ATTR_SPECS,
	colorAttrsText,
	colorDOMAttrs,
	setColorDataset,
	splitTrailingAttributes,
	toColorAttrs,
	type TAttributes
} from '../../kit/attributes';
import { htmlContainer, lineParagraph } from '../../kit/build';
import { visitParents, type TParent } from '../../kit/mdast';
import type { TBlockSpec } from '../../types';

/*
 * Toggle: html `<details>`, which GitHub renders. The summary is the first line, ending in the toggle's colour like
 * any block's first line; whether it is open shows in the app only and is never written. Notion's Markdown export
 * writes toggles as list items, so imported ones are bullets until turned into toggles.
 *
 *   <details><summary>Title {color=blue}</summary>
 *
 *   Body
 *
 *   </details>
 */

export const toggle: TBlockSpec = {
	id: 'toggle',
	label: 'Toggle list',
	icon: ListCollapse,
	matches: (node) => node.type.name === 'details',
	remark: [remarkDetails],
	editor: () => [toggleSchema, toggleView, htmlContainer('details')],
	nesting: { details: 1 },
	color: 'self',
	menu: { group: 'Basic blocks', keywords: ['details', 'collapse'] },
	turnInto: (parts, schema) => {
		const node = schema.nodes['details']?.create(null, [
			lineParagraph(parts, schema),
			...parts.body
		]);
		return node != null ? [node] : null;
	}
};

export interface TDetailsNode extends Node {
	type: 'details';
	summary: string;
	open: boolean;
	attributes: TAttributes | null;
	children: RootContent[];
}

const DETAILS_OPEN = /^<details(\s[^>]*)?>\s*(?:<summary>([\s\S]*?)<\/summary>)?\s*$/i;
const DETAILS_CLOSE = /^<\/details>\s*$/i;

// MARK: - Markdown

/** Groups `<details>` … `</details>` into one node, in every container */
export function remarkDetails() {
	return (tree: Root): void => {
		visitParents(tree, groupDetails);
	};
}

export function parseDetailsOpen(
	value: string
): { summary: string; open: boolean; attributes: TAttributes | null } | null {
	const match = DETAILS_OPEN.exec(value.trim());
	if (match == null) {
		return null;
	}
	const summary = decodeEntities(match[2]?.trim() ?? '');
	const split = splitTrailingAttributes(summary);
	return {
		summary: split?.text ?? summary,
		open: /\bopen\b/i.test(match[1] ?? ''),
		attributes: split?.attributes ?? null
	};
}

/** `<details><summary>Title {…}</summary>`, with `attributes` as written, such as `{color=blue}` */
export function detailsOpenHtml(summary: string, open: boolean, attributes = ''): string {
	const line = attributes !== '' ? `${summary} ${attributes}` : summary;
	return `<details${open ? ' open' : ''}><summary>${encodeEntities(line)}</summary>`;
}

function groupDetails(parent: TParent): void {
	const children = parent.children;
	const next: Node[] = [];
	for (let i = 0; i < children.length; i++) {
		const child = children[i] as Node;
		const open = child.type === 'html' ? parseDetailsOpen((child as Html).value) : null;
		const end = open == null ? -1 : findClose(children, i + 1);
		if (open == null || end < 0) {
			next.push(child);
			continue;
		}
		const inner = children.slice(i + 1, end) as RootContent[];
		const close = children[end] as Node;
		const details: TDetailsNode = {
			type: 'details',
			summary: open.summary,
			open: open.open,
			attributes: open.attributes,
			children: inner,
			position:
				child.position != null && close.position != null
					? { start: child.position.start, end: close.position.end }
					: undefined
		};
		groupDetails(details as unknown as TParent);
		next.push(details);
		i = end;
	}
	parent.children = next;
}

/** Index of the `</details>` closing the one opened before `from`, counting nested toggles */
function findClose(children: Node[], from: number): number {
	let depth = 0;
	for (let i = from; i < children.length; i++) {
		const child = children[i] as Node;
		if (child.type !== 'html') {
			continue;
		}
		const value = (child as Html).value;
		if (parseDetailsOpen(value) != null) {
			depth++;
		} else if (DETAILS_CLOSE.test(value.trim())) {
			if (depth === 0) {
				return i;
			}
			depth--;
		}
	}
	return -1;
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' };

function decodeEntities(text: string): string {
	return text.replace(/&(?:amp|lt|gt|quot);/g, (entity) => ENTITIES[entity] ?? entity);
}

function encodeEntities(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// MARK: - Editor

export const toggleSchema = $nodeSchema('details', (ctx) => ({
	content: 'paragraph block*',
	group: 'block',
	defining: true,
	attrs: { open: { default: false, validate: 'boolean' }, ...COLOR_ATTR_SPECS },
	parseDOM: [
		{
			tag: 'div[data-type="toggle"]',
			getAttrs: (dom: HTMLElement) => ({
				color: dom.dataset['color'] ?? null,
				background: dom.dataset['background'] ?? null
			})
		}
	],
	toDOM: (node) => ['div', { 'data-type': 'toggle', ...colorDOMAttrs(node.attrs) }, 0],
	parseMarkdown: {
		match: ({ type }) => type === 'details',
		runner: (state, node, type) => {
			const details = node as unknown as TDetailsNode;
			state.openNode(type, { open: details.open, ...toColorAttrs(details.attributes) });
			state.openNode(paragraphSchema.type(ctx));
			if (details.summary !== '') {
				state.addText(details.summary);
			}
			state.closeNode();
			state.next(details.children as never);
			state.closeNode();
		}
	},
	toMarkdown: {
		match: (node) => node.type.name === 'details',
		runner: (state, node) => {
			const summary = node.firstChild?.textContent ?? '';
			state.addNode(
				'html',
				undefined,
				detailsOpenHtml(summary, node.attrs['open'] === true, colorAttrsText(node.attrs))
			);
			node.forEach((child, _offset, index) => {
				if (index > 0) {
					state.next(child);
				}
			});
			state.addNode('html', undefined, '</details>');
		}
	}
}));

const toggleView: MilkdownPlugin = $view(toggleSchema.node, () => (initial) => {
	let node = initial;
	const dom = document.createElement('div');
	dom.className = 'kioku-toggle';
	const button = document.createElement('button');
	button.type = 'button';
	button.contentEditable = 'false';
	button.className = 'kioku-toggle-button';
	button.innerHTML = TRIANGLE;
	const contentDOM = document.createElement('div');
	contentDOM.className = 'kioku-toggle-content';
	dom.append(button, contentDOM);
	// Toggles start closed, like Notion's; a new one, still without a title or body, opens to type into
	const isNew = node.childCount <= 1 && node.textContent === '';
	let isOpen = node.attrs['open'] === true || isNew;
	const render = (): void => {
		dom.toggleAttribute('data-open', isOpen);
		setColorDataset(dom, node.attrs);
		button.setAttribute('aria-label', isOpen ? 'Close toggle' : 'Open toggle');
		button.setAttribute('aria-expanded', String(isOpen));
	};
	render();
	button.addEventListener('mousedown', (event) => {
		event.preventDefault();
		isOpen = !isOpen;
		render();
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
			mutation.type === 'attributes' && mutation.target === dom
				? true
				: mutation.type !== 'selection' && !contentDOM.contains(mutation.target)
	} satisfies NodeView;
});

// Notion's toggle triangle, pointing right while closed and down while open
const TRIANGLE =
	'<svg viewBox="0 0 100 100" fill="currentColor"><polygon points="5.9,88.2 50,11.8 94.1,88.2"/></svg>';
