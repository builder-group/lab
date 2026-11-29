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

/**
 * The image, loaded from the workspace when linked by path, with Expand for a closer look and a handle on its right
 * edge that sets its width, kept as `{width=…}` in pixels
 */
const ImagePreview: React.FC<TBlockPartProps> = (props) => {
	const { attrs, imageUrl, setAttrs, readOnly } = props;
	const [isExpanded, setIsExpanded] = React.useState(false);
	const [draft, setDraft] = React.useState('');
	// The width while the handle is dragged, before it is set
	const [dragWidth, setDragWidth] = React.useState<number | null>(null);
	const frameRef = React.useRef<HTMLDivElement>(null);
	const width = dragWidth ?? (typeof attrs['width'] === 'number' ? attrs['width'] : null);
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
	const resize = (event: React.PointerEvent<HTMLDivElement>): void => {
		const frame = frameRef.current;
		const room = frame?.parentElement?.getBoundingClientRect().width ?? 0;
		if (frame == null || readOnly || event.button !== 0) {
			return;
		}
		event.preventDefault();
		const handle = event.currentTarget;
		handle.setPointerCapture(event.pointerId);
		const startX = event.clientX;
		const startWidth = frame.getBoundingClientRect().width;
		const widthAt = (x: number): number =>
			Math.round(Math.min(room, Math.max(MIN_WIDTH, startWidth + x - startX)));
		const onMove = (move: PointerEvent): void => setDragWidth(widthAt(move.clientX));
		const onUp = (up: PointerEvent): void => {
			handle.removeEventListener('pointermove', onMove);
			handle.removeEventListener('pointerup', onUp);
			setDragWidth(null);
			const next = widthAt(up.clientX);
			// As wide as the page is no width of its own
			setAttrs({ width: next >= room ? undefined : next });
		};
		handle.addEventListener('pointermove', onMove);
		handle.addEventListener('pointerup', onUp);
	};

	return (
		<figure className="kioku-image">
			<div
				ref={frameRef}
				className="kioku-image-frame"
				style={width != null ? { width } : undefined}
			>
				<img src={url} alt={alt} draggable={false} />
				{!readOnly ? (
					<div
						role="separator"
						aria-orientation="vertical"
						aria-label="Resize image"
						className="kioku-image-resize"
						onPointerDown={resize}
					/>
				) : null}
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

const MIN_WIDTH = 80;

/**
 * Image: a paragraph holding only an image, `![alt](path "caption") {width=320}`. A relative path loads from the workspace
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
		title: { type: 'string', default: '' },
		width: { type: 'number' }
	},
	group: 'Media',
	slash: [{ id: 'image', label: 'Image', hint: '![]()', keywords: ['picture', 'photo', 'upload'] }],
	view: { className: 'kk-image', preview: ImagePreview }
});
