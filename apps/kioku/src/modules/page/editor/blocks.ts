import { InitReady, remarkPluginsCtx } from '@milkdown/kit/core';
import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import { blockContainerTypes, paragraphSchema } from '@milkdown/kit/preset/commonmark';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import type { EditorView, NodeView } from '@milkdown/kit/prose/view';
import { $nodeSchema, $view } from '@milkdown/kit/utils';
import { createState } from 'feature-state';
import {
	detailsOpenHtml,
	KIOKU_VIEW_LANGUAGE,
	remarkDetails,
	remarkKiokuBlocks,
	remarkWikiLinks,
	type TCalloutNode,
	type TDetailsNode
} from '../markdown/remark-kioku';

/*
 * Kioku's blocks in the editor: callouts, toggles and embedded database views. Each round-trips through the
 * Markdown in docs/workspace-format.md. Embedded views render React through `EmbedPortals`.
 */

/** Runs Kioku's remark transforms before Milkdown's own, which wrap block html in paragraphs */
export const kiokuRemark: MilkdownPlugin = (ctx) => async () => {
	await ctx.wait(InitReady);
	const plugins = [remarkDetails, remarkKiokuBlocks, remarkWikiLinks].map((plugin) => ({
		plugin,
		options: {}
	}));
	ctx.update(remarkPluginsCtx, (current) => [
		...(plugins as unknown as typeof current),
		...current
	]);
	// Lets html inside a callout or toggle become a paragraph, like html at the top level
	ctx.update(blockContainerTypes.key, (types) => [...types, 'callout', 'details']);
	return () => {
		ctx.update(remarkPluginsCtx, (current) =>
			current.filter((p) => !(plugins as unknown[]).includes(p))
		);
	};
};

// MARK: - Callout

export const CALLOUT_KINDS = ['note', 'tip', 'important', 'warning', 'caution'] as const;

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

const CALLOUT_ICONS: Record<string, string> = {
	note: '💡',
	info: 'ℹ️',
	tip: '✅',
	important: '❗️',
	warning: '⚠️',
	caution: '🛑',
	danger: '🛑'
};

export const calloutView: MilkdownPlugin = $view(
	calloutSchema.node,
	() => (initial, view, getPos) => {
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
	}
);

// MARK: - Toggle

export const toggleSchema = $nodeSchema('details', (ctx) => ({
	content: 'paragraph block*',
	group: 'block',
	defining: true,
	attrs: { open: { default: false, validate: 'boolean' } },
	parseDOM: [{ tag: 'div[data-type="toggle"]' }],
	toDOM: () => ['div', { 'data-type': 'toggle' }, 0],
	parseMarkdown: {
		match: ({ type }) => type === 'details',
		runner: (state, node, type) => {
			const details = node as unknown as TDetailsNode;
			state.openNode(type, { open: details.open });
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
			state.addNode('html', undefined, detailsOpenHtml(summary, node.attrs['open'] === true));
			node.forEach((child, _offset, index) => {
				if (index > 0) {
					state.next(child);
				}
			});
			state.addNode('html', undefined, '</details>');
		}
	}
}));

export const toggleView: MilkdownPlugin = $view(toggleSchema.node, () => (initial) => {
	let node = initial;
	const dom = document.createElement('div');
	dom.className = 'kioku-toggle';
	const button = document.createElement('button');
	button.type = 'button';
	button.contentEditable = 'false';
	button.className = 'kioku-toggle-button';
	button.innerHTML = CHEVRON;
	const contentDOM = document.createElement('div');
	contentDOM.className = 'kioku-toggle-content';
	dom.append(button, contentDOM);
	// Open or closed is only shown here, never written; a toggle without a body starts open to type into
	let isOpen = node.attrs['open'] === true || node.childCount <= 1;
	const render = (): void => {
		dom.toggleAttribute('data-open', isOpen);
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
			return true;
		},
		ignoreMutation: (mutation) =>
			mutation.type === 'attributes' && mutation.target === dom
				? true
				: mutation.type !== 'selection' && !contentDOM.contains(mutation.target)
	} satisfies NodeView;
});

const CHEVRON =
	'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';

// MARK: - Embedded view

export const kiokuViewSchema = $nodeSchema('kioku_view', () => ({
	group: 'block',
	atom: true,
	selectable: true,
	draggable: true,
	isolating: true,
	attrs: { source: { default: '', validate: 'string' } },
	parseDOM: [
		{
			tag: 'div[data-type="kioku-view"]',
			getAttrs: (dom: HTMLElement) => ({ source: dom.dataset['source'] ?? '' })
		}
	],
	toDOM: (node: ProseNode) => [
		'div',
		{ 'data-type': 'kioku-view', 'data-source': String(node.attrs['source']) }
	],
	parseMarkdown: {
		match: ({ type }) => type === 'kiokuView',
		runner: (state, node, type) => {
			state.addNode(type, { source: (node as { value?: string }).value ?? '' });
		}
	},
	toMarkdown: {
		match: (node) => node.type.name === 'kioku_view',
		runner: (state, node) => {
			state.addNode('code', undefined, String(node.attrs['source']), {
				lang: KIOKU_VIEW_LANGUAGE
			});
		}
	}
}));

export interface TEmbedPortal {
	id: number;
	dom: HTMLElement;
	source: string;
	isSelected: boolean;
	setSource: (source: string) => void;
	remove: () => void;
}

/** Embedded views currently in the editor, which the editor's React tree renders into their node's DOM */
export class EmbedPortals {
	readonly $items = createState<TEmbedPortal[]>([]);
	private nextId = 1;

	add(portal: Omit<TEmbedPortal, 'id'>): number {
		const id = this.nextId++;
		this.$items.set((items) => [...items, { ...portal, id }]);
		return id;
	}

	update(id: number, change: Partial<TEmbedPortal>): void {
		this.$items.set((items) =>
			items.map((item) => (item.id === id ? { ...item, ...change } : item))
		);
	}

	remove(id: number): void {
		this.$items.set((items) => items.filter((item) => item.id !== id));
	}
}

// Events the embed handles itself; hover still reaches the editor so the block handle shows
const PASSED_EVENTS = new Set(['mousemove', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave']);

export function kiokuViewView(portals: EmbedPortals): MilkdownPlugin {
	return $view(kiokuViewSchema.node, () => (initial, view: EditorView, getPos) => {
		let node = initial;
		const dom = document.createElement('div');
		dom.className = 'kioku-embed';
		dom.contentEditable = 'false';
		const id = portals.add({
			dom,
			source: String(node.attrs['source']),
			isSelected: false,
			setSource: (source) => {
				const pos = getPos();
				if (pos == null || source === node.attrs['source']) {
					return;
				}
				view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, source }));
			},
			remove: () => {
				const pos = getPos();
				if (pos != null) {
					view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize));
					view.focus();
				}
			}
		});
		return {
			dom,
			update: (next) => {
				if (next.type !== node.type) {
					return false;
				}
				node = next;
				portals.update(id, { source: String(next.attrs['source']) });
				return true;
			},
			selectNode: () => portals.update(id, { isSelected: true }),
			deselectNode: () => portals.update(id, { isSelected: false }),
			stopEvent: (event) => !PASSED_EVENTS.has(event.type),
			ignoreMutation: () => true,
			destroy: () => portals.remove(id)
		} satisfies NodeView;
	});
}
