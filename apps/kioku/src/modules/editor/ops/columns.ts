import type { Node } from 'prosemirror-model';
import type { Transaction } from 'prosemirror-state';
import { emptyBlock, emptyLine } from '../model/read';
import { blockAttrs, nodeType } from '../model/schema';
import type { BlockRegistry } from '../spec/registry';
import { parentBlock, rangeBlocks, removeRange, type TBlock, type TBlockRange } from './blocks';

/*
 * Notion's columns as blocks: a `columns` block holding a `column` block for each, each holding blocks. Dropping
 * blocks on another block's left or right edge puts them in a column beside it: beside its column when it is in one,
 * else the block and the dropped ones become two columns in its place. A column left empty goes, and columns left
 * with one column give their blocks back to the page.
 */

/** Where dropped blocks go beside another block, which a drag's vertical line shows */
export interface TBesideTarget {
	beside: number;
	side: 'left' | 'right';
}

/** Whether blocks dropped beside the block at `pos` can make or join columns there */
export function canDropBeside(doc: Node, pos: number, registry: BlockRegistry): boolean {
	const parent = parentBlock(doc, pos);
	return parent == null || layoutOf(parent.node, registry) === 'column';
}

/**
 * Moves, or with `isCopy` copies, runs of blocks into a new column beside the block at `target.beside`; answers the
 * blocks' range in their column, `null` when the target is one of them
 */
export function dropBeside(
	tr: Transaction,
	runs: readonly TBlockRange[],
	target: TBesideTarget,
	isCopy: boolean,
	registry: BlockRegistry
): TBlockRange | null {
	if (runs.some((run) => target.beside >= run.from && target.beside < run.to)) {
		return null;
	}
	const blocks = runs.flatMap((run) => rangeBlocks(tr.doc, run).map((b) => b.node));
	const steps = tr.steps.length;
	if (!isCopy) {
		for (const run of [...runs].sort((a, b) => b.from - a.from)) {
			removeRange(tr, run);
		}
	}
	const map = tr.mapping.slice(steps);
	const at = map.map(target.beside, 1);
	const block = tr.doc.nodeAt(at);
	if (block?.type.name !== 'block') {
		return null;
	}
	const holder = parentBlock(tr.doc, at);
	const isInColumn = holder != null && layoutOf(holder.node, registry) === 'column';
	const added = columnOf(blocks);
	let columnPos: number;
	if (isInColumn) {
		// Another column beside the target's own
		columnPos = target.side === 'left' ? holder.pos : holder.pos + holder.node.nodeSize;
		tr.insert(columnPos, added);
	} else {
		const own = columnOf([block]);
		const pair = target.side === 'left' ? [added, own] : [own, added];
		const line = emptyLine();
		tr.replaceWith(
			at,
			at + block.nodeSize,
			nodeType('block').create({ kind: 'columns', data: {} }, [
				line,
				nodeType('group').create(null, pair)
			])
		);
		// Past the row's start, its line and its group's start, then the column on the left
		const first = at + 1 + line.nodeSize + 1;
		columnPos = target.side === 'left' ? first : first + own.nodeSize;
	}
	const range = blocksInColumn(tr.doc, columnPos);
	const tidied = tr.steps.length;
	tidyColumns(tr, registry);
	if (range == null) {
		return null;
	}
	const after = tr.mapping.slice(tidied);
	return { from: after.map(range.from, 1), to: after.map(range.to, -1) };
}

/** A row of `count` columns, each holding an empty text line, as the `/` menu's 2 columns makes */
export function newColumns(count: number, registry: BlockRegistry): Node {
	const columns = Array.from({ length: Math.max(2, count) }, () =>
		columnOf([emptyBlock(registry.defaultBlock.id)])
	);
	return nodeType('block').create({ kind: 'columns', data: {} }, [
		emptyLine(),
		nodeType('group').create(null, columns)
	]);
}

/** A column holding `blocks` */
function columnOf(blocks: readonly Node[]): Node {
	return nodeType('block').create({ kind: 'column', data: {} }, [
		emptyLine(),
		nodeType('group').create(null, blocks)
	]);
}

/** The range of the blocks a column at `pos` holds */
function blocksInColumn(doc: Node, pos: number): TBlockRange | null {
	const column = doc.nodeAt(pos);
	const group = column?.lastChild;
	if (column == null || group?.type.name !== 'group') {
		return null;
	}
	const from = pos + 1 + (column.firstChild?.nodeSize ?? 0) + 1;
	return { from, to: from + group.content.size };
}

/**
 * Removes columns that hold no blocks, and unwraps columns blocks left with one column or none, bottom up so earlier
 * positions stay. Run after any move, as dragging a column's last block out of it leaves it empty.
 */
export function tidyColumns(tr: Transaction, registry: BlockRegistry): void {
	const rows: TBlock[] = [];
	tr.doc.descendants((node, pos) => {
		if (node.type.name === 'block' && layoutOf(node, registry) === 'columns') {
			rows.push({ pos, node });
		}
		return true;
	});
	for (const row of rows.reverse()) {
		const node = tr.doc.nodeAt(row.pos);
		const group = node?.lastChild;
		if (node == null || group?.type.name !== 'group') {
			continue;
		}
		const groupPos = row.pos + 1 + (node.firstChild?.nodeSize ?? 0);
		const kept: Node[] = [];
		group.forEach((child) => {
			const isColumn = layoutOf(child, registry) === 'column';
			const hasBlocks = child.lastChild?.type.name === 'group' && child.lastChild.childCount > 0;
			if (!isColumn || hasBlocks) {
				kept.push(child);
			}
		});
		if (kept.length > 1) {
			if (kept.length !== group.childCount) {
				tr.replaceWith(groupPos + 1, groupPos + group.nodeSize - 1, kept);
			}
			continue;
		}
		// One column or none left: its blocks take the row's place
		const only = kept[0];
		const inner: Node[] = [];
		if (only != null && layoutOf(only, registry) === 'column') {
			only.lastChild?.forEach((child) => inner.push(child));
		} else if (only != null) {
			inner.push(only);
		}
		if (inner.length > 0) {
			tr.replaceWith(row.pos, row.pos + node.nodeSize, inner);
		} else {
			tr.delete(row.pos, row.pos + node.nodeSize);
		}
	}
}

function layoutOf(block: Node, registry: BlockRegistry): 'columns' | 'column' | null {
	return registry.get(blockAttrs(block).kind)?.traits?.layout ?? null;
}
