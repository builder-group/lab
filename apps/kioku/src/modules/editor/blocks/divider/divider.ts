import { Minus } from 'lucide-react';
import { defineBlock } from '../../spec/types';

export const divider = defineBlock({
	id: 'divider',
	label: 'Divider',
	icon: Minus,
	markdown: { native: 'rule' },
	content: 'none',
	slash: [
		{ id: 'divider', label: 'Divider', hint: '---', keywords: ['rule', 'separator', 'hr', 'line'] }
	],
	shortcuts: [{ typed: ['---'] }],
	view: { className: 'kk-divider' }
});
