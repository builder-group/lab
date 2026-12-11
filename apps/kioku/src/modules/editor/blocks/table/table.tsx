import { defineBlock } from '../../spec';

/**
 * A GFM table, edited cell by cell: rich text in each cell, a header row first, an alignment per column. The cells,
 * keys and the row and column handles are the kernel's, see `ops/table.ts` and `view/table-view.ts`.
 *
 * A table whose rows hold more than their cells, such as cells beyond the header's, can't be written back from its
 * cells without losing them. It shows rendered and is edited as its source, which is the kernel's too, see
 * `view/TableSource.tsx`.
 */
export const table = defineBlock({
	id: 'table',
	label: 'Table',
	description: 'A table of rich text cells under a header row.',
	examples: ['| Day | Plan |\n| --- | --- |\n| Mon | Rest |\n'],
	icon: 'table',
	markdown: { native: 'table' },
	content: { table: { columns: 3, rows: 3 } },
	slash: [
		{
			id: 'table',
			label: 'Table',
			about: 'Plain rows and columns of text.',
			keywords: ['grid', 'simple table']
		}
	],
	view: { handle: { center: 'tr' } }
});
