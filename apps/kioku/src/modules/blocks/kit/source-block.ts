import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state';
import {
	Decoration,
	DecorationSet,
	type EditorView,
	type NodeView
} from '@milkdown/kit/prose/view';
import type { MarkdownNode, SerializerState } from '@milkdown/kit/transformer';
import { $nodeSchema, $prose, $view } from '@milkdown/kit/utils';
import type { TBlockSpec, TRemarkPlugin } from '../types';
import type { BlockPortals, TPortalView } from './BlockPortals';
import { isFence, remarkFence } from './fence';

/**
 * A block whose text is source for something it shows instead, such as a Mermaid diagram or display math. The
 * editor shows the `preview`; clicking it, or moving the caret into the block, shows the source above it for
 * editing, like Capy's source blocks. The source is plain text, so typing, undo and saving work as in a code
 * block, and the preview follows each change.
 *
 * Written as a fence named after the block, such as ` ```mermaid `, or in a syntax of its own through `markdown`.
 */
export function sourceBlock(definition: TSourceBlock): TBlockSpec {
	const { node: nodeName, fence, markdown, header, preview, ...spec } = definition;
	const syntax = markdown ?? fenceSyntax(fence ?? nodeName);
	const schema = $nodeSchema(nodeName, () => ({
		group: 'block',
		content: 'text*',
		marks: '',
		code: true,
		defining: true,
		isolating: true,
		kiokuFence: fence,
		kiokuSource: true,
		parseDOM: [{ tag: `div[data-type="${nodeName}"]`, preserveWhitespace: 'full' }],
		toDOM: () => ['div', { 'data-type': nodeName }, ['pre', ['code', 0]]],
		parseMarkdown: {
			match: syntax.match,
			runner: (state, node, type) => {
				const source = syntax.read(node);
				state.openNode(type);
				if (source !== '') {
					state.addText(source);
				}
				state.closeNode();
			}
		},
		toMarkdown: {
			match: (node) => node.type.name === nodeName,
			runner: (state, node) => syntax.write(state, node.textContent)
		}
	}));
	return {
		...spec,
		matches: (node) => node.type.name === nodeName,
		remark: syntax.remark,
		editor: ({ portals }) => [
			schema,
			sourceView(schema.node, nodeName, { header, preview }, portals),
			sourceEditing
		],
		create: ({ schema: editorSchema }) => editorSchema.nodes[nodeName]?.create() ?? null,
		turnInto: (parts, editorSchema) => {
			const node = editorSchema.nodes[nodeName]?.create(
				null,
				parts.text !== '' ? editorSchema.text(parts.text) : null
			);
			return node != null ? [node] : null;
		}
	};
}

export interface TSourceBlock extends Pick<TBlockSpec, 'id' | 'label' | 'icon' | 'menu'> {
	/** The editor node's name */
	node: string;
	/** The fence's info string when it is written as a fence, such as `mermaid` */
	fence?: string;
	/** How it is written when it isn't a fence */
	markdown?: TSourceSyntax;
	/** A header above the source and preview, such as the Mermaid card's */
	header?: TPortalView<TSourceViewProps>;
	preview: TPortalView<TSourceViewProps>;
}

export interface TSourceSyntax {
	remark: TRemarkPlugin[];
	match: (node: MarkdownNode) => boolean;
	read: (node: MarkdownNode) => string;
	write: (state: SerializerState, source: string) => void;
}

export interface TSourceViewProps {
	source: string;
}

function fenceSyntax(name: string): TSourceSyntax {
	return {
		remark: [remarkFence(name)],
		match: (node) => isFence(node, name),
		read: (node) => String(node['value'] ?? ''),
		write: (state, source) => {
			state.addNode('code', undefined, source, { lang: name });
		}
	};
}

// Events the header and preview handle themselves; hover still reaches the editor so the block handle shows
const PASSED_EVENTS = new Set(['mousemove', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave']);

function sourceView(
	node: ReturnType<typeof $nodeSchema>['node'],
	nodeName: string,
	views: Pick<TSourceBlock, 'header' | 'preview'>,
	portals: BlockPortals
): MilkdownPlugin {
	return $view(node, () => (initial, view: EditorView, getPos) => {
		let current = initial;
		const dom = document.createElement('div');
		dom.className = 'kioku-source';
		dom.dataset['type'] = nodeName;
		const pre = document.createElement('pre');
		pre.className = 'kioku-source-code';
		const contentDOM = document.createElement('code');
		pre.append(contentDOM);
		const previewDom = document.createElement('div');
		previewDom.className = 'kioku-source-preview';
		previewDom.contentEditable = 'false';
		const chrome: HTMLElement[] = [previewDom];
		const props = { source: current.textContent };
		const portalsOfBlock = [portals.mount(previewDom, views.preview, props)];
		if (views.header != null) {
			const headerDom = document.createElement('div');
			headerDom.className = 'kioku-source-header';
			headerDom.contentEditable = 'false';
			dom.append(headerDom);
			chrome.push(headerDom);
			portalsOfBlock.push(portals.mount(headerDom, views.header, props));
		}
		dom.append(pre, previewDom);
		// Clicking the preview edits the source, with the caret at its end
		previewDom.addEventListener('mousedown', (event) => {
			const pos = getPos();
			const target = event.target as HTMLElement;
			if (pos == null || !view.editable || event.button !== 0 || target.closest('button, a')) {
				return;
			}
			event.preventDefault();
			const end = pos + 1 + current.content.size;
			view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
			view.focus();
		});
		const isChrome = (target: EventTarget | null): boolean =>
			target instanceof Node && chrome.some((part) => part.contains(target));
		return {
			dom,
			contentDOM,
			update: (next) => {
				if (next.type !== current.type) {
					return false;
				}
				if (next.textContent !== current.textContent) {
					portalsOfBlock.forEach((portal) => portal.update({ source: next.textContent }));
				}
				current = next;
				return true;
			},
			stopEvent: (event) => !PASSED_EVENTS.has(event.type) && isChrome(event.target),
			ignoreMutation: (mutation) =>
				mutation.type !== 'selection' && !contentDOM.contains(mutation.target),
			destroy: () => portalsOfBlock.forEach((portal) => portal.unmount())
		} satisfies NodeView;
	});
}

/** Marks the source block holding the caret with `data-editing`, which shows its source */
const sourceEditing = $prose(
	() =>
		new Plugin({
			key: new PluginKey('kioku-source-editing'),
			props: {
				decorations: (state) => {
					const { $from } = state.selection;
					for (let depth = $from.depth; depth > 0; depth--) {
						if ($from.node(depth).type.spec['kiokuSource'] === true) {
							return DecorationSet.create(state.doc, [
								Decoration.node($from.before(depth), $from.after(depth), {
									'data-editing': 'true'
								})
							]);
						}
					}
					return null;
				}
			}
		})
);
