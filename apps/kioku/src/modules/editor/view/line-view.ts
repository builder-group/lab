import type { Node } from '@milkdown/kit/prose/model';
import type { NodeView } from '@milkdown/kit/prose/view';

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
		this.contentDOM = this.dom;
	}

	update(node: Node): boolean {
		if (node.type !== this.node.type) {
			return false;
		}
		this.node = node;
		return true;
	}
}
