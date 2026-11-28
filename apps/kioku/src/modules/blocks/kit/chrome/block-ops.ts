import { Fragment, type Node, type Schema } from '@milkdown/kit/prose/model';
import type { Transaction } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { nestingStart } from '../../registry';
import type { TBlockParts } from '../../types';

/*
 * ProseMirror edits on blocks as Notion sees them: a top-level block, a list item, or a block nested in a
 * callout, quote, toggle or list item after its first line. Which children are blocks comes from the block
 * registry's `nesting`, so these work for any block that registers.
 */

/** A block by its position before it */
export interface TBlock {
	pos: number;
	node: Node;
}

/** Sibling blocks from the position before the first to the position after the last */
export interface TBlockRange {
	from: number;
	to: number;
}

export function isList(node: Node | null | undefined): boolean {
	return node?.type.name === 'bullet_list' || node?.type.name === 'ordered_list';
}

/** Whether the child at `index` of `parent` is a block of its own */
export function isBlockUnit(parent: Node, index: number): boolean {
	const start = nestingStart(parent.type.name);
	return start != null && index >= start;
}

// MARK: - Finding blocks

/** The innermost block around a position, such as the caret's */
export function blockAround(doc: Node, pos: number): TBlock | null {
	const $pos = doc.resolve(pos);
	for (let depth = $pos.depth; depth > 0; depth--) {
		if (isBlockUnit($pos.node(depth - 1), $pos.index(depth - 1))) {
			return { pos: $pos.before(depth), node: $pos.node(depth) };
		}
	}
	const after = $pos.nodeAfter;
	if (after != null) {
		return { pos, node: after };
	}
	const before = $pos.nodeBefore;
	return before != null ? { pos: pos - before.nodeSize, node: before } : null;
}

/** The innermost block at a point on screen */
export function blockAtCoords(view: EditorView, left: number, top: number): TBlock | null {
	const hit = view.posAtCoords({ left, top });
	if (hit == null) {
		return null;
	}
	const { doc } = view.state;
	const node = hit.inside < 0 ? null : doc.nodeAt(hit.inside);
	if (node == null) {
		return blockAround(doc, hit.pos);
	}
	// A leaf block, such as a divider or an embed, has no positions inside to resolve
	if (node.isLeaf && node.isBlock) {
		const $inside = doc.resolve(hit.inside);
		return isBlockUnit($inside.parent, $inside.index())
			? { pos: hit.inside, node }
			: blockAround(doc, hit.inside);
	}
	return blockAround(doc, node.isInline ? hit.inside : hit.inside + 1);
}

/** The parent a block sits in */
export function parentOf(doc: Node, pos: number): Node {
	return doc.resolve(pos).parent;
}

export function blockRange(block: TBlock): TBlockRange {
	return { from: block.pos, to: block.pos + block.node.nodeSize };
}

/** The blocks of a range, top to bottom */
export function rangeBlocks(doc: Node, range: TBlockRange): TBlock[] {
	const blocks: TBlock[] = [];
	let pos = range.from;
	while (pos < range.to) {
		const node = doc.nodeAt(pos);
		if (node == null) {
			break;
		}
		blocks.push({ pos, node });
		pos += node.nodeSize;
	}
	return blocks;
}

/** The blocks a text selection spans, from the block of one end to the sibling holding the other */
export function selectionRange(doc: Node, from: number, to: number): TBlockRange | null {
	const $from = doc.resolve(from);
	const $to = doc.resolve(to);
	for (let depth = $from.sharedDepth(to) + 1; depth > 0; depth--) {
		if (depth > $from.depth || depth > $to.depth) {
			continue;
		}
		if (isBlockUnit($from.node(depth - 1), $from.index(depth - 1))) {
			return { from: $from.before(depth), to: $to.after(depth) };
		}
	}
	const block = blockAround(doc, from);
	return block != null ? blockRange(block) : null;
}

export function containsRange(outer: TBlockRange, inner: TBlockRange): boolean {
	return inner.from >= outer.from && inner.to <= outer.to;
}

/** A block's first line, nested blocks and text, `null` for blocks that aren't text, such as a divider */
export function blockParts(node: Node, schema: Schema): TBlockParts | null {
	const paragraph = schema.nodes['paragraph'];
	if (paragraph == null) {
		return null;
	}
	if (node.type.spec.code === true) {
		const lines = node.textContent
			.split('\n')
			.map((line) => paragraph.create(null, line !== '' ? schema.text(line) : null));
		const [first, ...rest] = lines;
		return { node, line: first?.content ?? Fragment.empty, body: rest, text: node.textContent };
	}
	if (node.isTextblock) {
		return { node, line: node.content, body: [], text: node.textContent };
	}
	const start = nestingStart(node.type.name);
	if (start == null || isList(node)) {
		return null;
	}
	const children: Node[] = [];
	node.forEach((child) => children.push(child));
	const first = start > 0 ? children[0] : undefined;
	const isLine = first?.isTextblock === true;
	return {
		node,
		line: isLine ? first.content : Fragment.empty,
		body: isLine ? children.slice(1) : children,
		text: children.map((child) => child.textContent).join('\n')
	};
}

// MARK: - Edits

/**
 * Removes blocks. A list left without items goes too, and a document left empty keeps one empty paragraph.
 * Returns the position where the blocks were.
 */
export function deleteBlocks(tr: Transaction, range: TBlockRange): number {
	const removal = removalRange(tr.doc, range);
	if (removal.from === 0 && removal.to === tr.doc.content.size) {
		const paragraph = tr.doc.type.schema.nodes['paragraph']?.create();
		tr.replaceWith(0, tr.doc.content.size, paragraph != null ? [paragraph] : []);
		return 0;
	}
	tr.delete(removal.from, removal.to);
	return removal.from;
}

/**
 * Moves blocks to `target`, a position between blocks, as one step for undo. Blocks change shape to fit where
 * they land: list items dropped outside a list become a list, and other blocks dropped into a list split it.
 * Returns where the blocks are now, or `null` when the target is inside them.
 */
export function moveBlocks(
	tr: Transaction,
	range: TBlockRange,
	target: number
): TBlockRange | null {
	if (target >= range.from && target <= range.to) {
		return null;
	}
	const blocks = rangeBlocks(tr.doc, range).map((b) => b.node);
	const removal = removalRange(tr.doc, range);
	tr.delete(removal.from, removal.to);
	return insertBlocks(tr, tr.mapping.map(target), blocks);
}

/** Copies blocks below themselves. Returns where the copies are. */
export function duplicateBlocks(tr: Transaction, range: TBlockRange): TBlockRange {
	const content = tr.doc.slice(range.from, range.to).content;
	tr.insert(range.to, content);
	return { from: range.to, to: range.to + content.size };
}

/** Moves blocks past their previous or next sibling. Returns where they are now, or `null` at the edge. */
export function shiftBlocks(
	tr: Transaction,
	range: TBlockRange,
	direction: -1 | 1
): TBlockRange | null {
	if (direction < 0) {
		const before = tr.doc.resolve(range.from).nodeBefore;
		return before == null ? null : moveBlocks(tr, range, range.from - before.nodeSize);
	}
	const after = tr.doc.resolve(range.to).nodeAfter;
	return after == null ? null : moveBlocks(tr, range, range.to + after.nodeSize);
}

/**
 * Replaces a block with the nodes Turn into built for it. A list item replaced by anything but an item of the
 * same list leaves its list, which splits around it. Returns where the new blocks are.
 */
export function replaceBlock(tr: Transaction, pos: number, nodes: Node[]): TBlockRange | null {
	const node = tr.doc.nodeAt(pos);
	const [first] = nodes;
	if (node == null || first == null) {
		return null;
	}
	const parent = tr.doc.resolve(pos).parent;
	const isSameList =
		nodes.length === 1 && first.type.name === 'list_item' && listTypeOf(first) === parent.type.name;
	if (isSameList) {
		tr.replaceWith(pos, pos + node.nodeSize, first);
		return { from: pos, to: pos + first.nodeSize };
	}
	tr.delete(pos, pos + node.nodeSize);
	return insertBlocks(tr, pos, nodes);
}

/**
 * Inserts blocks at a position between blocks, keeping what each block is: list items outside a list are
 * wrapped in lists, and other blocks dropped between list items split the list. Lists that end up next to a list
 * of the same type join it, as Notion's consecutive bullets are one list. Returns where the blocks are, as
 * sibling blocks.
 */
export function insertBlocks(tr: Transaction, pos: number, blocks: Node[]): TBlockRange {
	const schema = tr.doc.type.schema;
	const $pos = tr.doc.resolve(pos);
	const parent = $pos.parent;
	const listItem = schema.nodes['list_item'];
	if (isList(parent) && listItem != null) {
		if (blocks.every((b) => b.type === listItem)) {
			const items = blocks.map((b) => withListType(b, parent));
			tr.insert(pos, items);
			return { from: pos, to: pos + Fragment.from(items).size };
		}
		// Other blocks split the list and land between its halves
		const index = $pos.index();
		if (index === 0) {
			return insertBlocks(tr, $pos.before(), blocks);
		}
		if (index === parent.childCount) {
			return insertBlocks(tr, $pos.after(), blocks);
		}
		tr.split(pos);
		return insertBlocks(tr, pos + 1, blocks);
	}

	const nodes = wrapListItems(schema, blocks);
	tr.insert(pos, nodes);
	const size = Fragment.from(nodes).size;
	// A single list made from items is selected as those items
	const isOnlyItems = nodes.length === 1 && blocks.every((b) => b.type === listItem);
	const inserted = isOnlyItems
		? { from: pos + 1, to: pos + size - 1 }
		: { from: pos, to: pos + size };
	const steps = tr.mapping.maps.length;
	joinLists(tr, pos);
	joinLists(tr, tr.mapping.slice(steps).map(pos + size));
	const mapping = tr.mapping.slice(steps);
	return { from: mapping.map(inserted.from, 1), to: mapping.map(inserted.to, -1) };
}

/** A document of blocks on their own, with list items in their lists, to write them as Markdown */
export function blocksDoc(schema: Schema, blocks: Node[]): Node {
	return schema.topNodeType.create(null, wrapListItems(schema, blocks));
}

// MARK: - Helpers

/** The range to delete for blocks: their list too, when they are all of its items */
function removalRange(doc: Node, range: TBlockRange): TBlockRange {
	let { from, to } = range;
	for (;;) {
		const $from = doc.resolve(from);
		if ($from.depth === 0 || !isList($from.parent)) {
			return { from, to };
		}
		if (from !== $from.start() || to !== $from.end()) {
			return { from, to };
		}
		from = $from.before();
		to = $from.after();
	}
}

function joinLists(tr: Transaction, pos: number): void {
	const $pos = tr.doc.resolve(pos);
	const before = $pos.nodeBefore;
	const after = $pos.nodeAfter;
	if (before != null && after != null && isList(before) && before.type === after.type) {
		tr.join(pos);
	}
}

function listTypeOf(item: Node): string {
	return item.attrs['listType'] === 'ordered' ? 'ordered_list' : 'bullet_list';
}

function itemAttrs(list: Node): Record<string, unknown> {
	return { listType: list.type.name === 'ordered_list' ? 'ordered' : 'bullet' };
}

function withListType(item: Node, list: Node): Node {
	return item.type.create({ ...item.attrs, ...itemAttrs(list) }, item.content, item.marks);
}

/** Wraps each run of list items of one type in a list of that type */
function wrapListItems(schema: Schema, blocks: Node[]): Node[] {
	const out: Node[] = [];
	let run: Node[] = [];
	const flush = (): void => {
		const type = run[0] != null ? schema.nodes[listTypeOf(run[0])] : undefined;
		if (type != null) {
			out.push(type.create(null, run));
		}
		run = [];
	};
	for (const block of blocks) {
		if (block.type.name !== 'list_item') {
			flush();
			out.push(block);
		} else {
			if (run[0] != null && listTypeOf(run[0]) !== listTypeOf(block)) {
				flush();
			}
			run.push(block);
		}
	}
	flush();
	return out;
}
