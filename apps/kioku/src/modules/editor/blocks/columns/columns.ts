import { Columns2, RectangleVertical } from 'lucide-react';
import { defineBlock } from '../../spec/types';

/**
 * Notion's columns: `::::columns` holding a `:::column` for each, side by side. They have no title, so their lines
 * never show. A block dropped on another's left or right edge makes them, see `ops/columns.ts`; dragging the bar
 * between two columns sets their `{width=…}`, shares of the row that default to 1.
 */
export const columns = defineBlock({
	id: 'columns',
	label: 'Columns',
	icon: Columns2,
	markdown: { directive: 'columns' },
	content: { line: 'richText', holds: 'blocks' },
	slash: [2, 3, 4].map((count) => ({
		id: `columns-${count}`,
		label: `${count} columns`,
		attrs: { count },
		keywords: ['columns', 'layout', 'side by side']
	})),
	traits: { layout: 'columns' },
	view: { className: 'kk-columns' }
});

export const column = defineBlock({
	id: 'column',
	label: 'Column',
	icon: RectangleVertical,
	markdown: { directive: 'column' },
	content: { line: 'richText', holds: 'blocks' },
	attrs: { width: { type: 'number' } },
	emptyHint: 'Empty column',
	traits: { layout: 'column' },
	view: { lead: 'resize', className: 'kk-column' }
});
