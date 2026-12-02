import type { Node } from 'prosemirror-model';
import { Plugin, PluginKey } from 'prosemirror-state';
import { DecorationSet, type Decoration } from 'prosemirror-view';
import { shown } from '../model/shown';

/**
 * A page part's changes against `before`, for review: `mark` compares the two documents as they show, and its
 * decorations stay on the document. The part is read-only, so they are made again only if the document changes.
 */
export function changesPlugin(
	before: Node,
	mark: (before: Node, after: Node) => Decoration[]
): Plugin<DecorationSet> {
	const plainBefore = shown(before);
	const decorate = (doc: Node): DecorationSet =>
		DecorationSet.create(doc, mark(plainBefore, shown(doc)));
	const key = new PluginKey<DecorationSet>('kioku-kernel-changes');
	return new Plugin<DecorationSet>({
		key,
		state: {
			init: (_config, state) => decorate(state.doc),
			apply: (tr, set) => (tr.docChanged ? decorate(tr.doc) : set)
		},
		props: { decorations: (state) => key.getState(state) }
	});
}
