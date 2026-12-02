import { Columns2Icon, RectangleVerticalIcon } from '@/components';
import { defineBlock } from '../../spec';

/**
 * Notion's columns: `::::columns` holding a `:::column` for each, side by side. They have no title, so their lines
 * never show. A block dropped on another's left or right edge makes them, see `ops/columns.ts`; dragging the bar
 * between two columns sets their `{ratio=…}`, shares of the row that default to 1.
 */
export const columns = defineBlock({
	id: 'columns',
	label: 'Columns',
	icon: Columns2Icon,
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
	icon: RectangleVerticalIcon,
	markdown: { directive: 'column' },
	content: { line: 'richText', holds: 'blocks' },
	attrs: { ratio: { type: 'number' } },
	emptyHint: 'Empty column',
	traits: { layout: 'column' },
	view: { lead: 'resize', className: 'kk-column' }
});
