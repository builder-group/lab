import type { Node, ResolvedPos } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { emptyBlock } from '../model/read';
import { blockAttrs } from '../model/schema';
import { insertInto } from '../ops/blocks';
import type { BlockRegistry } from '../spec/registry';
import { isCode } from '../spec/types';
import { isOpen } from '../state/view-state';

/**
 * What blocks show beyond their nodes:
 *
 * - Empty blocks say their spec's placeholder on an empty line, text's only where the caret is, and an open block
 *   that holds no blocks yet its spec's hint, which a click fills with a first block. See `TBlockDefinition`.
 * - A text line holding only a page link is Notion's link to page, a row that highlights and opens as a whole.
 * - A numbered list counts from its first item's number.
 * - A block with a preview of its source, such as math, shows the source while the caret is in it.
 */
export function decorationsPlugin(registry: BlockRegistry): Plugin {
	return new Plugin({
		key: new PluginKey('kioku-kernel-decorations'),
		props: {
			decorations: (state) => {
				const items: Decoration[] = [];
				const head = state.selection.$head;
				const editing = editingBlock(state.selection.$head);
				let before: string | null = null;
				state.doc.descendants((node, pos, parent, index) => {
					if (node.type.name !== 'block') {
						return node.type.name === 'group';
					}
					const attrs = blockAttrs(node);
					const spec = registry.get(attrs.kind);
					const line = node.firstChild;
					const previous = index > 0 ? parent?.child(index - 1) : null;
					before = previous != null ? blockAttrs(previous).kind : null;
					if (attrs.kind === 'numbered' && before !== 'numbered') {
						const start = typeof attrs.data['number'] === 'number' ? attrs.data['number'] : 1;
						items.push(
							Decoration.node(pos, pos + node.nodeSize, {
								style: `counter-set: kk-number ${String(start - 1)}`
							})
						);
					}
					if (spec?.view?.preview != null && isCode(spec) && editing === pos) {
						items.push(Decoration.node(pos, pos + node.nodeSize, { 'data-editing': 'true' }));
					}
					if (attrs.kind === 'text' && line != null && isLinkRow(line)) {
						items.push(
							Decoration.node(pos + 1, pos + 1 + line.nodeSize, { class: 'kioku-link-row' })
						);
					}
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

/** The position of the innermost block holding the caret */
function editingBlock($head: ResolvedPos): number | null {
	for (let depth = $head.depth; depth > 0; depth--) {
		if ($head.node(depth).type.name === 'block') {
			return $head.before(depth);
		}
	}
	return null;
}

/** Whether a line holds one page link and nothing but spaces besides */
function isLinkRow(line: Node): boolean {
	let links = 0;
	let isOther = false;
	line.forEach((child) => {
		if (child.type.name === 'wiki_link') {
			links++;
		} else if (!(child.isText && (child.text ?? '').trim() === '')) {
			isOther = true;
		}
	});
	return links === 1 && !isOther;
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
