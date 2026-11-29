import { Heading1, Heading2, Heading3 } from 'lucide-react';
import { defineBlock } from '../../spec/types';

/** Headings 1 to 3, `#` to `###`; deeper ones read as level 3's look but keep their level */
export const heading = defineBlock({
	id: 'heading',
	label: 'Heading',
	icon: Heading1,
	markdown: { native: 'heading' },
	content: { line: 'richText' },
	attrs: { level: { type: 'number', default: 1 } },
	colors: true,
	slash: [1, 2, 3].map((level) => ({
		id: `h${level}`,
		label: `Heading ${level}`,
		attrs: { level },
		hint: '#'.repeat(level),
		keywords: ['title', `h${level}`],
		icon: [Heading1, Heading2, Heading3][level - 1]
	})),
	shortcuts: [1, 2, 3].map((level) => ({
		typed: [`${'#'.repeat(level)} `],
		keys: `Mod-Alt-${level}`,
		attrs: { level }
	})),
	placeholder: (attrs) => `Heading ${String(attrs['level'] ?? 1)}`,
	view: { className: 'kk-heading' }
});
