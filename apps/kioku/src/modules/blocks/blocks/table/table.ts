import { createTable } from '@milkdown/kit/preset/gfm';
import { Sheet } from 'lucide-react';
import type { TBlockSpec } from '../../types';

/** Table: a GFM table, from Milkdown's gfm preset and edited through Crepe's table view */
export const table: TBlockSpec = {
	id: 'table',
	label: 'Table',
	icon: Sheet,
	matches: (node) => node.type.name === 'table',
	menu: { group: 'Basic blocks', hint: '|', keywords: ['grid', 'simple table'] },
	create: ({ ctx }) => createTable(ctx, 3, 3)
};
