import { TypeIcon } from '@/components';
import { defineBlock } from '../../spec';

/** Text: a paragraph. A line holding only a page link reads as Notion's link to page, see `view/decorations.ts`. */
export const text = defineBlock({
	id: 'text',
	label: 'Text',
	description:
		'Plain text, which Enter and a new line make, with bold, italic, links, page links, date mentions and colors.',
	examples: ['Water the **tomatoes** early, see [[Garden plan]] and @2026-12-02.\n'],
	icon: TypeIcon,
	markdown: { native: 'paragraph' },
	content: { line: 'richText' },
	colors: true,
	slash: [{ id: 'text', label: 'Text', keywords: ['paragraph', 'plain'] }],
	shortcuts: [{ keys: 'Mod-Alt-0' }],
	placeholder: 'Press / to insert blocks',
	isPlaceholderAtCaret: true
});
