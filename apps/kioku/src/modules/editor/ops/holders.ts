import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import { blockAttrs } from '../model/schema';
import type { BlockRegistry } from '../spec/registry';
import { holdsBlocks } from '../spec/types';
import { groupOf, liftChildren } from './blocks';
import { changedRanges } from './changed-ranges';

/**
 * Keeps nested blocks under blocks that can hold them, whatever put them elsewhere, as deleting from a text line into
 * a toggle's title does: they move out, right after the block, as no Markdown form holds them.
 */
export function holdersPlugin(registry: BlockRegistry): Plugin {
	return new Plugin({
		key: new PluginKey('kioku-kernel-holders'),
		appendTransaction: (transactions, _before, state) =>
			transactions.some((tr) => tr.docChanged)
				? liftStray(state, changedRanges(transactions), registry)
				: null
	});
}

function liftStray(
	state: EditorState,
	ranges: readonly [number, number][],
	registry: BlockRegistry
): Transaction | null {
	const strays = new Set<number>();
	const size = state.doc.content.size;
	for (const [from, to] of ranges) {
		state.doc.nodesBetween(Math.max(0, from - 1), Math.min(size, to + 1), (node, pos) => {
			if (node.type.name === 'block') {
				// A block of a kind this version doesn't know is kept as it is
				const spec = registry.get(blockAttrs(node).kind);
				if (groupOf({ pos, node }) != null && spec != null && !holdsBlocks(spec)) {
					strays.add(pos);
				}
				return true;
			}
			return node.type.name === 'group';
		});
	}
	if (strays.size === 0) {
		return null;
	}
	const tr = state.tr;
	// From the last, so the positions before it hold
	for (const pos of [...strays].sort((a, b) => b - a)) {
		liftChildren(tr, pos);
	}
	return tr;
}
