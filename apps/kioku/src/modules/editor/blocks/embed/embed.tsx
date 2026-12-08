import React from 'react';
import {
	AppWindowIcon,
	Button,
	CaptionsIcon,
	copyText,
	ExternalLinkIcon,
	EyeIcon,
	FrameIcon,
	GlobeIcon,
	MapIcon,
	PlayIcon,
	SpotifyIcon,
	SquarePlayIcon,
	toasts,
	ToolbarButton,
	WifiOffIcon,
	YouTubeIcon,
	type TIcon
} from '@/components';
import { keysLabel } from '@/lib';
import {
	CAPTION_ACTION,
	defineBlock,
	useBlockAction,
	type TBlockPartProps,
	type TFrameLoading
} from '../../spec';
import { BlockToolbar } from '../media/BlockToolbar';
import { FrameWaiting, useFrameRefusal } from '../media/FrameWaiting';
import { HeightHandle, useHeightDrag } from '../media/HeightHandle';
import { useLinkPreview } from '../media/link-preview';
import { MediaCaption } from '../media/MediaCaption';
import { MediaPlaceholder, type TMediaKind } from '../media/MediaPlaceholder';
import { useWidthDrag, WidthHandles } from '../media/WidthHandles';
import { anyEmbed, hostOf, knownEmbed, type TEmbedTarget } from './providers';

/**
 * Another site's page in this one, as Notion's embeds: a video, a map, a playlist or any page made with `/embed`, in
 * a sandboxed frame that loads as it comes into view, or on a click when Preferences say so. A video, YouTube, Vimeo
 * or Loom, keeps its shape and is the site's own player; YouTube plays through the app's own page on `127.0.0.1`,
 * which gives it the Referer it asks for. Anything else has a height the bar under it drags. The pills on its sides
 * drag its width, centered, as an image's do. An embed that waits says why, see `EmbedWaiting`, and so does a page
 * whose site refuses to be framed, which opens in the browser instead of showing blank.
 */
const EmbedPart: React.FC<TBlockPartProps> = (props) => {
	const { host, readOnly, isNew, imageUrl, openMenu, select, attrs, setAttrs } = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const [isEditing, setIsEditing] = React.useState(false);
	const [isCaptioning, setIsCaptioning] = React.useState(false);
	const preview = useLinkPreview(props, 'embed');
	const { settings, url } = preview;
	const target = React.useMemo(() => anyEmbed(url), [url]);
	const text = (key: string): string => settings?.[key] ?? '';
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
					host.links.openUrl(url);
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

	// Nothing until the fence's settings are read, so a block with a link never shows its empty state
	if (settings == null) {
		return <div ref={rootRef} className="kioku-media" />;
	}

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
					<Button
						variant="bare"
						size="auto"
						// embed.css draws the card
						className="kioku-embed-card border-0 whitespace-normal"
						onClick={() => host.links.openUrl(url)}
					>
						<AppWindowIcon aria-hidden />
						<span className="kioku-embed-card-title">{hostOf(url)}</span>
						<span className="kioku-embed-note">Opens in the browser</span>
					</Button>
				) : (
					<EmbedFrame
						key={url}
						target={target}
						url={url}
						title={text('title')}
						poster={text('image') !== '' ? imageUrl(text('image')) : ''}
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

/**
 * An embed's frame at its shape: the site's page once the setting, the network and the site let it load, and from
 * then on whatever they do; before that `EmbedWaiting`, or nothing for the moment YouTube's player page is asked for
 */
const EmbedFrame: React.FC<TFrameProps> = (props) => {
	const {
		target,
		url,
		title,
		poster,
		height,
		host,
		readOnly,
		openMenu,
		onCaption,
		onHeight,
		handles
	} = props;
	const loading = useFrameLoading(host);
	const isOnline = useOnline();
	const player = usePlayer(target, host);
	const [isAsked, setIsAsked] = React.useState(false);
	const [hasLoaded, setHasLoaded] = React.useState(false);
	// A map's height follows its width until the person drags it, as Notion's
	const isFromWidth = height == null && target.startRatio != null;
	const drag = useHeightDrag(
		isFromWidth ? null : (height ?? target.height),
		target.height,
		onHeight
	);
	const name = title !== '' ? title : hostOf(url);
	// A click plays a video at once; one that loads as it comes into view waits for its own play button
	const src = player === undefined ? undefined : target.frame({ player, autoplay: isAsked });
	const wouldLoad = src != null && isOnline && (loading === 'auto' || isAsked);
	// A page of any site may refuse frames, asked as it would load; the sites Kioku knows are framed as they allow
	const refusal = useFrameRefusal(host, wouldLoad && target.id === 'web' ? src : null);
	const waiting: TWaiting | null =
		src === undefined
			? null
			: src === null || refusal === true
				? 'refused'
				: !isOnline
					? 'offline'
					: loading === 'click' && !isAsked
						? 'click'
						: null;
	// Once loaded, a frame stays, whatever the network or the setting does next
	if (src != null && waiting == null && refusal === false && !hasLoaded) {
		setHasLoaded(true);
	}
	const isShown =
		src != null && refusal !== true && (hasLoaded || (waiting == null && refusal === false));
	const hasShape = target.ratio != null;

	return (
		<div className="kioku-embed-stage">
			<div
				className="kioku-media-frame kioku-embed-frame"
				data-video={target.isVideo && isShown ? '' : undefined}
				data-resizing={drag.isDragging ? '' : undefined}
				style={
					hasShape
						? { aspectRatio: String(target.ratio) }
						: isFromWidth && !drag.isDragging
							? { aspectRatio: String(target.startRatio) }
							: { height: drag.height }
				}
			>
				{isShown ? (
					<iframe src={src} title={name} loading="lazy" {...FRAME_ATTRS} />
				) : waiting != null ? (
					<EmbedWaiting
						target={target}
						name={name}
						poster={poster}
						waiting={waiting}
						onLoad={() => setIsAsked(true)}
						onOpen={() => host.links.openUrl(url)}
						onSettings={host.web?.frames.openSettings}
					/>
				) : null}
				{!hasShape && !readOnly ? <HeightHandle onPointerDown={drag.start} /> : null}
				{handles}
			</div>
			{/* Under the frame's corner, not over it, where the site draws its own title and controls */}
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
	/** A video's poster as the window loads it, `''` without one */
	poster: string;
	/** The height the person dragged a frame without a shape to, `null` for the site's */
	height: number | null;
	host: TBlockPartProps['host'];
	readOnly: boolean;
	openMenu: (anchor: HTMLElement) => void;
	onCaption: () => void;
	onHeight: (height: number | undefined) => void;
	/** The pills that drag the embed's width */
	handles: React.ReactNode;
}

/** Why an embed hasn't loaded: Preferences say on click, this Mac is offline, or the site can't show here */
type TWaiting = 'click' | 'offline' | 'refused';

/**
 * An embed that waits, in its frame's place, `FrameWaiting`: the site's mark beside the embed's name and where it
 * comes from while it waits for a click, else why it waits; then what to do, the same for every kind of embed. Media
 * plays and everything else shows, each action with its icon. A video shows its poster behind, kept beside the page.
 */
const EmbedWaiting: React.FC<TEmbedWaitingProps> = (props) => {
	const { target, name, poster, waiting, onLoad, onOpen, onSettings } = props;
	const isMedia = target.isVideo || target.id === 'spotify';
	const plays = isMedia ? 'plays' : 'loads';
	return (
		<FrameWaiting
			mark={MARKS[target.id] ?? GlobeIcon}
			name={name}
			poster={poster}
			why={
				waiting === 'offline' ? (
					<>
						<WifiOffIcon aria-hidden />
						You're offline. The {target.noun} {plays} when you're back online.
					</>
				) : waiting === 'refused' ? (
					isMedia ? (
						`Couldn't play the ${target.noun} here. It plays in the browser.`
					) : (
						`The site doesn't let other apps show this ${target.noun}. It opens in the browser.`
					)
				) : (
					target.site
				)
			}
		>
			{waiting === 'offline' ? null : (
				<>
					{waiting === 'refused' ? (
						<Button size="regular" onClick={onOpen}>
							<ExternalLinkIcon />
							Open in browser
						</Button>
					) : (
						<Button size="regular" onClick={onLoad}>
							{isMedia ? <PlayIcon /> : <EyeIcon />}
							{isMedia ? 'Play' : 'Show'} {target.noun}
						</Button>
					)}
					{waiting === 'click' && onSettings != null ? (
						<Button variant="ghost" size="regular" onClick={onSettings}>
							Change in Settings
						</Button>
					) : null}
				</>
			)}
		</FrameWaiting>
	);
};

interface TEmbedWaitingProps {
	target: TEmbedTarget;
	name: string;
	poster: string;
	waiting: TWaiting;
	onLoad: () => void;
	onOpen: () => void;
	/** Opens Settings at Load embeds; left out, no link to it shows */
	onSettings?: () => void;
}

/** Each site's mark where Kioku has one, else a mark for its kind; a page without either shows a globe */
const MARKS: Record<string, TIcon> = {
	youtube: YouTubeIcon,
	spotify: SpotifyIcon,
	vimeo: SquarePlayIcon,
	loom: SquarePlayIcon,
	maps: MapIcon,
	figma: FrameIcon
};

/**
 * When frames load, as the person set it on this device; without the web capability, only on a click, so the page
 * contacts no other site unasked
 */
function useFrameLoading(host: TBlockPartProps['host']): TFrameLoading {
	const loading = host.web?.frames.loading;
	return React.useSyncExternalStore(
		loading?.watch ?? watchNothing,
		() => loading?.get() ?? 'click'
	);
}

function watchNothing(): () => void {
	return () => {};
}

/**
 * Where YouTube's player page is, as `TEmbedTarget.frame` takes it: `undefined` while asked for, `null` for a site
 * that needs none or when the page isn't there
 */
function usePlayer(target: TEmbedTarget, host: TBlockPartProps['host']): string | null | undefined {
	const needs = target.id === 'youtube';
	const [player, setPlayer] = React.useState<string | null | undefined>(needs ? undefined : null);
	React.useEffect(() => {
		if (!needs) {
			return;
		}
		let isLive = true;
		void (host.web?.frames.playerOrigin() ?? Promise.resolve(null)).then((origin) => {
			if (isLive) {
				setPlayer(origin);
			}
		});
		return () => {
			isLive = false;
		};
	}, [needs, host]);
	return player;
}

const Toolbar: React.FC<
	Pick<TFrameProps, 'url' | 'host' | 'readOnly' | 'openMenu' | 'onCaption'>
> = (props) => {
	const { url, host, readOnly, openMenu, onCaption } = props;
	return (
		<BlockToolbar onMore={readOnly ? undefined : openMenu}>
			{!readOnly ? (
				<ToolbarButton
					label="Caption"
					shortcut={keysLabel(CAPTION_ACTION.keys)}
					onClick={onCaption}
				>
					<CaptionsIcon />
				</ToolbarButton>
			) : null}
			<ToolbarButton label="Open in browser" onClick={() => host.links.openUrl(url)}>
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
 * `frame-src` never allows, see docs/decisions/content-security-policy.md. Only flags WebKit knows, which logs an
 * error for any other, such as `allow-presentation`.
 */
const FRAME_ATTRS = {
	sandbox:
		'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms',
	allow: 'autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write',
	allowFullScreen: true,
	referrerPolicy: 'strict-origin-when-cross-origin'
} as const;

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
	description:
		"Another site's page, such as a video or a map, in a frame that loads as it comes into view or on a click.",
	examples: [
		'```kioku-embed@1 {align=left width=560 height=315}\nurl: https://www.youtube.com/watch?v=aqz-KE-bpKQ\ncaption: The opening scene\n```\n'
	],
	icon: 'app-window',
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
		{ id: 'open', label: 'Open in browser', icon: 'external-link', hint: 'Space', primary: true },
		{ id: 'edit-link', label: 'Edit link', icon: 'pencil' },
		{ id: 'refresh', label: 'Refresh preview', icon: 'refresh-cw' },
		CAPTION_ACTION,
		{ id: 'copy-link', label: 'Copy link', icon: 'link-2' }
	],
	// The paste menu offers an embed only for a site Kioku knows; `/embed` takes any https page
	fromUrl: {
		label: (url) => knownEmbed(url)?.label ?? null
	},
	view: {
		className: 'kk-embed kk-media',
		preview: EmbedPart,
		handle: { top: '.kioku-media-box, .kioku-media-bar' }
	}
});
