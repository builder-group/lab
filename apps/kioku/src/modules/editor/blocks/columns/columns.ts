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
	view: { className: 'kk-columns' }
});

export const column = defineBlock({
	id: 'column',
	label: 'Column',
	icon: RectangleVertical,
	markdown: { directive: 'column' },
	content: { line: 'richText', holds: 'blocks' },
	attrs: { width: { type: 'number' } },
	view: { lead: 'resize', className: 'kk-column' }
});
