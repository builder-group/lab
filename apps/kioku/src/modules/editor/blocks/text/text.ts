import { Type } from 'lucide-react';
import { defineBlock } from '../../spec';

/** Text: a paragraph. A line holding only a page link reads as Notion's link to page, see `view/decorations.ts`. */
export const text = defineBlock({
	id: 'text',
	label: 'Text',
	icon: Type,
	markdown: { native: 'paragraph' },
	content: { line: 'richText' },
	colors: true,
	slash: [{ id: 'text', label: 'Text', keywords: ['paragraph', 'plain'] }],
	shortcuts: [{ keys: 'Mod-Alt-0' }],
	placeholder: 'Press / to insert blocks',
	isPlaceholderAtCaret: true
});
