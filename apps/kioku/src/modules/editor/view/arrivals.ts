import type { Node } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, type Transaction } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';

/**
 * Blocks an outside change just brought, such as an agent's edit, tinted for a moment where they stand, fading out
 * like Notion's quiet marks; the review shows who made them. A change of more than `MAX_BLOCKS` blocks, such as a
 * page rewritten whole or pulled, isn't tinted, since it would light up the page.
 */
export function arrivalsPlugin(): Plugin<DecorationSet> {
	return new Plugin<DecorationSet>({
		key: KEY,
		state: {
			init: () => DecorationSet.empty,
			apply: (tr, set) => {
				const meta = tr.getMeta(KEY) as TArrivalsMeta | undefined;
				if (meta === 'clear') {
					return DecorationSet.empty;
				}
				if (meta != null) {
					return DecorationSet.create(
						tr.doc,
						meta.map(({ pos, size }) => Decoration.node(pos, pos + size, { class: 'kk-arrived' }))
					);
				}
				return tr.docChanged ? set.map(tr.mapping, tr.doc) : set;
			}
		},
		props: { decorations: (state) => KEY.getState(state) },
		view: () => {
			let timer = 0;
			let last: DecorationSet | undefined;
			return {
				update: (view) => {
					const set = KEY.getState(view.state);
					if (set === last) {
						return;
					}
					last = set;
					window.clearTimeout(timer);
					if (set != null && set !== DecorationSet.empty) {
						timer = window.setTimeout(
							() => view.dispatch(view.state.tr.setMeta(KEY, 'clear')),
							FADE_MS
						);
					}
				},
				destroy: () => window.clearTimeout(timer)
			};
		}
	});
}

/** Marks the top-level blocks of `tr.doc` that are among `nodes`, as an outside change just put them in */
export function markArrived(tr: Transaction, nodes: ReadonlySet<Node>): void {
	if (nodes.size === 0 || nodes.size > MAX_BLOCKS) {
		return;
	}
	const arrived: { pos: number; size: number }[] = [];
	tr.doc.forEach((node, pos) => {
		if (nodes.has(node)) {
			arrived.push({ pos, size: node.nodeSize });
		}
	});
	tr.setMeta(KEY, arrived);
}

type TArrivalsMeta = { pos: number; size: number }[] | 'clear';

const KEY = new PluginKey<DecorationSet>('kioku-kernel-arrivals');

// The tint's animation in kernel.css runs as long
const FADE_MS = 1600;

const MAX_BLOCKS = 12;
