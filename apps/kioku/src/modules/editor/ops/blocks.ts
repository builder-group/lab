import { Fragment, type Node } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import { emptyLine } from '../model/read';
import { blockAttrs, nodeType, schema } from '../model/schema';
import type { TBlockHost } from '../spec/host';
import { fenceWritten } from '../spec/identity';
import {
	colorAttrs,
	nativeOf,
	shownColors,
	withDefaults,
	type BlockRegistry
} from '../spec/registry';
import {
	hasLine,
	holdsBlocks,
	isCode,
	type TBlockAttrs,
	type TBlockDefinition
} from '../spec/types';
import { newTable } from './table';

/*
 * Block operations on the kernel's document, as keys, menus and drag and drop call them. A block is a `block` node
 * at any depth; a range is sibling blocks, from the position before the first to the position after the last. Every
 * container works the same, so nesting under a list item, a toggle, a callout or a quote is one code path. Which
 * blocks may hold blocks comes from their specs.
 */

/** A block by the position before it */
export interface TBlock {
	pos: number;
	node: Node;
}

/** Sibling blocks, from the position before the first to the position after the last */
export interface TBlockRange {
	from: number;
	to: number;
}

// MARK: - Finding blocks

/** The innermost block around a position, such as the caret's */
export function blockAround(doc: Node, pos: number): TBlock | null {
	const $pos = doc.resolve(Math.min(pos, doc.content.size));
	for (let depth = $pos.depth; depth > 0; depth--) {
		const node = $pos.node(depth);
		if (node.type.name === 'block') {
			return { pos: $pos.before(depth), node };
		}
	}
	// Right before a block, as a node selection of it resolves
	const after = $pos.nodeAfter;
	return after?.type.name === 'block' ? { pos: $pos.pos, node: after } : null;
}

/** The block starting at a position, `null` at any other position */
export function blockAt(doc: Node, pos: number): TBlock | null {
	const node = doc.nodeAt(pos);
	return node != null && node.type.name === 'block' ? { pos, node } : null;
}

export function blockRange(block: TBlock): TBlockRange {
	return { from: block.pos, to: block.pos + block.node.nodeSize };
}

export function rangeBlocks(doc: Node, range: TBlockRange): TBlock[] {
	const out: TBlock[] = [];
	let pos = range.from;
	while (pos < range.to) {
		const node = doc.nodeAt(pos);
		if (node == null || node.type.name !== 'block') {
			break;
		}
		out.push({ pos, node });
		pos += node.nodeSize;
	}
	return out;
}

export function containsRange(outer: TBlockRange, inner: TBlockRange): boolean {
	return outer.from <= inner.from && outer.to >= inner.to;
}

/** The block's nested blocks, and the position before the group holding them */
export function groupOf(block: TBlock): { pos: number; node: Node } | null {
	if (block.node.childCount < 2) {
		return null;
	}
	return { pos: block.pos + 1 + block.node.child(0).nodeSize, node: block.node.child(1) };
}

/** The block holding a block, `null` at the top level */
export function parentBlock(doc: Node, pos: number): TBlock | null {
	const $pos = doc.resolve(pos);
	// A block's parent is a group (or the doc); the group's parent is the holding block
	if ($pos.depth < 2) {
		return null;
	}
	return { pos: $pos.before($pos.depth - 1), node: $pos.node($pos.depth - 1) };
}

/** The sibling ranges of the blocks a text selection touches, at the depth where they are siblings */
export function selectionRange(doc: Node, from: number, to: number): TBlockRange | null {
	const a = blockAround(doc, from);
	const b = blockAround(doc, to);
	if (a == null || b == null) {
		return null;
	}
	let first: TBlock | null = a;
	let last: TBlock | null = b;
	// Lift the deeper one until both share a parent
	while (
		first != null &&
		last != null &&
		doc.resolve(first.pos).parent !== doc.resolve(last.pos).parent
	) {
		const depthA = doc.resolve(first.pos).depth;
		const depthB = doc.resolve(last.pos).depth;
		if (depthA >= depthB) {
			first = parentBlock(doc, first.pos);
		}
		if (depthB >= depthA) {
			last = parentBlock(doc, last.pos);
		}
	}
	if (first == null || last == null) {
		return null;
	}
	return { from: first.pos, to: last.pos + last.node.nodeSize };
}

/** The position of the line's start inside a block, `null` for a block without a line */
export function lineStart(block: TBlock): number | null {
	return block.node.firstChild?.isTextblock === true ? block.pos + 2 : null;
}

export function lineEnd(block: TBlock): number | null {
	const first = block.node.firstChild;
	return first?.isTextblock === true ? block.pos + 1 + first.nodeSize - 1 : null;
}

// MARK: - Making blocks

/** A new block of `spec` with `line` as its text, a new key for its line's origins */
export function newBlock(spec: TBlockDefinition, attrs: TBlockAttrs = {}, line?: Fragment): Node {
	const data = withDefaults(spec, attrs);
	if (typeof spec.content === 'object' && 'table' in spec.content) {
		const { columns, rows } = spec.content.table;
		return nodeType('block').create({ kind: spec.id, data }, newTable(columns, rows));
	}
	if (isCode(spec)) {
		const initial =
			typeof spec.content === 'object' && 'code' in spec.content ? spec.content.initial : '';
		const text = line?.textBetween(0, line.size, '\n', ' ') || (initial ?? '');
		return nodeType('block').create(
			{ kind: spec.id, data },
			nodeType('code_text').create(null, text !== '' ? schema.text(text) : null)
		);
	}
	if (!hasLine(spec)) {
		return nodeType('block').create({ kind: spec.id, data }, nodeType('atom').create());
	}
	const first = emptyLine().copy(line ?? Fragment.empty);
	return nodeType('block').create(
		{
			kind: spec.id,
			data,
			lineFrom: 'native' in spec.markdown && spec.markdown.native === 'callout' ? 'child' : null
		},
		first
	);
}

/**
 * A new block of `spec`, a block whose line never shows such as a synced block, holding `blocks` under its empty line
 */
export function newHolding(spec: TBlockDefinition, blocks: readonly Node[]): Node {
	return nodeType('block').create({ kind: spec.id, data: withDefaults(spec) }, [
		emptyLine(),
		nodeType('group').create(null, blocks)
	]);
}

/**
 * A new block of the fenced `spec`, such as a bookmark, made from the web address `url`: its settings are `url:`,
 * written by the format's writer
 */
export async function blockFromUrl(
	spec: TBlockDefinition,
	url: string,
	settings: TBlockHost['settings']
): Promise<Node> {
	const fence = fenceWritten(spec, null);
	if (fence == null) {
		throw new Error(`A ${spec.id} isn't made from a link`);
	}
	const body = await settings.write(fence.name, '', { url });
	const made = newBlock(spec);
	return made.copy(made.content.replaceChild(0, nodeType('atom').create({ text: body })));
}

/** A new empty block like the one at the caret makes on Enter: another item of a list, text after anything else */
export function nextKind(
	registry: BlockRegistry,
	kind: string
): { spec: TBlockDefinition; attrs: TBlockAttrs } {
	const spec = registry.get(kind);
	const isItem = spec != null && 'native' in spec.markdown && spec.markdown.native === 'item';
	return isItem ? { spec, attrs: {} } : { spec: registry.defaultBlock, attrs: {} };
}

/** Flips the attribute a block's `check` trait names, as a to-do's box does; `false` for a block without one */
export function flipCheck(tr: Transaction, block: TBlock, registry: BlockRegistry): boolean {
	const attrs = blockAttrs(block.node);
	const check = registry.get(attrs.kind)?.traits?.check;
	if (check == null) {
		return false;
	}
	tr.setNodeMarkup(block.pos, undefined, {
		...attrs,
		data: { ...attrs.data, [check]: attrs.data[check] !== true }
	});
	return true;
}

// MARK: - Moving blocks

/** Removes the range, and its group when it held nothing else, or the page's last blocks for an empty line */
export function removeRange(tr: Transaction, range: TBlockRange): number {
	const $from = tr.doc.resolve(range.from);
	const parent = $from.parent;
	const isAll = range.from === $from.start() && range.to === $from.end();
	if (isAll && parent.type.name === 'group') {
		const at = $from.before();
		tr.delete(at, $from.after());
		return at;
	}
	if (isAll && parent.type.name === 'doc') {
		tr.replaceWith(range.from, range.to, nodeType('block').create(null, emptyLine()));
		return range.from;
	}
	tr.delete(range.from, range.to);
	return range.from;
}

/** Puts blocks into `holder`, first or last among its blocks, making its group when it has none */
export function insertInto(
	tr: Transaction,
	holderPos: number,
	blocks: readonly Node[],
	isFirst: boolean
): TBlockRange {
	const holder = tr.doc.nodeAt(holderPos);
	const size = blocks.reduce((sum, b) => sum + b.nodeSize, 0);
	if (holder == null) {
		return { from: holderPos, to: holderPos };
	}
	const group = groupOf({ pos: holderPos, node: holder });
	if (group != null) {
		const at = isFirst ? group.pos + 1 : group.pos + group.node.nodeSize - 1;
		tr.insert(at, blocks);
		return { from: at, to: at + size };
	}
	const at = holderPos + holder.nodeSize - 1;
	tr.insert(at, nodeType('group').create(null, blocks));
	return { from: at + 1, to: at + 1 + size };
}

/** Where blocks go: before the block at a position, or into a holder as its first or last blocks */
export type TDropTarget =
	{ before: number } | { after: number } | { into: number; isFirst: boolean };

/** Moves a range to a target, keeping each block's node so its bytes travel with it; `null` when it can't */
export function moveRange(
	tr: Transaction,
	range: TBlockRange,
	target: TDropTarget
): TBlockRange | null {
	const blocks = rangeBlocks(tr.doc, range).map((b) => b.node);
	const anchor =
		'before' in target ? target.before : 'after' in target ? target.after : target.into;
	if (anchor >= range.from && anchor < range.to) {
		return null;
	}
	const steps = tr.steps.length;
	const holderSize = 'into' in target ? (tr.doc.nodeAt(target.into)?.nodeSize ?? 0) : 0;
	removeRange(tr, range);
	const map = tr.mapping.slice(steps);
	if ('into' in target) {
		const holder = mapBlock(map, tr.doc, target.into, holderSize);
		return holder != null ? insertInto(tr, holder, blocks, target.isFirst) : null;
	}
	const at = 'before' in target ? map.map(target.before, -1) : map.map(target.after, 1);
	const size = blocks.reduce((sum, b) => sum + b.nodeSize, 0);
	tr.insert(at, blocks);
	return { from: at, to: at + size };
}

/**
 * Moves runs of blocks, as a drag of a selection of several runs drops them, together at a target in their order;
 * `null` when the target is inside one of them
 */
export function moveRuns(
	tr: Transaction,
	runs: readonly TBlockRange[],
	target: TDropTarget
): TBlockRange | null {
	const only = runs.length === 1 ? runs[0] : undefined;
	if (only != null) {
		return moveRange(tr, only, target);
	}
	const anchor =
		'before' in target ? target.before : 'after' in target ? target.after : target.into;
	if (runs.some((run) => anchor >= run.from && anchor < run.to)) {
		return null;
	}
	const blocks = runs.flatMap((run) => rangeBlocks(tr.doc, run).map((b) => b.node));
	const steps = tr.steps.length;
	const holderSize = 'into' in target ? (tr.doc.nodeAt(target.into)?.nodeSize ?? 0) : 0;
	// Bottom up, so the runs above keep their positions
	for (const run of [...runs].sort((a, b) => b.from - a.from)) {
		removeRange(tr, run);
	}
	const map = tr.mapping.slice(steps);
	if ('into' in target) {
		const holder = mapBlock(map, tr.doc, target.into, holderSize);
		return holder != null ? insertInto(tr, holder, blocks, target.isFirst) : null;
	}
	const at = 'before' in target ? map.map(target.before, -1) : map.map(target.after, 1);
	tr.insert(at, blocks);
	return { from: at, to: at + blocks.reduce((sum, b) => sum + b.nodeSize, 0) };
}

/** Copies of runs' blocks at a target, as Option+drag drops them; the runs stay */
export function copyRuns(
	tr: Transaction,
	runs: readonly TBlockRange[],
	target: TDropTarget
): TBlockRange | null {
	const blocks = runs.flatMap((run) => rangeBlocks(tr.doc, run).map((b) => b.node));
	return insertAt(tr, target, blocks);
}

/** New blocks at a target, as a drop of files puts them where its line shows */
export function insertAt(
	tr: Transaction,
	target: TDropTarget,
	blocks: readonly Node[]
): TBlockRange {
	if ('into' in target) {
		return insertInto(tr, target.into, blocks, target.isFirst);
	}
	const at = 'before' in target ? target.before : target.after;
	const size = blocks.reduce((sum, b) => sum + b.nodeSize, 0);
	tr.insert(at, blocks);
	return { from: at, to: at + size };
}

/** Tab: into the block above as its last blocks, when that block holds blocks */
export function indent(
	tr: Transaction,
	range: TBlockRange,
	registry: BlockRegistry
): TBlockRange | null {
	const before = tr.doc.resolve(range.from).nodeBefore;
	if (
		before == null ||
		before.type.name !== 'block' ||
		!holdsBlocks(registry.get(blockAttrs(before).kind))
	) {
		return null;
	}
	return moveRange(tr, range, { into: range.from - before.nodeSize, isFirst: false });
}

/**
 * Shift+Tab: out of the block holding them, right after it. With `registry`, the blocks after them in that block
 * become the last lifted block's nested blocks when it can hold them, so the order on screen stays, as in Notion;
 * text and headings can't, so those blocks stay where they are.
 */
export function outdent(
	tr: Transaction,
	range: TBlockRange,
	registry?: BlockRegistry
): TBlockRange | null {
	const parent = parentBlock(tr.doc, range.from);
	if (parent == null) {
		return null;
	}
	let lifted = range;
	const groupEnd = tr.doc.resolve(range.to).end();
	const last = rangeBlocks(tr.doc, range).at(-1);
	if (
		registry != null &&
		last != null &&
		range.to < groupEnd &&
		holdsBlocks(registry.get(blockAttrs(last.node).kind))
	) {
		const inner = moveRange(
			tr,
			{ from: range.to, to: groupEnd },
			{ into: last.pos, isFirst: false }
		);
		const grown = tr.doc.nodeAt(last.pos);
		if (inner != null && grown != null) {
			lifted = { from: range.from, to: last.pos + grown.nodeSize };
		}
	}
	const holder = tr.doc.nodeAt(parent.pos);
	return holder != null ? moveRange(tr, lifted, { after: parent.pos + holder.nodeSize }) : null;
}

/** ⌘⇧↑ and ⌘⇧↓: past the sibling above or below, or out of the parent at its edge */
export function shiftRange(
	tr: Transaction,
	range: TBlockRange,
	direction: -1 | 1
): TBlockRange | null {
	const $from = tr.doc.resolve(range.from);
	const $to = tr.doc.resolve(range.to);
	if (direction < 0) {
		const before = $from.nodeBefore;
		if (before != null) {
			return moveRange(tr, range, { before: range.from - before.nodeSize });
		}
		const parent = parentBlock(tr.doc, range.from);
		return parent != null ? moveRange(tr, range, { before: parent.pos }) : null;
	}
	const after = $to.nodeAfter;
	if (after != null) {
		return moveRange(tr, range, { after: range.to + after.nodeSize });
	}
	const parent = parentBlock(tr.doc, range.from);
	return parent != null ? moveRange(tr, range, { after: parent.pos + parent.node.nodeSize }) : null;
}

/** ⌘D: copies of the blocks right after them */
export function duplicateRange(tr: Transaction, range: TBlockRange): TBlockRange {
	const blocks = rangeBlocks(tr.doc, range).map((b) => b.node);
	tr.insert(range.to, blocks);
	return { from: range.to, to: range.to + (range.to - range.from) };
}

/** Moves a block's nested blocks out, right after it, as when it turns into a block that can't hold them */
function liftChildren(tr: Transaction, pos: number): void {
	const node = tr.doc.nodeAt(pos);
	const group = node != null ? groupOf({ pos, node }) : null;
	if (node == null || group == null) {
		return;
	}
	const children = group.node.content;
	tr.delete(group.pos, group.pos + group.node.nodeSize);
	tr.insert(pos + node.nodeSize - group.node.nodeSize, children);
}

/**
 * Turns a block into another kind, keeping its text, colors and nested blocks; nested blocks a kind can't hold
 * follow it as its siblings. Returns `false` when the block has no text to turn, such as a divider.
 */
export function turnInto(
	tr: Transaction,
	pos: number,
	spec: TBlockDefinition,
	attrs: TBlockAttrs,
	registry: BlockRegistry
): boolean {
	const node = tr.doc.nodeAt(pos);
	if (node == null || node.type.name !== 'block') {
		return false;
	}
	const current = blockAttrs(node);
	const from = registry.get(current.kind);
	const first = node.firstChild;
	if (
		from == null ||
		first == null ||
		first.type.name === 'atom' ||
		!(hasLine(spec) || isCode(spec))
	) {
		return false;
	}
	// Colors given in the file carry over as they show, so a callout without a fill stays one; a block without any
	// takes the new one's own, so text turns into a gray callout and a gray callout into plain text
	const isColored = current.data['color'] != null || current.data['background'] != null;
	const colors =
		spec.colors === true && from.colors === true && isColored
			? colorAttrs(spec, shownColors(from, current.data))
			: {};
	const data = withDefaults(spec, { ...colors, ...attrs });
	const isCallout = 'native' in spec.markdown && spec.markdown.native === 'callout';
	const lineFrom = isCallout
		? current.lineFrom === 'title' && from.id === spec.id
			? 'title'
			: 'child'
		: current.lineFrom;
	if (!holdsBlocks(spec)) {
		liftChildren(tr, pos);
	}
	const lifted = tr.doc.nodeAt(pos);
	const liftedFirst = lifted?.firstChild;
	if (lifted == null || liftedFirst == null) {
		return false;
	}
	const isLineNow = first.type.name === 'line';
	if (isCode(spec) === !isLineNow) {
		// Same content: only the kind and attributes change, so the line and its pieces stay as they were
		tr.setNodeMarkup(pos, undefined, { ...current, kind: spec.id, data, lineFrom, form: {} });
		if (isOneLine(spec, lineFrom)) {
			joinBreaks(tr, pos + 1, liftedFirst);
		}
		return true;
	}
	const code = liftedFirst.textContent;
	const text = !isCode(spec) && isOneLine(spec, lineFrom) ? code.replace(/\s*\n\s*/g, ' ') : code;
	const content = isCode(spec)
		? nodeType('code_text').create(null, text !== '' ? schema.text(text) : null)
		: emptyLine().copy(text !== '' ? Fragment.from(schema.text(text)) : Fragment.empty);
	tr.replaceWith(pos + 1, pos + 1 + liftedFirst.nodeSize, content);
	tr.setNodeMarkup(pos, undefined, { ...current, kind: spec.id, data, lineFrom, form: {} });
	return true;
}

/**
 * Whether the block's line is written on one line: a heading's, or a title's, as a toggle's or a callout's. Line
 * breaks there would be written as spaces, so turning into it makes them spaces.
 */
function isOneLine(spec: TBlockDefinition, lineFrom: string | null): boolean {
	const native = nativeOf(spec);
	return (
		native === 'heading' || native === 'directive' || (native === 'callout' && lineFrom === 'title')
	);
}

/** Replaces the line breaks in the line at `pos` with spaces */
function joinBreaks(tr: Transaction, pos: number, line: Node): void {
	const breaks: { at: number; node: Node }[] = [];
	line.forEach((child, offset) => {
		if (child.type.name === 'hard_break' || child.type.name === 'soft_break') {
			breaks.push({ at: pos + 1 + offset, node: child });
		}
	});
	for (const { at, node } of breaks.reverse()) {
		tr.replaceWith(at, at + node.nodeSize, schema.text(' ', node.marks));
	}
}

/** The blocks of the state's selection, or the caret's block */
export function caretRange(state: EditorState): TBlockRange | null {
	const { selection, doc } = state;
	if (!selection.empty) {
		return selectionRange(doc, selection.from, selection.to);
	}
	const block = blockAround(doc, selection.from);
	return block != null ? blockRange(block) : null;
}

/**
 * Where a block is after a change, `null` when it is gone. Its start and end map separately and must still bound one
 * block: ProseMirror reports the start of a block whose attributes changed as deleted, so `deleted` can't tell.
 */
export function mapBlock(mapping: TMappable, doc: Node, pos: number, size: number): number | null {
	const from = mapping.map(pos, 1);
	const to = mapping.map(pos + size, -1);
	const node = doc.nodeAt(from);
	return node != null && node.type.name === 'block' && from + node.nodeSize === to ? from : null;
}

interface TMappable {
	map: (pos: number, assoc?: number) => number;
}
