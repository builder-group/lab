import type { Node } from 'prosemirror-model';
import type { Transaction } from 'prosemirror-state';
import type { Mapping } from 'prosemirror-transform';
import type { TPlaced, TSpan } from '../markdown/ast';
import { AttrsStep } from './attrs-step';
import { byteLength, lineEndFrom, sliceBytes, spanText } from './bytes';
import { blockAttrs, lineAttrs, newLineKey, nodesByPos } from './schema';
import type { TPlan, TRowPlan } from './write';

/**
 * Applies a save's answer to the document without parsing the new text: every block and line sent takes its new
 * span from the answer's `blocks`, which mirror the edit tree. `doc` is the document the save was made from and
 * `mapping` maps it to the one `tr` starts from, as typing may have gone on meanwhile.
 *
 * A line keeps its key, so its pieces' origins stay valid, when its bytes were copied and it is as long as before;
 * a title's new place is found by its bytes on the block's first line. Any other line gets a new key, and its
 * pieces count as new. A block the text doesn't hold, an empty line at an end or one that `isPlain` says may be
 * written as plain text, loses its place. Returns the positions, in `tr.doc`, of blocks and lines that equal what was
 * saved.
 */
export function placeOutput(
	tr: Transaction,
	plans: readonly TPlan[],
	placed: readonly TPlaced[],
	doc: Node,
	mapping: Mapping,
	before: string,
	after: string,
	rev: number,
	isPlain: boolean
): number[] {
	const unchanged: number[] = [];
	const saved = nodesByPos(doc);
	const now = nodesByPos(tr.doc);
	const nodeIn = (nodes: Map<number, Node>, pos: number | null): Node | null =>
		pos != null ? (nodes.get(pos) ?? null) : null;
	// Every node's new attributes, set in one step once all are known; `tr.doc` stays the document they refer to
	const updates = new Map<number, Record<string, unknown>>();
	const place = (plan: TPlan, at: TPlaced | undefined): void => {
		if (at == null) {
			return;
		}
		const old = nodeIn(saved, plan.pos);
		if (old == null) {
			return;
		}
		const pos = mapNode(mapping, now, plan.pos, old.nodeSize, 'block');
		const node = nodeIn(now, pos);
		if (pos == null || node == null) {
			return;
		}
		const mapped = { pos };
		// A block holding one written as plain text doesn't equal its bytes
		if (node === old && !(isPlain && holdsUnplaced(at))) {
			unchanged.push(mapped.pos);
		}
		const attrs = blockAttrs(node);
		if (at.span == null) {
			updates.set(mapped.pos, { ...attrs, span: null, rev, read: null, attrsOrigin: null });
			if (node.firstChild?.type.name === 'line') {
				updates.set(mapped.pos + 1, { span: null, rev, key: newLineKey() });
			}
			return;
		}
		const shift = attrs.span != null ? at.span[0] - attrs.span[0] : 0;
		// A copied block's `{attrs}` sit on its first line, where nothing moves against the block's start
		const attrsOrigin =
			attrs.attrsOrigin != null && plan.isKeep
				? { ...attrs.attrsOrigin, span: shifted(attrs.attrsOrigin.span, shift) }
				: null;
		// The span holds the block as it was saved, so a block turned into another kind meanwhile, such as by the `/`
		// menu while the save was on its way, is still read as that kind and written in its new form next time
		const read = blockAttrs(old).kind;
		updates.set(mapped.pos, { ...attrs, span: at.span, rev, read, attrsOrigin });
		const children = at.children ?? [];
		let first = 0;
		const line = plan.line;
		const lineNode = node.firstChild;
		if (line != null && lineNode?.type.name === 'line') {
			const linePos = mapped.pos + 1;
			const oldLine = nodeIn(saved, line.pos);
			if (oldLine === lineNode) {
				unchanged.push(linePos);
			}
			const span = lineAttrs(lineNode).span;
			let next: TSpan | null = null;
			// An empty line that wasn't sent has a place when its block's attributes were written on it
			const isLead = line.place === 'none' && children.length > plan.children.length;
			if (line.place === 'child' || isLead) {
				next = children[0]?.span ?? null;
				first = 1;
			} else if (line.place === 'self') {
				next = at.span;
			} else if (line.place === 'title' && span != null) {
				next = titleSpan(span, shift, at.span, before, after, plan.isKeep);
			}
			// The pieces' origins are relative to the line's start, so they hold while the line's bytes are the same
			const isValid =
				line.isKept &&
				span != null &&
				next != null &&
				spanText(after, next) === spanText(before, span);
			updates.set(linePos, {
				span: next,
				rev,
				key: isValid ? lineAttrs(lineNode).key : newLineKey()
			});
		}
		if (plan.rows != null && node.firstChild?.type.name === 'table') {
			const block = { saved, now, node, pos: mapped.pos, savedPos: plan.pos, old, shift, mapping };
			placeRows(plan.rows, children, block, rev, {
				before,
				after,
				unchanged,
				updates
			});
		}
		plan.children.forEach((child, index) => place(child, children[first + index]));
	};
	plans.forEach((plan, index) => place(plan, placed[index]));
	if (updates.size > 0) {
		tr.step(new AttrsStep(updates));
	}
	return unchanged;
}

function holdsUnplaced(at: TPlaced): boolean {
	return at.children?.some((child) => child.span == null || holdsUnplaced(child)) === true;
}

function shifted(span: TSpan, by: number): TSpan {
	return [span[0] + by, span[1] + by];
}

/**
 * The new span of a line that isn't a block of its own, a title or a kept paragraph's line: moved with its block when
 * the block's bytes were copied, else found by its bytes on the block's new first line
 */
function titleSpan(
	span: TSpan,
	shift: number,
	block: TSpan,
	before: string,
	after: string,
	isKeep: boolean
): TSpan | null {
	const bytes = spanText(before, span);
	const moved = shifted(span, shift);
	if (isKeep && spanText(after, moved) === bytes) {
		return moved;
	}
	const lineEnd = lineEndFrom(after, block[0]);
	const end = lineEnd < 0 || lineEnd > block[1] ? block[1] : lineEnd;
	const firstLine = sliceBytes(after, block[0], end);
	const at = firstLine.indexOf(bytes);
	if (at < 0 || bytes === '') {
		return null;
	}
	const start = block[0] + byteLength(firstLine.slice(0, at));
	return [start, start + byteLength(bytes)];
}

/**
 * A table's rows and cells take their new spans, as updates for the save's `AttrsStep`: a written row's cells from
 * the answer, a copied row's moved with it. A cell keeps its key while its bytes are the same, like a line.
 */
function placeRows(
	plans: readonly TRowPlan[],
	placed: readonly TPlaced[],
	block: {
		saved: Map<number, Node>;
		now: Map<number, Node>;
		node: Node;
		pos: number;
		savedPos: number;
		old: Node | null;
		shift: number;
		mapping: Mapping;
	},
	rev: number,
	text: {
		before: string;
		after: string;
		unchanged: number[];
		updates: Map<number, Record<string, unknown>>;
	}
): void {
	const isSameBlock = block.node === block.old;
	plans.forEach((plan, index) => {
		const oldRow = block.saved.get(plan.pos) ?? null;
		const rowPos = isSameBlock
			? block.pos + (plan.pos - block.savedPos)
			: mapNode(block.mapping, block.now, plan.pos, oldRow?.nodeSize ?? 0, 'table_row');
		const row = rowPos != null ? (block.now.get(rowPos) ?? null) : null;
		const oldSpan = oldRow != null ? lineAttrs(oldRow).span : null;
		if (rowPos == null || row == null || oldRow == null || row.type.name !== 'table_row') {
			return;
		}
		const at = placed[index]?.span ?? (oldSpan != null ? shifted(oldSpan, block.shift) : null);
		if (at == null) {
			return;
		}
		if (row === oldRow) {
			text.unchanged.push(rowPos);
		}
		text.updates.set(rowPos, { span: at, rev });
		const cellSpans = placed[index]?.children;
		const rowShift = oldSpan != null ? at[0] - oldSpan[0] : 0;
		// Cells by their place in the row, which typing in a cell before them moves
		const positions: number[] = [];
		row.forEach((_cell, offset) => positions.push(rowPos + 1 + offset));
		plan.cells.forEach((cellPlan, cellIndex) => {
			const oldCell = block.saved.get(cellPlan.pos) ?? null;
			const cellPos = positions[cellIndex];
			const cell = cellPos != null ? (block.now.get(cellPos) ?? null) : null;
			if (oldCell == null || cellPos == null || cell == null) {
				return;
			}
			if (cell === oldCell) {
				text.unchanged.push(cellPos);
			}
			const span = lineAttrs(oldCell).span;
			const next =
				cellSpans != null && cellSpans.length > 0
					? (cellSpans[cellIndex]?.span ?? null)
					: span != null
						? shifted(span, rowShift)
						: null;
			const isValid =
				cellPlan.isKept &&
				span != null &&
				next != null &&
				spanText(text.after, next) === spanText(text.before, span);
			text.updates.set(cellPos, {
				span: next,
				rev,
				key: isValid ? lineAttrs(cell).key : newLineKey()
			});
		});
	});
}

/**
 * Where a node of `type` is after a change, `null` when it is gone: its start and end map separately and must still
 * bound one such node, as `mapBlock` checks for blocks. `nodes` are the changed document's, by `nodesByPos`.
 */
function mapNode(
	mapping: Mapping,
	nodes: Map<number, Node>,
	pos: number,
	size: number,
	type: string
): number | null {
	const from = mapping.map(pos, 1);
	const to = mapping.map(pos + size, -1);
	const node = nodes.get(from);
	return node != null && node.type.name === type && from + node.nodeSize === to ? from : null;
}
