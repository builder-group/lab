import type { Node } from 'prosemirror-model';
import { editInlines } from '../model/inline';

/**
 * A line, such as a page's title, as last read or left, by what it says (`lineKey`), which an edit is compared to, so
 * leaving it unchanged writes nothing. Leaving it commits the line typed, which the file holds from then on, also
 * before its new reading arrives: a reading of the line as it was before is the file before its write, and the reading
 * of the line as left is its write landing.
 */
export class LineReading {
	private read: string | null = null;
	// The line as read before it was left changed, which a refused write shows again (`reset`)
	private committedFrom: string | null = null;

	/** Whether the line typed, `key`, differs from the one read or left */
	isChanged(key: string): boolean {
		return key !== this.read;
	}

	/** The line left as `key`, which is written */
	leave(key: string): void {
		if (key !== this.read) {
			this.committedFrom = this.read;
			this.read = key;
		}
	}

	/**
	 * A reading of the line, `key`, and whether to show it: not the line as left, whose write landed, nor the line
	 * before it, nor anything while the person is typing
	 */
	receive(key: string, isTyping: boolean): boolean {
		if (key === this.read) {
			this.committedFrom = null;
			return false;
		}
		if (key === this.committedFrom || isTyping) {
			return false;
		}
		this.read = key;
		this.committedFrom = null;
		return true;
	}

	/** The line to show again once a write was refused, the one before it was left, `null` before a reading */
	reset(): string | null {
		const before = this.committedFrom ?? this.read;
		if (before == null) {
			return null;
		}
		this.read = before;
		this.committedFrom = null;
		return before;
	}
}

/**
 * What a line says, the same however it came: a mention or link by its fields rather than as it was written, so the
 * reading of a line as it was left is known as such. The edit tree's inline nodes, JSON.
 */
export function lineKey(doc: Node): string {
	const nodes: Node[] = [];
	doc.forEach((node) =>
		nodes.push(
			node.attrs['md'] != null
				? node.type.create({ ...node.attrs, md: null }, null, node.marks)
				: node
		)
	);
	return JSON.stringify(editInlines(nodes));
}
