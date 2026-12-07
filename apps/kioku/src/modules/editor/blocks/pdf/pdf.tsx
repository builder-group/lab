import React from 'react';
import {
	Button,
	CaptionsIcon,
	copyText,
	ExternalLinkIcon,
	FileTextIcon,
	FolderOpenIcon,
	ToolbarButton
} from '@/components';
import { fileName, keysLabel } from '@/lib';
import { CAPTION_ACTION, defineBlock, useBlockAction, type TBlockPartProps } from '../../spec';
import { BlockToolbar } from '../media/BlockToolbar';
import { isWebLink } from '../media/file-kinds';
import { FrameWaiting, useFrameRefusal } from '../media/FrameWaiting';
import { HeightHandle, useHeightDrag } from '../media/HeightHandle';
import { MediaCaption } from '../media/MediaCaption';
import { MediaPlaceholder, type TMediaKind } from '../media/MediaPlaceholder';

/**
 * A PDF shown in the page, as Notion's PDF block: the window's own PDF viewer in a framed box that scrolls through
 * the pages, as tall as its `height`, which the bar under it drags. On hover, the toolbar has Caption, Open in its
 * default app, and Reveal in Finder. Empty, the bar that asks for a PDF. A PDF on the web whose site refuses to be
 * framed is fetched by the app and shown in the same viewer, as Notion shows it; where that fails it says so in its
 * place, with Open in browser, rather than showing blank.
 */
const PdfPart: React.FC<TBlockPartProps> = (props) => {
	const { attrs, setAttrs, host, readOnly, isNew, imageUrl, openMenu, select } = props;
	const rootRef = React.useRef<HTMLElement>(null);
	const [isReplacing, setIsReplacing] = React.useState(false);
	const [isCaptioning, setIsCaptioning] = React.useState(false);
	const src = String(attrs['src'] ?? '');
	const alt = String(attrs['alt'] ?? '');
	const title = String(attrs['title'] ?? '');
	const written = typeof attrs['height'] === 'number' ? attrs['height'] : DEFAULT_HEIGHT;
	const drag = useHeightDrag(written, DEFAULT_HEIGHT, (height) => setAttrs({ height }));
	const url = src !== '' ? imageUrl(src) : '';
	const isRemote = isWebLink(src);
	const name = alt !== '' ? alt : fileName(src);
	const refusal = useFrameRefusal(host, isRemote ? src : null);
	const served = useServedPdf(host, refusal === true ? src : null);

	const open = (): boolean => {
		if (isRemote) {
			host.links.openUrl(src);
			return true;
		}
		host.files?.open?.(src);
		return host.files?.open != null;
	};
	const reveal = (): boolean => {
		if (isRemote) {
			host.links.openUrl(src);
			return true;
		}
		host.files?.reveal?.(src);
		return host.files?.reveal != null;
	};

	useBlockAction(rootRef, (id) => {
		switch (id) {
			case 'open':
				return src !== '' && open();
			case 'reveal':
				return reveal();
			case 'caption':
				setIsCaptioning(true);
				return src !== '';
			case 'replace':
				setIsReplacing(true);
				return true;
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
					kind={PDF_KIND}
					host={host}
					readOnly={readOnly}
					isNew={isNew || isReplacing}
					onPick={(next) => {
						setIsReplacing(false);
						setAttrs({ src: next, alt: alt !== '' ? alt : fileName(next) });
					}}
					onClose={isReplacing ? () => setIsReplacing(false) : undefined}
				/>
			</figure>
		);
	}

	return (
		<figure ref={rootRef} className="kioku-media">
			<div
				className="kioku-media-box kioku-pdf-box"
				data-resizing={drag.isDragging ? '' : undefined}
			>
				<div className="kioku-media-frame kioku-pdf-frame">
					{refusal === true && served !== null ? (
						// The app's copy, once it is served; nothing before, so the card never flashes first
						<iframe src={served} title={name} style={{ height: drag.height }} />
					) : refusal === true ? (
						<div style={{ height: drag.height }}>
							<FrameWaiting
								mark={FileTextIcon}
								name={name}
								why="The site doesn't let other apps show this PDF. It opens in the browser."
							>
								<Button size="regular" onClick={open}>
									<ExternalLinkIcon />
									Open in browser
								</Button>
							</FrameWaiting>
						</div>
					) : (
						// Drawn once the site is known to allow it, so a refused frame never shows blank first
						<iframe
							src={refusal === false ? url : undefined}
							title={name}
							style={{ height: drag.height }}
						/>
					)}
					{!readOnly ? <HeightHandle onPointerDown={drag.start} /> : null}
					<BlockToolbar onMore={readOnly ? undefined : openMenu}>
						{!readOnly ? (
							<ToolbarButton
								label="Caption"
								shortcut={keysLabel(CAPTION_ACTION.keys)}
								onClick={() => setIsCaptioning(true)}
							>
								<CaptionsIcon />
							</ToolbarButton>
						) : null}
						<ToolbarButton label={isRemote ? 'View original' : 'Open'} onClick={open}>
							<ExternalLinkIcon />
						</ToolbarButton>
						{!isRemote && host.files?.reveal != null ? (
							<ToolbarButton label="Reveal in Finder" onClick={reveal}>
								<FolderOpenIcon />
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
		</figure>
	);
};

/**
 * Where the app serves the PDF at `url`, whose site refuses frames: `undefined` while it is asked, `null` when it
 * can't be, so the block says so instead
 */
function useServedPdf(
	host: TBlockPartProps['host'],
	url: string | null
): string | null | undefined {
	const serve = host.web?.frames.pdf;
	const [answer, setAnswer] = React.useState<{ url: string; served: string | null } | null>(null);
	React.useEffect(() => {
		if (url == null || serve == null) {
			return;
		}
		let isLive = true;
		void serve(url).then((served) => {
			if (isLive) {
				setAnswer({ url, served });
			}
		});
		return () => {
			isLive = false;
		};
	}, [url, serve]);
	if (url == null || serve == null) {
		return null;
	}
	return answer?.url === url ? answer.served : undefined;
}

// Notion's PDF block opens about this tall; the bar under it makes it taller or shorter
const DEFAULT_HEIGHT = 480;

const PDF_KIND: TMediaKind = {
	icon: FileTextIcon,
	label: 'Embed a PDF',
	width: 300,
	upload: { button: 'Choose a PDF', accept: 'application/pdf,.pdf' },
	link: {
		placeholder: 'Paste a path in the workspace…',
		button: 'Embed PDF',
		hint: 'Works with a PDF in the workspace'
	}
};

/**
 * PDF: an image's form naming a PDF, `![report.pdf](Page/report.pdf "caption") {height=600}`, shown in the
 * window's PDF viewer. A plain link to one, `[report.pdf](…)`, is a file row instead.
 */
export const pdf = defineBlock({
	id: 'pdf',
	label: 'PDF',
	description:
		'A PDF shown in the page at the height it was dragged to, written as an image whose file is a PDF.',
	examples: ['![Lease](Flat/lease.pdf) {height=600}\n'],
	icon: 'file-text',
	markdown: { native: 'image', extensions: ['pdf'] },
	content: 'none',
	attrs: {
		src: { type: 'string', default: '' },
		alt: { type: 'string', default: '' },
		title: { type: 'string', default: '' },
		height: { type: 'number' }
	},
	group: 'Media',
	slash: [{ id: 'pdf', label: 'PDF', keywords: ['document', 'preview', 'embed'] }],
	actions: [
		{ id: 'open', label: 'Open', icon: 'external-link', hint: 'Space', primary: true },
		{ id: 'reveal', label: 'Reveal in Finder', icon: 'folder-open' },
		CAPTION_ACTION,
		{ id: 'replace', label: 'Replace', icon: 'replace' },
		{ id: 'copy-path', label: 'Copy path', icon: 'link-2' }
	],
	files: {
		accept: 'application/pdf,.pdf',
		nameAs: 'alt'
	},
	view: {
		className: 'kk-pdf kk-media',
		preview: PdfPart,
		handle: { top: '.kioku-media-box, .kioku-media-bar' }
	}
});
