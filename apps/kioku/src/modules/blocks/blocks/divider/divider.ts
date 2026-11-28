import { Minus } from 'lucide-react';
import type { TBlockSpec } from '../../types';

/** Divider: a thematic break, written `---`, from Milkdown's commonmark preset */
export const divider: TBlockSpec = {
	id: 'divider',
	label: 'Divider',
	icon: Minus,
	matches: (node) => node.type.name === 'hr',
	menu: { group: 'Basic blocks', hint: '---', keywords: ['rule', 'separator', 'hr', 'line'] },
	create: ({ schema }) => schema.nodes['hr']?.create() ?? null
};
