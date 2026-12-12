import type { Node } from 'prosemirror-model';
import type { NodeView } from 'prosemirror-view';
import { isOutsideMark } from './outside-marks';

/**
 * The element of a line, a table row or a table cell. Their attributes are bookkeeping, spans and keys that every
 * save moves, and show nothing; without a view of their own, ProseMirror would draw each one again whenever they
 * change, every line below an edit on every save.
 */
export class LineView implements NodeView {
	readonly dom: HTMLElement;
	readonly contentDOM: HTMLElement;

	constructor(
		private node: Node,
		tag: string,
		className?: string
	) {
		this.dom = document.createElement(tag);
		if (className != null) {
			this.dom.className = className;
		}
		// A line of text reads in the direction of its first strong letter, as the schema's `dir` says
		if (node.isTextblock) {
			this.dom.dir = 'auto';
		}
		this.contentDOM = this.dom;
	}

	update(node: Node): boolean {
		if (node.type !== this.node.type) {
			return false;
		}
		this.node = node;
		return true;
	}

	ignoreMutation(
		mutation: MutationRecord | { type: 'selection'; target: globalThis.Node }
	): boolean {
		return isOutsideMark(mutation);
	}
}
