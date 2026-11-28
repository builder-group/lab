import { Quote } from 'lucide-react';
import { lineParagraph } from '../../kit/build';
import type { TBlockSpec } from '../../types';

/** Quote: a CommonMark blockquote, from Milkdown's commonmark preset. Its first paragraph is its own line. */
export const quote: TBlockSpec = {
	id: 'quote',
	label: 'Quote',
	icon: Quote,
	matches: (node) => node.type.name === 'blockquote',
	nesting: { blockquote: 1 },
	color: 'line',
	menu: { group: 'Basic blocks', hint: '>', keywords: ['blockquote', 'citation'] },
	turnInto: (parts, schema) => {
		const node = schema.nodes['blockquote']?.create(null, [
			lineParagraph(parts, schema),
			...parts.body
		]);
		return node != null ? [node] : null;
	}
};
