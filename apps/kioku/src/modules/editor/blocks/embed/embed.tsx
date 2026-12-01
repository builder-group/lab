import React from 'react';
import {
	AppWindowIcon,
	CaptionsIcon,
	copyText,
	ExternalLinkIcon,
	Link2Icon,
	PencilIcon,
	PlayIcon,
	RefreshCwIcon,
	toasts,
	WifiOffIcon
} from '@/components';
import { defineBlock, useBlockAction, useEmbedLoading, type TBlockPartProps } from '../../spec';
import { BlockToolbar, ToolbarButton } from '../media/BlockToolbar';
import { HeightHandle, useHeightDrag } from '../media/HeightHandle';
import { useLinkPreview } from '../media/link-preview';
import { MediaCaption } from '../media/MediaCaption';
import { MediaPlaceholder, type TMediaKind } from '../media/MediaPlaceholder';
import { writeSettings } from '../media/settings';
import { useWidthDrag, WidthHandles } from '../media/WidthHandles';
import { anyEmbed, hostOf, knownEmbed, type TEmbedTarget } from './providers';

/**
 * Another site's page in this one, as Notion's embeds. A video, YouTube, Vimeo or Loom, shows its poster, kept beside
 * the page, and loads its player on a click; YouTube plays through the app's own page on `127.0.0.1`, which gives it
 * the Referer it asks for, and opens in the browser when that page isn't there. Anything else, a map, a playlist or
 * a page made with `/embed`, is live content: it loads as it scrolls into view, or on a click when Preferences say
 * so, in a sandboxed frame whose height the bar under it drags. The pills on its sides drag its width, centered, as an
 * image's do. Offline, the block keeps its poster and says so.
 */
const EmbedPart: React.FC<TBlockPartProps> = (props) => {
	const { host, readOnly, isNew, imageUrl, openMenu, select, attrs, setAttrs } = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const [isEditing, setIsEditing] = React.useState(false);
	const [isCaptioning, setIsCaptioning] = React.useState(false);
	const preview = useLinkPreview(props, 'embed', ORDER);
	const { settings, url } = preview;
	const target = React.useMemo(() => anyEmbed(url), [url]);
	const text = (key: string): string => {
		const value = settings[key];
		return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
	};
	const caption = text('caption');
	const boxRef = React.useRef<HTMLDivElement>(null);
	// Narrower than the page when dragged so, centered as Notion's. The frame's size is presentation, so it is the
	// block's `{width=… height=…}`, not its settings.
	const drag = useWidthDrag(boxRef, true, MIN_WIDTH, (next) => setAttrs({ width: next }));
	const width = drag.width ?? (typeof attrs['width'] === 'number' ? attrs['width'] : null);
	const handles = readOnly ? null : <WidthHandles onPointerDown={drag.start} />;

	useBlockAction(rootRef, (id) => {
		switch (id) {
			case 'open':
				if (url !== '') {
					host.openUrl(url);
				}
				return url !== '';
			case 'edit-link':
				setIsEditing(true);
				return true;
			case 'refresh':
				preview.refresh();
				return url !== '';
			case 'caption':
				setIsCaptioning(true);
				return url !== '';
			case 'copy-link':
				void copyText(url, 'link');
				return url !== '';
			default:
				return false;
		}
	});

	if (url === '' || isEditing) {
		return (
			<div ref={rootRef} className="kioku-media">
				<MediaPlaceholder
					kind={EMBED_KIND}
					host={host}
					readOnly={readOnly}
					isNew={isNew || isEditing}
					initialLink={isEditing ? url : ''}
					onPick={(next) => {
						if (anyEmbed(next) == null) {
							toasts.add({
								title: "Couldn't embed this link",
								description: 'An embed shows a page whose address starts with https://.'
							});
							return;
						}
						setIsEditing(false);
						if (next !== url) {
							preview.setLink(next);
						}
					}}
					onClose={isEditing ? () => setIsEditing(false) : undefined}
				/>
			</div>
		);
	}

	return (
		<div ref={rootRef} className="kioku-media">
			<div
				ref={boxRef}
				className="kioku-media-box kioku-embed-box"
				style={width != null ? { width } : undefined}
				data-resizing={drag.width != null ? '' : undefined}
			>
				{target == null ? (
					<button type="button" className="kioku-embed-card" onClick={() => host.openUrl(url)}>
						<AppWindowIcon aria-hidden />
						<span className="kioku-embed-card-title">{hostOf(url)}</span>
						<span className="kioku-embed-note">Opens in the browser</span>
					</button>
				) : target.isVideo ? (
					<VideoFrame
						key={url}
						target={target}
						url={url}
						title={text('title')}
						poster={text('image') !== '' ? imageUrl(text('image')) : ''}
						host={host}
						readOnly={readOnly}
						openMenu={openMenu}
						onCaption={() => setIsCaptioning(true)}
						handles={handles}
					/>
				) : (
					<LiveFrame
						key={url}
						target={target}
						url={url}
						title={text('title')}
						height={typeof attrs['height'] === 'number' ? attrs['height'] : null}
						host={host}
						readOnly={readOnly}
						openMenu={openMenu}
						onCaption={() => setIsCaptioning(true)}
						onHeight={(height) => setAttrs({ height })}
						handles={handles}
					/>
				)}
				<MediaCaption
					value={caption}
					isEditing={isCaptioning}
					readOnly={readOnly}
					onDone={(next) => {
						setIsCaptioning(false);
						if (next !== caption) {
							preview.set({ caption: next });
						}
					}}
					onEscape={select}
				/>
			</div>
		</div>
	);
};

/** A video's poster with a play button, which loads the player in its place */
const VideoFrame: React.FC<TFrameProps & { poster: string }> = (props) => {
	const { target, url, title, poster, host, readOnly, openMenu, onCaption, handles } = props;
	const isOnline = useOnline();
	const [frame, setFrame] = React.useState<string | null>(null);
	const [isOfflineNoted, setIsOfflineNoted] = React.useState(false);
	const name = title !== '' ? title : hostOf(url);

	const play = async (): Promise<void> => {
		if (!navigator.onLine) {
			setIsOfflineNoted(true);
			return;
		}
		const player = target.id === 'youtube' ? ((await host.videoPlayer?.()) ?? null) : null;
		const src = target.frame(player);
		if (src == null) {
			host.openUrl(url);
			return;
		}
		setFrame(src);
	};

	return (
		<>
			<div
				className="kioku-media-frame kioku-embed-frame"
				data-video=""
				style={{ aspectRatio: String(target.ratio ?? 16 / 9) }}
			>
				{frame != null ? (
					<iframe src={frame} title={name} {...FRAME_ATTRS} />
				) : (
					<button
						type="button"
						className="kioku-embed-poster"
						aria-label={`Play “${name}”`}
						onClick={() => void play()}
					>
						{poster !== '' ? (
							<img src={poster} alt="" draggable={false} />
						) : (
							<span className="kioku-embed-card-title">{name}</span>
						)}
						<span className="kioku-embed-play">
							<PlayIcon aria-hidden />
						</span>
					</button>
				)}
				{handles}
				<Toolbar
					url={url}
					host={host}
					readOnly={readOnly}
					openMenu={openMenu}
					onCaption={onCaption}
				/>
			</div>
			{isOfflineNoted && !isOnline && frame == null ? (
				<p className="kioku-embed-note" role="status">
					<WifiOffIcon aria-hidden />
					You're offline. The video plays when you're back online.
				</p>
			) : null}
		</>
	);
};

/** Live content in a frame of its own height: as it scrolls into view, or once asked when Preferences say so */
const LiveFrame: React.FC<
	TFrameProps & { height: number | null; onHeight: (height: number | undefined) => void }
> = (props) => {
	const { target, url, title, height, host, readOnly, openMenu, onCaption, onHeight, handles } =
		props;
	const loading = useEmbedLoading();
	const isOnline = useOnline();
	const [isAsked, setIsAsked] = React.useState(false);
	const drag = useHeightDrag(height ?? target.height, target.height, onHeight);
	const name = title !== '' ? title : hostOf(url);
	const src = target.frame(null);
	const isShown = src != null && isOnline && (loading === 'auto' || isAsked);

	return (
		<div
			className="kioku-media-frame kioku-embed-frame"
			data-resizing={drag.isDragging ? '' : undefined}
			style={{ height: drag.height }}
		>
			{isShown ? (
				<iframe src={src} title={name} loading="lazy" {...FRAME_ATTRS} />
			) : (
				<div className="kioku-embed-card" data-centered="">
					<AppWindowIcon aria-hidden />
					<span className="kioku-embed-card-title">{name}</span>
					{!isOnline ? (
						<span className="kioku-embed-note">
							<WifiOffIcon aria-hidden />
							You're offline. It loads when you're back online.
						</span>
					) : (
						<button type="button" className="kioku-embed-load" onClick={() => setIsAsked(true)}>
							Load embed
						</button>
					)}
				</div>
			)}
			{!readOnly ? <HeightHandle onPointerDown={drag.start} /> : null}
			{handles}
			<Toolbar
				url={url}
				host={host}
				readOnly={readOnly}
				openMenu={openMenu}
				onCaption={onCaption}
			/>
		</div>
	);
};

interface TFrameProps {
	target: TEmbedTarget;
	url: string;
	title: string;
	host: TBlockPartProps['host'];
	readOnly: boolean;
	openMenu: (anchor: HTMLElement) => void;
	onCaption: () => void;
	/** The pills that drag the embed's width */
	handles: React.ReactNode;
}

const Toolbar: React.FC<
	Pick<TFrameProps, 'url' | 'host' | 'readOnly' | 'openMenu' | 'onCaption'>
> = (props) => {
	const { url, host, readOnly, openMenu, onCaption } = props;
	return (
		<BlockToolbar onMore={readOnly ? undefined : openMenu}>
			{!readOnly ? (
				<ToolbarButton label="Caption" shortcut="⌘⌥M" onClick={onCaption}>
					<CaptionsIcon />
				</ToolbarButton>
			) : null}
			<ToolbarButton label="Open in browser" onClick={() => host.openUrl(url)}>
				<ExternalLinkIcon />
			</ToolbarButton>
		</BlockToolbar>
	);
};

/** Whether this Mac has a network connection, as the window last heard */
function useOnline(): boolean {
	const [isOnline, setIsOnline] = React.useState(() => navigator.onLine);
	React.useEffect(() => {
		const update = (): void => setIsOnline(navigator.onLine);
		window.addEventListener('online', update);
		window.addEventListener('offline', update);
		return () => {
			window.removeEventListener('online', update);
			window.removeEventListener('offline', update);
		};
	}, []);
	return isOnline;
}

/**
 * Every embed's frame: scripts and the site's own storage run, popups leave for the browser, and nothing navigates
 * the window. `allow-same-origin` keeps a site's own origin, which maps, players and Figma need for their storage;
 * with scripts it would let a frame lift its own sandbox only if it were the window's origin, which the window's
 * `frame-src` never allows, see docs/decisions/content-security-policy.md.
 */
const FRAME_ATTRS = {
	sandbox:
		'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation',
	allow: 'autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write',
	allowFullScreen: true,
	referrerPolicy: 'strict-origin-when-cross-origin'
} as const;

// The order Kioku writes an embed's keys in
const ORDER = ['url', 'title', 'image', 'caption'];

const MIN_WIDTH = 160;

const EMBED_KIND: TMediaKind = {
	icon: AppWindowIcon,
	label: 'Embed anything',
	width: 400,
	link: {
		placeholder: 'Paste in https://…',
		button: 'Embed link',
		hint: 'Works with YouTube, Vimeo, Loom, Spotify, Google Maps, Figma and any https page'
	}
};

/**
 * Embed: a ```` ```kioku-embed@1 ```` fence with the link's `url:` as pasted, from which the frame is worked out, and
 * what was fetched as it was made, `title:` and a video's poster as `image:`, a file beside the page, and `caption:`.
 * Its attributes are `width` when narrower than the page and, for a frame without a fixed shape, `height`.
 */
export const embed = defineBlock({
	id: 'embed',
	label: 'Embed',
	icon: AppWindowIcon,
	markdown: { fence: 'embed' },
	content: 'none',
	attrs: { align: { type: 'string' }, width: { type: 'number' }, height: { type: 'number' } },
	group: 'Media',
	slash: [
		{
			id: 'embed',
			label: 'Embed',
			keywords: ['iframe', 'youtube', 'vimeo', 'spotify', 'maps', 'figma', 'loom', 'widget']
		}
	],
	actions: [
		{ id: 'open', label: 'Open in browser', icon: ExternalLinkIcon, hint: 'Space', primary: true },
		{ id: 'edit-link', label: 'Edit link', icon: PencilIcon },
		{ id: 'refresh', label: 'Refresh preview', icon: RefreshCwIcon },
		{ id: 'caption', label: 'Caption', icon: CaptionsIcon, hint: '⌘⌥M', keys: 'Mod-Alt-m' },
		{ id: 'copy-link', label: 'Copy link', icon: Link2Icon }
	],
	// The paste menu offers an embed only for a site Kioku knows; `/embed` takes any https page
	fromUrl: {
		label: (url) => knownEmbed(url)?.label ?? null,
		source: (url) => writeSettings('', { url }, ORDER)
	},
	view: {
		className: 'kk-embed kk-media',
		preview: EmbedPart,
		handle: { top: '.kioku-media-box, .kioku-media-bar' }
	}
});
