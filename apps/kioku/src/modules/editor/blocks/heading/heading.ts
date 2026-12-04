import { defineBlock } from '../../spec';

/** Headings 1 to 3, `#` to `###`; deeper ones read as level 3's look but keep their level */
export const heading = defineBlock({
	id: 'heading',
	label: 'Heading',
	description: "A heading of the page, level 1 to 3, which the page's outline lists.",
	examples: ['## Plans {background=gray}\n'],
	icon: 'heading-1',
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
		// Heading 1 and 2 among Suggested, after Callout and around To-do
		suggested: level === 1 ? 3 : level === 2 ? 6 : undefined,
		icon: (['heading-1', 'heading-2', 'heading-3'] as const)[level - 1]
	})),
	shortcuts: [1, 2, 3].map((level) => ({
		typed: [`${'#'.repeat(level)} `],
		keys: `Mod-Alt-${level}`,
		attrs: { level }
	})),
	placeholder: 'Heading {level}',
	traits: { heading: 'level' },
	view: { className: 'kk-heading' }
});
