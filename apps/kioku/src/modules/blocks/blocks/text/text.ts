import { paragraphSchema } from '@milkdown/kit/preset/commonmark';
import { Type } from 'lucide-react';
import { remarkBlockAttributes, withBlockAttributes } from '../../kit/block-attributes';
import { isImageOnly, textBlock } from '../../kit/build';
import { withInlineSet } from '../../kit/inline-sets';
import type { TBlockSpec } from '../../types';

/**
 * Text: a CommonMark paragraph, from Milkdown's commonmark preset, holding rich text. List items, callouts,
 * toggles and table cells hold paragraphs, so they hold rich text too. A paragraph's colour is written at the end
 * of its first line, `Text {color=red}`, which also colours a list item or quote whose line it is.
 */
export const text: TBlockSpec = {
	id: 'text',
	label: 'Text',
	icon: Type,
	matches: (node) => node.type.name === 'paragraph' && !isImageOnly(node),
	remark: [remarkBlockAttributes],
	editor: () => [
		withInlineSet(
			withBlockAttributes(
				paragraphSchema,
				{ type: 'paragraph', attrs: () => ({}) },
				{ type: 'paragraph', props: () => ({}) }
			),
			'richText'
		)
	],
	color: 'self',
	menu: { group: 'Basic blocks', keywords: ['paragraph', 'plain'] },
	turnInto: (parts, schema) => textBlock(parts, schema, 'paragraph')
};
