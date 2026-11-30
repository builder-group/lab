import React from 'react';
import {
	CaptionsIcon,
	copyText,
	Dialog,
	DialogBody,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DownloadIcon,
	ExternalLinkIcon,
	ImageDownIcon,
	ImageIcon,
	Link2Icon,
	Maximize2Icon,
	Popover,
	PopoverContent,
	PopoverTrigger,
	ReplaceIcon,
	SquarePlayIcon,
	tellError,
	TextAlignCenterIcon,
	TextAlignEndIcon,
	TextAlignStartIcon,
	toasts
} from '@/components';
import { defineBlock, useBlockAction, type TBlockAction, type TBlockPartProps } from '../../spec';
import { BlockToolbar, ToolbarButton, ToolbarSeparator } from '../media/BlockToolbar';
import { MediaCaption } from '../media/MediaCaption';
import { MediaPlaceholder, type TMediaKind } from '../media/MediaPlaceholder';

/**
 * An image or a video, as Notion shows them: the media at its width, aligned left, centered or right, with a dark
 * resize handle on each side and a toolbar in its top-right corner on hover, its caption edited in place under it,
 * and Notion's empty bar while it has nothing to show. A click selects the block.
 */
const MediaPart: React.FC<TBlockPartProps & { isVideo: boolean }> = (props) => {
	const { attrs, imageUrl, setAttrs, readOnly, host, isNew, isVideo, select, openMenu } = props;
	const rootRef = React.useRef<HTMLElement>(null);
	const boxRef = React.useRef<HTMLDivElement>(null);
	const [isExpanded, setIsExpanded] = React.useState(false);
	const [isCaptioning, setIsCaptioning] = React.useState(false);
	const [isReplacing, setIsReplacing] = React.useState(false);
	// The width while a handle is dragged, before it is set
	const [dragWidth, setDragWidth] = React.useState<number | null>(null);
	const src = String(attrs['src'] ?? '');
	const alt = String(attrs['alt'] ?? '');
	const title = String(attrs['title'] ?? '');
	const align = attrs['align'] === 'left' || attrs['align'] === 'right' ? attrs['align'] : 'center';
	const width = dragWidth ?? (typeof attrs['width'] === 'number' ? attrs['width'] : null);
	const url = src !== '' ? imageUrl(src) : '';
	const isRemote = /^[a-z][a-z\d+.-]*:/i.test(src);

	const reveal = (): boolean => {
		if (isRemote) {
			host.openUrl(src);
			return true;
		}
		host.revealFile?.(src);
		return host.revealFile != null;
	};

	// Esc closes the full-screen image however it opened. Opened from the editor's keys, as Space on a selected
	// image, the caret may still be in the editor as Esc comes, whose own Esc would take the block selection instead.
	React.useEffect(() => {
		if (!isExpanded) {
			return;
		}
		const onKey = (event: KeyboardEvent): void => {
			if (event.key === 'Escape' && !event.isComposing) {
				event.preventDefault();
				event.stopPropagation();
				setIsExpanded(false);
			}
		};
		window.addEventListener('keydown', onKey, true);
		return () => window.removeEventListener('keydown', onKey, true);
	}, [isExpanded]);

	useBlockAction(rootRef, (id) => {
		switch (id) {
			case 'caption':
				setIsCaptioning(true);
				return url !== '';
			case 'fullscreen':
				if (url !== '' && !isVideo) {
					setIsExpanded(true);
				}
				return url !== '' && !isVideo;
			case 'replace':
				setIsReplacing(true);
				return true;
			case 'copy-image':
				void copyImage(url);
				return true;
			case 'reveal':
				return reveal();
			case 'copy-path':
				void copyText(src, 'path');
				return true;
			default:
				return false;
		}
	});

	if (url === '' || isReplacing) {
		return (
			<figure ref={rootRef} className="kioku-media">
				<MediaPlaceholder
					kind={isVideo ? VIDEO_KIND : IMAGE_KIND}
					host={host}
					readOnly={readOnly}
					isNew={isNew || isReplacing}
					onPick={(next) => {
						setIsReplacing(false);
						setAttrs({ src: next });
					}}
					onClose={isReplacing ? () => setIsReplacing(false) : undefined}
				/>
			</figure>
		);
	}

	const resize = (event: React.PointerEvent<HTMLDivElement>, side: -1 | 1): void => {
		const box = boxRef.current;
		const room = box?.parentElement?.getBoundingClientRect().width ?? 0;
		if (box == null || readOnly || event.button !== 0) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		const handle = event.currentTarget;
		handle.setPointerCapture(event.pointerId);
		const startX = event.clientX;
		const startWidth = box.getBoundingClientRect().width;
		// A centered image grows on both sides, so it stays centered; an aligned one from its free edge
		const factor = align === 'center' ? 2 : 1;
		const widthAt = (x: number): number =>
			Math.round(Math.min(room, Math.max(MIN_WIDTH, startWidth + side * factor * (x - startX))));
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

	const AlignIcon =
		align === 'left'
			? TextAlignStartIcon
			: align === 'right'
				? TextAlignEndIcon
				: TextAlignCenterIcon;

	return (
		<figure ref={rootRef} className="kioku-media" data-align={align}>
			<div
				ref={boxRef}
				className="kioku-media-box"
				style={width != null ? { width } : undefined}
				data-resizing={dragWidth != null ? '' : undefined}
			>
				<div
					className="kioku-media-frame"
					onMouseDown={(event) => {
						if (event.button !== 0 || (event.target as Element).closest('button') != null) {
							return;
						}
						// A video's own controls take the press too
						if (!isVideo) {
							event.preventDefault();
						}
						select();
					}}
				>
					{isVideo ? (
						<video src={url} controls preload="metadata" aria-label={alt || title || 'Video'} />
					) : (
						<img src={url} alt={alt} draggable={false} />
					)}
					{!readOnly ? (
						<>
							<div
								role="separator"
								aria-orientation="vertical"
								aria-label="Resize from the left"
								className="kioku-media-resize"
								data-side="left"
								onPointerDown={(event) => resize(event, -1)}
							/>
							<div
								role="separator"
								aria-orientation="vertical"
								aria-label="Resize from the right"
								className="kioku-media-resize"
								data-side="right"
								onPointerDown={(event) => resize(event, 1)}
							/>
						</>
					) : null}
					<BlockToolbar onMore={readOnly ? undefined : openMenu}>
						{!readOnly ? (
							<Popover>
								<PopoverTrigger
									render={
										<ToolbarButton label="Align">
											<AlignIcon />
										</ToolbarButton>
									}
								/>
								<PopoverContent
									align="center"
									className="flex items-center p-0.5"
									data-block-chrome=""
								>
									{ALIGNS.map(({ value, label, icon: Icon }, index) => (
										<React.Fragment key={value}>
											{index > 0 ? <ToolbarSeparator /> : null}
											<ToolbarButton
												label={label}
												aria-pressed={align === value}
												data-selected={align === value ? '' : undefined}
												onClick={() => setAttrs({ align: value === 'center' ? undefined : value })}
											>
												<Icon />
											</ToolbarButton>
										</React.Fragment>
									))}
								</PopoverContent>
							</Popover>
						) : null}
						{!readOnly ? (
							<ToolbarButton label="Caption" shortcut="⌘⌥M" onClick={() => setIsCaptioning(true)}>
								<CaptionsIcon />
							</ToolbarButton>
						) : null}
						{!isVideo ? (
							<ToolbarButton label="Full screen" onClick={() => setIsExpanded(true)}>
								<Maximize2Icon />
							</ToolbarButton>
						) : null}
						{isRemote ? (
							<ToolbarButton label="View original" onClick={reveal}>
								<ExternalLinkIcon />
							</ToolbarButton>
						) : host.revealFile != null ? (
							<ToolbarButton label="Reveal in Finder" onClick={reveal}>
								<DownloadIcon />
							</ToolbarButton>
						) : null}
					</BlockToolbar>
				</div>
				<MediaCaption
					value={title}
					isEditing={isCaptioning}
					readOnly={readOnly}
					onDone={(text) => {
						setIsCaptioning(false);
						if (text !== title) {
							setAttrs({ title: text });
						}
					}}
					onEscape={select}
				/>
			</div>
			{!isVideo ? (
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
			) : null}
		</figure>
	);
};

const ImagePart: React.FC<TBlockPartProps> = (props) => <MediaPart {...props} isVideo={false} />;
const VideoPart: React.FC<TBlockPartProps> = (props) => <MediaPart {...props} isVideo />;

/** Copies the image itself, as Notion's Copy image does */
async function copyImage(url: string): Promise<void> {
	try {
		const blob = await fetch(url).then((response) => response.blob());
		const type = blob.type !== '' ? blob.type : 'image/png';
		await navigator.clipboard.write([new ClipboardItem({ [type]: blob })]);
		toasts.add({ title: 'Image copied', type: 'success' });
	} catch (error) {
		tellError("Couldn't copy the image", error);
	}
}

const MIN_WIDTH = 80;

// The handle lines up with the media's top, or the empty bar's while there is none
const MEDIA_HANDLE = { top: '.kioku-media-box, .kioku-media-bar' };

const ALIGNS = [
	{ value: 'left', label: 'Align left', icon: TextAlignStartIcon },
	{ value: 'center', label: 'Align center', icon: TextAlignCenterIcon },
	{ value: 'right', label: 'Align right', icon: TextAlignEndIcon }
] as const;

const IMAGE_KIND: TMediaKind = {
	icon: ImageIcon,
	label: 'Add an image',
	width: 540,
	upload: { button: 'Upload file', accept: 'image/*' },
	link: {
		placeholder: 'Paste the image link…',
		button: 'Embed image',
		hint: 'Works with any image from the web, or a path in the workspace'
	}
};

const VIDEO_KIND: TMediaKind = {
	icon: SquarePlayIcon,
	label: 'Embed or upload a video',
	width: 300,
	upload: { button: 'Choose a video', accept: 'video/*' },
	link: {
		placeholder: 'Paste in https://…',
		button: 'Embed video',
		hint: 'Works with video files on the web, or a path in the workspace'
	}
};

/** The rows of an image's or a video's block menu, Notion's with Reveal in Finder for its Download */
function mediaActions(isVideo: boolean): TBlockAction[] {
	return [
		{ id: 'replace', label: 'Replace', icon: ReplaceIcon },
		...(!isVideo ? [{ id: 'copy-image', label: 'Copy image', icon: ImageDownIcon }] : []),
		{ id: 'reveal', label: 'Reveal in Finder', icon: DownloadIcon },
		{ id: 'caption', label: 'Caption', icon: CaptionsIcon, hint: '⌘⌥M', keys: 'Mod-Alt-m' },
		...(!isVideo
			? [
					{
						id: 'fullscreen',
						label: 'Full screen',
						icon: Maximize2Icon,
						hint: 'Space',
						primary: true
					}
				]
			: []),
		{ id: 'copy-path', label: 'Copy path', icon: Link2Icon }
	];
}

/** Video files a `![…](…)` names, which show as a player rather than an image */
export const VIDEO_EXTENSIONS = ['mp4', 'm4v', 'mov', 'webm', 'ogv'];

/**
 * Image: a paragraph holding only an image, `![alt](path "caption") {width=320 align=left}`. The title is the
 * caption. A relative path loads from the workspace through `kioku-file:`, as the Notion importer copies attachments
 * next to their page.
 */
export const image = defineBlock({
	id: 'image',
	label: 'Image',
	icon: ImageIcon,
	markdown: { native: 'image' },
	content: 'none',
	attrs: {
		src: { type: 'string', default: '' },
		alt: { type: 'string', default: '' },
		title: { type: 'string', default: '' },
		width: { type: 'number' },
		align: { type: 'string' }
	},
	group: 'Media',
	slash: [{ id: 'image', label: 'Image', hint: '![]()', keywords: ['picture', 'photo', 'upload'] }],
	actions: mediaActions(false),
	files: { accept: 'image/*', attrsFor: (src) => ({ src }) },
	view: { className: 'kk-image kk-media', preview: ImagePart, handle: MEDIA_HANDLE }
});

/** Video: an image's form naming a video file, `![alt](clip.mp4 "caption")`, shown as a player */
export const video = defineBlock({
	id: 'video',
	label: 'Video',
	icon: SquarePlayIcon,
	markdown: { native: 'image', extensions: VIDEO_EXTENSIONS },
	content: 'none',
	attrs: {
		src: { type: 'string', default: '' },
		alt: { type: 'string', default: '' },
		title: { type: 'string', default: '' },
		width: { type: 'number' },
		align: { type: 'string' }
	},
	group: 'Media',
	slash: [{ id: 'video', label: 'Video', keywords: ['movie', 'clip', 'mp4', 'upload'] }],
	actions: mediaActions(true),
	files: {
		accept: VIDEO_EXTENSIONS.map((ext) => `.${ext}`).join(','),
		attrsFor: (src) => ({ src })
	},
	view: { className: 'kk-video kk-media', preview: VideoPart, handle: MEDIA_HANDLE }
});
