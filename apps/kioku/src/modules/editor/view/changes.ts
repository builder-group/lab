import { Fragment, type Mark, type Node } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { DecorationSet, type Decoration } from '@milkdown/kit/prose/view';
import { blockAttrs } from '../model/schema';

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

/**
 * A document as it shows, with the same positions: blocks keep their kind and attributes but none of the spans and
 * origins that tie them to the file, which differ between two readings of the same text
 */
export function shown(node: Node): Node {
	if (node.isText) {
		const marks = node.marks.filter((m: Mark) => m.type.name !== 'origin');
		return marks.length === node.marks.length ? node : node.mark(marks);
	}
	const content: Node[] = [];
	node.forEach((child) => content.push(shown(child)));
	const name = node.type.name;
	const attrs =
		name === 'block'
			? { kind: blockAttrs(node).kind, data: blockAttrs(node).data, extra: blockAttrs(node).extra }
			: name === 'line' || name === 'table_row' || name === 'table_cell'
				? null
				: node.attrs;
	return node.type.create(attrs, Fragment.fromArray(content), node.marks);
}
