import { Fragment, type Mark, type Node } from 'prosemirror-model';
import { blockAttrs } from './schema';

/**
 * A document as it shows, with the same positions: blocks keep their kind and attributes but none of the spans and
 * origins that tie them to the file, which differ between two readings of the same text. That includes a code
 * block's span and the spans in an inline node's tree as read, such as a page link's.
 */
export function shown(node: Node): Node {
	if (node.isText) {
		const marks = node.marks.filter((m: Mark) => m.type.name !== 'origin');
		return marks.length === node.marks.length ? node : node.mark(marks);
	}
	const content: Node[] = [];
	node.forEach((child) => content.push(shown(child)));
	const name = node.type.name;
	const attrs =
		name === 'block'
			? { kind: blockAttrs(node).kind, data: blockAttrs(node).data, extra: blockAttrs(node).extra }
			: name === 'line' || name === 'table_row' || name === 'table_cell'
				? null
				: (withoutSpans(node.attrs) as Record<string, unknown>);
	return node.type.create(attrs, Fragment.fromArray(content), node.marks);
}

function withoutSpans(value: unknown): unknown {
	if (Array.isArray(value)) {
		return value.map(withoutSpans);
	}
	if (value == null || typeof value !== 'object') {
		return value;
	}
	return Object.fromEntries(
		Object.entries(value)
			.filter(([key]) => key !== 'span')
			.map(([key, item]) => [key, withoutSpans(item)])
	);
}
