import type { Node } from 'prosemirror-model';
import { editInlines } from '../model/inline';

/**
 * The title as last read or left, by what it says (`titleKey`), which an edit is compared to, so leaving it unchanged
 * renames nothing. Leaving it commits the title typed, which the file holds from then on, also before its new reading
 * arrives: a reading of the title as it was before is the file before its rename, and the reading of the title as
 * left is its rename landing.
 */
export class TitleReading {
	private read: string | null = null;
	// The title as read before it was left changed, which a refused rename shows again (`reset`)
	private committedFrom: string | null = null;

	/** Whether the title typed, `key`, differs from the one read or left */
	isChanged(key: string): boolean {
		return key !== this.read;
	}

	/** The title left as `key`, which its rename writes */
	leave(key: string): void {
		if (key !== this.read) {
			this.committedFrom = this.read;
			this.read = key;
		}
	}

	/**
	 * A reading of the title, `key`, and whether to show it: not the title as left, whose rename landed, nor the title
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

	/** The title to show again once a rename was refused, the one before it was left, `null` before a reading */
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
 * What a title says, the same however it came: a mention or link by its fields rather than as it was written, so the
 * reading of a title as it was left is known as such. The edit tree's inline nodes, JSON.
 */
export function titleKey(doc: Node): string {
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
