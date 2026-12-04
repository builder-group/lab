import { MinusIcon } from '@/components';
import { defineBlock } from '../../spec';

export const divider = defineBlock({
	id: 'divider',
	label: 'Divider',
	description: 'A line across the page between blocks.',
	examples: ['Above\n\n---\n\nBelow\n'],
	icon: MinusIcon,
	markdown: { native: 'rule' },
	content: 'none',
	slash: [
		{ id: 'divider', label: 'Divider', hint: '---', keywords: ['rule', 'separator', 'hr', 'line'] }
	],
	shortcuts: [{ typed: ['---'] }],
	view: { className: 'kk-divider' }
});
