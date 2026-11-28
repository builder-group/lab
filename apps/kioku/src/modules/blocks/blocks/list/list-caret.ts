import { nodeViewCtx, SchemaReady } from '@milkdown/kit/core';
import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import type { Transaction } from '@milkdown/kit/prose/state';
import type { EditorView, NodeViewConstructor } from '@milkdown/kit/prose/view';

/**
 * Keeps the caret where typing put it in a new list item.
 *
 * Crepe's list item view puts back, one frame after an item renders, the selection it saw then, to place the caret
 * in a new item. Typing fast into a new item, from the `- ` shortcut or the / menu, lands characters before that
 * frame, and the old selection moves the caret back to the item's start. Kioku's own edits place the caret in the
 * items they make, and the item's content is in the page before ProseMirror draws the selection, so the view
 * gets an editor whose dispatch drops selection-only transactions. Its only other dispatch, ticking a to-do,
 * changes the document and passes.
 *
 * Note: runs after Crepe's list item view registered, as both wait for the schema and Crepe's features are
 * added to the editor before Kioku's blocks.
 */
export const keepListCaret: MilkdownPlugin = (ctx) => async () => {
	await ctx.wait(SchemaReady);
	ctx.update(nodeViewCtx, (views) =>
		views.map(([id, create]) => [id, id === 'list_item' ? keepingCaret(create) : create])
	);
};

function keepingCaret(create: NodeViewConstructor): NodeViewConstructor {
	return (node, view, ...rest) => create(node, withoutSelectionDispatch(view), ...rest);
}

// One per editor, since Crepe batches its selections by the editor it is given
const editors = new WeakMap<EditorView, EditorView>();

function withoutSelectionDispatch(view: EditorView): EditorView {
	let editor = editors.get(view);
	if (editor == null) {
		const dispatch = (tr: Transaction): void => {
			if (tr.docChanged || !tr.selectionSet) {
				view.dispatch(tr);
			}
		};
		editor = new Proxy(view, {
			get: (target, key) => {
				if (key === 'dispatch') {
					return dispatch;
				}
				const value: unknown = Reflect.get(target, key, target);
				return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
			}
		});
		editors.set(view, editor);
	}
	return editor;
}
