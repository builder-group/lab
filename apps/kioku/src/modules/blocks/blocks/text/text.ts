import { paragraphSchema } from '@milkdown/kit/preset/commonmark';
import { Type } from 'lucide-react';
import { isImageOnly, textBlock } from '../../kit/build';
import { withInlineSet } from '../../kit/inline-sets';
import type { TBlockSpec } from '../../types';

/**
 * Text: a CommonMark paragraph, from Milkdown's commonmark preset, holding rich text. List items, callouts,
 * toggles and table cells hold paragraphs, so they hold rich text too.
 */
export const text: TBlockSpec = {
	id: 'text',
	label: 'Text',
	icon: Type,
	matches: (node) => node.type.name === 'paragraph' && !isImageOnly(node),
	editor: () => [withInlineSet(paragraphSchema, 'richText')],
	menu: { group: 'Basic blocks', keywords: ['paragraph', 'plain'] },
	turnInto: (parts, schema) => textBlock(parts, schema, 'paragraph')
};
