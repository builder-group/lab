import { Image } from 'lucide-react';
import { isImageOnly } from '../../kit/build';
import type { TBlockSpec } from '../../types';

/**
 * Image: a paragraph holding only an image, `![alt](path)`, which Crepe's image block shows. The app passes
 * Crepe the URL of images linked by relative path.
 */
export const image: TBlockSpec = {
	id: 'image',
	label: 'Image',
	icon: Image,
	matches: (node) =>
		node.type.name === 'image-block' || (node.type.name === 'paragraph' && isImageOnly(node)),
	menu: { group: 'Media', hint: '![]()', keywords: ['picture', 'photo', 'upload'] },
	create: ({ schema }) => schema.nodes['image-block']?.create() ?? null
};
