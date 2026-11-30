import { Heading1Icon, Heading2Icon, Heading3Icon } from '@/components';
import { defineBlock } from '../../spec';

/** Headings 1 to 3, `#` to `###`; deeper ones read as level 3's look but keep their level */
export const heading = defineBlock({
	id: 'heading',
	label: 'Heading',
	icon: Heading1Icon,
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
		icon: [Heading1Icon, Heading2Icon, Heading3Icon][level - 1]
	})),
	shortcuts: [1, 2, 3].map((level) => ({
		typed: [`${'#'.repeat(level)} `],
		keys: `Mod-Alt-${level}`,
		attrs: { level }
	})),
	placeholder: (attrs) => `Heading ${String(attrs['level'] ?? 1)}`,
	view: { className: 'kk-heading' }
});
