import { imageBlockSchema } from '@milkdown/kit/component/image-block';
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
	editor: () => [imageWithAlt],
	menu: { group: 'Media', hint: '![]()', keywords: ['picture', 'photo', 'upload'] },
	create: ({ schema }) => schema.nodes['image-block']?.create() ?? null
};

/**
 * Crepe's image block keeps its size ratio in the alt text and wrote `![1.00](a.png)` for every edited image.
 * The alt text is kept as written; only an image without one, or with a ratio for one, stores its ratio there.
 */
const imageWithAlt = imageBlockSchema.extendSchema((previous) => (ctx) => {
	const spec = previous(ctx);
	return {
		...spec,
		attrs: { ...spec.attrs, alt: { default: '', validate: 'string' } },
		parseMarkdown: {
			match: spec.parseMarkdown.match,
			runner: (state, node, type) => {
				const alt = String(node['alt'] ?? '');
				const ratio = isRatio(alt) ? Number(alt) : 1;
				state.addNode(type, {
					src: String(node['url'] ?? ''),
					caption: String(node['title'] ?? ''),
					ratio: ratio === 0 ? 1 : ratio,
					alt
				});
			}
		},
		toMarkdown: {
			match: spec.toMarkdown.match,
			runner: (state, node) => {
				const alt = String(node.attrs['alt']);
				const ratio = Number(node.attrs['ratio']);
				const hasRatio = alt === '' ? ratio !== 1 : isRatio(alt);
				state.openNode('paragraph');
				state.addNode('image', undefined, undefined, {
					title: node.attrs['caption'] === '' ? null : node.attrs['caption'],
					url: node.attrs['src'],
					alt: hasRatio ? ratio.toFixed(2) : alt
				});
				state.closeNode();
			}
		}
	};
});

function isRatio(alt: string): boolean {
	return alt.trim() !== '' && !Number.isNaN(Number(alt));
}
