import { Image, Maximize2 } from 'lucide-react';
import React from 'react';
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogHeader,
	DialogTitle,
	IconButton,
	Input
} from '@/components';
import { defineBlock, type TBlockPartProps } from '../../spec/types';

/** The image, loaded from the workspace when linked by path, with Expand for a closer look */
const ImagePreview: React.FC<TBlockPartProps> = (props) => {
	const { attrs, imageUrl, setAttrs, readOnly } = props;
	const [isExpanded, setIsExpanded] = React.useState(false);
	const [draft, setDraft] = React.useState('');
	const src = String(attrs['src'] ?? '');
	const alt = String(attrs['alt'] ?? '');
	const title = String(attrs['title'] ?? '');
	const url = src !== '' ? imageUrl(src) : '';
	if (url === '') {
		return (
			<div className="kioku-image-empty">
				<Input
					size="sm"
					value={draft}
					disabled={readOnly}
					placeholder="Paste an image link or a path in the workspace…"
					aria-label="Image link"
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === 'Enter' && draft.trim() !== '') {
							event.preventDefault();
							setAttrs({ src: draft.trim() });
						}
					}}
				/>
			</div>
		);
	}
	return (
		<figure className="kioku-image">
			<div className="kioku-image-frame">
				<img src={url} alt={alt} draggable={false} />
				<IconButton
					label="Expand"
					size="xs"
					className="kioku-image-expand"
					onClick={() => setIsExpanded(true)}
				>
					<Maximize2 />
				</IconButton>
			</div>
			{title !== '' ? <figcaption>{title}</figcaption> : null}
			<Dialog open={isExpanded} onOpenChange={setIsExpanded}>
				<DialogContent className="h-[calc(100dvh-3rem)] w-[calc(100dvw-3rem)] max-w-none">
					<DialogHeader>
						<DialogTitle>{title !== '' ? title : alt !== '' ? alt : 'Image'}</DialogTitle>
					</DialogHeader>
					<DialogBody className="flex min-h-0 flex-1 items-center justify-center pt-0">
						<img src={url} alt={alt} className="max-h-full max-w-full object-contain" />
					</DialogBody>
				</DialogContent>
			</Dialog>
		</figure>
	);
};

/**
 * Image: a paragraph holding only an image, `![alt](path "caption")`. A relative path loads from the workspace
 * through `kioku-file:`, as the Notion importer copies attachments next to their page.
 */
export const image = defineBlock({
	id: 'image',
	label: 'Image',
	icon: Image,
	markdown: { native: 'image' },
	content: 'none',
	attrs: {
		src: { type: 'string', default: '' },
		alt: { type: 'string', default: '' },
		title: { type: 'string', default: '' }
	},
	group: 'Media',
	slash: [{ id: 'image', label: 'Image', hint: '![]()', keywords: ['picture', 'photo', 'upload'] }],
	view: { className: 'kk-image', preview: ImagePreview }
});
