import type { Node } from '@milkdown/kit/prose/model';
import type { Transaction } from '@milkdown/kit/prose/state';
import type { Mapping } from '@milkdown/kit/prose/transform';
import type { TPlaced, TSpan } from '../markdown/ast';
import { mapBlock } from '../ops/blocks';
import { blockAttrs, lineAttrs, newLineKey } from './schema';
import type { TPlan, TRowPlan } from './write';

/**
 * Applies a save's answer to the document without parsing the new text: every block and line sent takes its new
 * span from the answer's `blocks`, which mirror the edit tree. `doc` is the document the save was made from and
 * `mapping` maps it to the one `tr` starts from, as typing may have gone on meanwhile.
 *
 * A line keeps its key, so its pieces' origins stay valid, when its bytes were copied and it is as long as before;
 * a title's new place is found by its bytes on the block's first line. Any other line gets a new key, and its
 * pieces count as new. Returns the positions, in `tr.doc`, of blocks and lines that equal what was saved.
 */
export function placeOutput(
	tr: Transaction,
	plans: readonly TPlan[],
	placed: readonly TPlaced[],
	doc: Node,
	mapping: Mapping,
	before: string,
	after: string,
	rev: number
): number[] {
	const unchanged: number[] = [];
	const place = (plan: TPlan, at: TPlaced | undefined): void => {
		if (at == null) {
			return;
		}
		const old = doc.nodeAt(plan.pos);
		const pos = old != null ? mapBlock(mapping, tr.doc, plan.pos, old.nodeSize) : null;
		const node = pos != null ? tr.doc.nodeAt(pos) : null;
		if (pos == null || node == null) {
			return;
		}
		const mapped = { pos };
		if (node === old) {
			unchanged.push(mapped.pos);
		}
		const attrs = blockAttrs(node);
		const shift = attrs.span != null ? at.span[0] - attrs.span[0] : 0;
		// A copied block's `{attrs}` sit on its first line, where nothing moves against the block's start
		const attrsOrigin =
			attrs.attrsOrigin != null && plan.isKeep
				? { ...attrs.attrsOrigin, span: shifted(attrs.attrsOrigin.span, shift) }
				: null;
		tr.setNodeMarkup(mapped.pos, undefined, {
			...attrs,
			span: at.span,
			rev,
			read: attrs.kind,
			attrsOrigin
		});
		const children = at.children ?? [];
		let first = 0;
		const line = plan.line;
		const lineNode = node.firstChild;
		if (line != null && lineNode?.type.name === 'line') {
			const linePos = mapped.pos + 1;
			const oldLine = doc.nodeAt(line.pos);
			if (oldLine === lineNode) {
				unchanged.push(linePos);
			}
			const span = lineAttrs(lineNode).span;
			let next: TSpan | null = null;
			if (line.place === 'child') {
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
				after.slice(next[0], next[1]) === before.slice(span[0], span[1]);
			tr.setNodeMarkup(linePos, undefined, {
				span: next,
				rev,
				key: isValid ? lineAttrs(lineNode).key : newLineKey()
			});
		}
		if (plan.rows != null && node.firstChild?.type.name === 'table') {
			const block = { doc, node, pos: mapped.pos, savedPos: plan.pos, old, shift, mapping };
			placeRows(tr, plan.rows, children, block, rev, {
				before,
				after,
				unchanged
			});
		}
		plan.children.forEach((child, index) => place(child, children[first + index]));
	};
	plans.forEach((plan, index) => place(plan, placed[index]));
	return unchanged;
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
	const bytes = before.slice(span[0], span[1]);
	const moved = shifted(span, shift);
	if (isKeep && after.slice(moved[0], moved[1]) === bytes) {
		return moved;
	}
	const lineEnd = after.indexOf('\n', block[0]);
	const firstLine = after.slice(block[0], lineEnd < 0 || lineEnd > block[1] ? block[1] : lineEnd);
	const at = firstLine.indexOf(bytes);
	return at >= 0 && bytes !== '' ? [block[0] + at, block[0] + at + bytes.length] : null;
}

/**
 * A table's rows and cells take their new spans: a written row's cells from the answer, a copied row's moved with
 * it. A cell keeps its key while its bytes are the same, like a line.
 */
function placeRows(
	tr: Transaction,
	plans: readonly TRowPlan[],
	placed: readonly TPlaced[],
	block: {
		doc: Node;
		node: Node;
		pos: number;
		savedPos: number;
		old: Node | null;
		shift: number;
		mapping: Mapping;
	},
	rev: number,
	text: { before: string; after: string; unchanged: number[] }
): void {
	const isSameBlock = block.node === block.old;
	plans.forEach((plan, index) => {
		const oldRow = block.doc.nodeAt(plan.pos);
		const rowPos = isSameBlock
			? block.pos + (plan.pos - block.savedPos)
			: mapNode(block.mapping, tr.doc, plan.pos, oldRow?.nodeSize ?? 0, 'table_row');
		const row = rowPos != null ? tr.doc.nodeAt(rowPos) : null;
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
		tr.setNodeMarkup(rowPos, undefined, { span: at, rev });
		const cellSpans = placed[index]?.children;
		const rowShift = oldSpan != null ? at[0] - oldSpan[0] : 0;
		// Cells by their place in the row, which typing in a cell before them moves
		const positions: number[] = [];
		row.forEach((_cell, offset) => positions.push(rowPos + 1 + offset));
		plan.cells.forEach((cellPlan, cellIndex) => {
			const oldCell = block.doc.nodeAt(cellPlan.pos);
			const cellPos = positions[cellIndex];
			const cell = cellPos != null ? tr.doc.nodeAt(cellPos) : null;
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
				text.after.slice(next[0], next[1]) === text.before.slice(span[0], span[1]);
			tr.setNodeMarkup(cellPos, undefined, {
				span: next,
				rev,
				key: isValid ? lineAttrs(cell).key : newLineKey()
			});
		});
	});
}

/** Where a node of `type` is after a change, `null` when it is gone, as `mapBlock` for blocks */
function mapNode(
	mapping: Mapping,
	doc: Node,
	pos: number,
	size: number,
	type: string
): number | null {
	const from = mapping.map(pos, 1);
	const to = mapping.map(pos + size, -1);
	const node = doc.nodeAt(from);
	return node != null && node.type.name === type && from + node.nodeSize === to ? from : null;
}
