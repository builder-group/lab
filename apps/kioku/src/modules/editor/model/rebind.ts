import type { Node } from 'prosemirror-model';
import type { Transaction } from 'prosemirror-state';
import { isTextLine, markType, SPANNED } from './schema';
import { shown } from './shown';

/**
 * Ties a block of the editor to `fresh`, a new reading of bytes that show the same, as after a refused save, when its
 * spans can't be trusted: the block and every block, line, row and cell in it take the reading's spans and keys, and
 * each piece of text its origin. Nothing moves, so the caret, open toggles and undo stay. The attributes go into
 * `updates`, for one `AttrsStep` with the other blocks', and the origins into `tr` at once. Answers `false`, changing
 * nothing, for a block that doesn't show as `fresh` does.
 */
export function rebind(
	tr: Transaction,
	updates: Map<number, Record<string, unknown>>,
	pos: number,
	node: Node,
	fresh: Node
): boolean {
	if (!shown(node).eq(shown(fresh))) {
		return false;
	}
	const origin = markType('origin');
	updates.set(pos, fresh.attrs);
	fresh.descendants((child, offset) => {
		const at = pos + 1 + offset;
		if (SPANNED.has(child.type.name)) {
			updates.set(at, child.attrs);
		}
		if (!isTextLine(child)) {
			return true;
		}
		// The same text, so the pieces of the reading stand where the editor's do
		const start = at + 1;
		tr.removeMark(start, start + child.content.size, origin);
		child.forEach((piece, from) => {
			const mark = piece.marks.find((m) => m.type === origin);
			if (mark != null) {
				tr.addMark(start + from, start + from + piece.nodeSize, mark);
			}
		});
		return false;
	});
	return true;
}
