import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { emptyBlock } from '../model/read';
import { blockAttrs } from '../model/schema';
import { insertInto } from '../ops/blocks';
import type { BlockRegistry } from '../spec/registry';
import { isOpen } from '../state/view-state';

/**
 * What empty blocks say: their spec's placeholder on an empty line, text's only where the caret is, and an open
 * block that holds no blocks yet its spec's hint, which a click fills with a first block. See `TBlockDefinition`.
 */
export function decorationsPlugin(registry: BlockRegistry): Plugin {
	return new Plugin({
		key: new PluginKey('kioku-kernel-decorations'),
		props: {
			decorations: (state) => {
				const items: Decoration[] = [];
				const head = state.selection.$head;
				state.doc.descendants((node, pos) => {
					if (node.type.name !== 'block') {
						return node.type.name === 'group';
					}
					const attrs = blockAttrs(node);
					const spec = registry.get(attrs.kind);
					const line = node.firstChild;
					if (spec != null && line?.type.name === 'line' && line.content.size === 0) {
						const text =
							typeof spec.placeholder === 'function'
								? spec.placeholder(attrs.data)
								: spec.placeholder;
						const isCaret = state.selection.empty && head.parent === line;
						if (text != null && (spec.id !== 'text' || isCaret)) {
							items.push(
								Decoration.node(pos + 1, pos + 1 + line.nodeSize, { 'data-placeholder': text })
							);
						}
					}
					if (
						spec?.emptyHint != null &&
						node.childCount === 1 &&
						line != null &&
						isOpen(state, pos)
					) {
						const hint = spec.emptyHint;
						items.push(
							Decoration.widget(
								pos + 1 + line.nodeSize,
								(view, getPos) => emptyHint(view, getPos, hint),
								{
									side: 1,
									key: `empty-${hint}`,
									ignoreSelection: true
								}
							)
						);
					}
					return true;
				});
				return DecorationSet.create(state.doc, items);
			}
		}
	});
}

function emptyHint(view: EditorView, getPos: () => number | undefined, text: string): HTMLElement {
	const element = document.createElement('div');
	element.className = 'kk-empty-hint';
	element.contentEditable = 'false';
	element.textContent = text;
	element.addEventListener('mousedown', (event) => {
		event.preventDefault();
		const at = getPos();
		if (at == null) {
			return;
		}
		// The widget sits after the block's line; the block starts before it
		const $at = view.state.doc.resolve(at);
		const holder = $at.before($at.depth);
		const tr = view.state.tr;
		const range = insertInto(tr, holder, [emptyBlock()], true);
		tr.setSelection(TextSelection.create(tr.doc, range.from + 2));
		view.dispatch(tr.scrollIntoView());
		view.focus();
	});
	return element;
}
