import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import type { EditorView, NodeView } from '@milkdown/kit/prose/view';
import { $nodeSchema, $view } from '@milkdown/kit/utils';
import type { Root } from 'mdast';
import type { TBlockSpec } from '../types';
import type { BlockPortals } from './block-portals';
import { visitParents } from './mdast';

/**
 * A block configured by settings only, written as a fenced code block named after it with YAML inside:
 *
 *   ```kioku-view
 *   database: Reading list
 *   ```
 *
 * GitHub and Obsidian show the YAML as code, and remark reads it without a plugin. In the editor it is one
 * atom whose `view` renders React with the YAML as `source`; changing the settings rewrites only the fence.
 */
export function settingsBlock(definition: TSettingsBlock): TBlockSpec {
	const { name, node: nodeName, view, ...spec } = definition;
	const schema = $nodeSchema(nodeName, () => ({
		group: 'block',
		atom: true,
		selectable: true,
		draggable: true,
		isolating: true,
		attrs: { source: { default: '', validate: 'string' } },
		parseDOM: [
			{
				tag: `div[data-type="${name}"]`,
				getAttrs: (dom: HTMLElement) => ({ source: dom.dataset['source'] ?? '' })
			}
		],
		toDOM: (node: ProseNode) => [
			'div',
			{ 'data-type': name, 'data-source': String(node.attrs['source']) }
		],
		parseMarkdown: {
			match: (node) => node.type === SETTINGS_BLOCK && node['name'] === name,
			runner: (state, node, type) => {
				state.addNode(type, { source: (node as { value?: string }).value ?? '' });
			}
		},
		toMarkdown: {
			match: (node) => node.type.name === nodeName,
			runner: (state, node) => {
				state.addNode('code', undefined, String(node.attrs['source']), { lang: name });
			}
		}
	}));
	// One function per block, so the registry keeps each block's transform
	const remark = () => (tree: Root) => {
		visitParents(tree, (parent) => {
			parent.children = parent.children.map((child) => {
				const code = child as { type: string; lang?: string | null; value?: string };
				if (code.type !== 'code' || code.lang !== name) {
					return child;
				}
				return {
					type: SETTINGS_BLOCK,
					name,
					value: code.value ?? '',
					position: child.position
				} as typeof child;
			});
		});
	};
	return {
		...spec,
		view,
		matches: (node) => node.type.name === nodeName,
		remark: [remark],
		editor: ({ portals }) => [schema, settingsView(schema.node, spec.id, portals)],
		create: ({ schema: editorSchema }) => editorSchema.nodes[nodeName]?.create() ?? null
	};
}

export interface TSettingsBlock
	extends Pick<TBlockSpec, 'id' | 'label' | 'icon' | 'menu'>, Required<Pick<TBlockSpec, 'view'>> {
	/** The fence's info string, such as `kioku-view` */
	name: string;
	/** The editor node's name */
	node: string;
}

/** The mdast node remark makes of a settings block's fence */
export const SETTINGS_BLOCK = 'kiokuSettingsBlock';

// Events the view handles itself; hover still reaches the editor so the block handle shows
const PASSED_EVENTS = new Set(['mousemove', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave']);

function settingsView(
	node: ReturnType<typeof $nodeSchema>['node'],
	blockId: string,
	portals: BlockPortals
) {
	return $view(node, () => (initial, view: EditorView, getPos) => {
		let current = initial;
		const dom = document.createElement('div');
		dom.className = 'kioku-embed';
		dom.contentEditable = 'false';
		const id = portals.add({
			blockId,
			dom,
			source: String(current.attrs['source']),
			isSelected: false,
			setSource: (source) => {
				const pos = getPos();
				if (pos == null || source === current.attrs['source']) {
					return;
				}
				view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, source }));
			},
			remove: () => {
				const pos = getPos();
				if (pos != null) {
					view.dispatch(view.state.tr.delete(pos, pos + current.nodeSize));
					view.focus();
				}
			}
		});
		return {
			dom,
			update: (next) => {
				if (next.type !== current.type) {
					return false;
				}
				current = next;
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
