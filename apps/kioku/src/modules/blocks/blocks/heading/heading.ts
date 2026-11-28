import { headingSchema } from '@milkdown/kit/preset/commonmark';
import { Heading1, Heading2, Heading3 } from 'lucide-react';
import type { Heading } from 'mdast';
import { remarkBlockAttributes, withBlockAttributes } from '../../kit/block-attributes';
import { textBlock } from '../../kit/build';
import { withInlineSet } from '../../kit/inline-sets';
import type { TBlockSpec } from '../../types';

/*
 * Headings 1 to 3, CommonMark's, from Milkdown's commonmark preset. Headings 4 to 6 still open and save; the
 * menus offer 1 to 3, like Notion. A heading's colour ends its line, `## Title {color=blue}`, as Pandoc writes its
 * attributes.
 */

export const heading1 = heading(1, Heading1);
export const heading2 = heading(2, Heading2);
export const heading3 = heading(3, Heading3);

function heading(level: number, icon: TBlockSpec['icon']): TBlockSpec {
	return {
		id: `h${level}`,
		label: `Heading ${level}`,
		icon,
		matches: (node) => node.type.name === 'heading' && node.attrs['level'] === level,
		remark: [remarkBlockAttributes],
		// One node for every level, so only the first heading's plugins extend it
		editor: () =>
			level === 1
				? [
						withInlineSet(
							withBlockAttributes(
								headingSchema,
								{ type: 'heading', attrs: (node) => ({ level: (node as Heading).depth }) },
								{ type: 'heading', props: (node) => ({ depth: Number(node.attrs['level']) }) }
							),
							'headingText'
						)
					]
				: [],
		color: 'self',
		menu: { group: 'Basic blocks', hint: '#'.repeat(level), keywords: ['title', `h${level}`] },
		turnInto: (parts, schema) => textBlock(parts, schema, 'heading', { level })
	};
}
