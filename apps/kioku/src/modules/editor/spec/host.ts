import type React from 'react';
import { appConfig } from '@/environment/configs';

/**
 * Everything blocks get from the rest of the app, the one way they reach pages, databases and media.
 * A block never imports another app module, so a block could later come from outside the app.
 */
export interface TBlockHost {
	/** Opens the page a `[[link]]` names by its target, the part before `#` and `|` as the engine read it */
	openLink: (target: string) => void;
	/** Opens a web link, such as a linked image's or file's `https://…`, in the browser */
	openUrl: (url: string) => void;
	/**
	 * Calls `onIcon` with the icon of the page a `[[link]]`'s target names, `null` when it has none or doesn't exist, or
	 * how many pages it may mean when more than one fits, and with that page's title as it shows, which a link
	 * without a label shows (the body spec's "Page links"), `null` while it names no one page. Again whenever that changes, until the
	 * returned function is called.
	 */
	watchLinkIcon: (
		target: string,
		onIcon: (icon: TLinkIcon | null, title: string | null) => void
	) => () => void;
	/** The database module's view of a database, from a database view block's settings */
	DatabaseView: React.FC<TDatabaseViewProps>;
	/**
	 * Saves a file beside the page, as a pasted image is, and answers how the page links it, such as `Trip/photo.png`,
	 * or `null` when it was refused, as a file too large for the backup is, which the app has said; left out, media
	 * blocks take links only
	 */
	addFile?: (file: File) => Promise<string | null>;
	/** Shows a file the page links, written as `src`, in Finder; left out, a web link opens in the browser */
	revealFile?: (src: string) => void;
	/** Opens a file the page links, written as `src`, in its default app, such as a PDF in Preview */
	openFile?: (src: string) => void;
	/** The size of a file the page links as `src` and whether it can go to the backup, `null` when it isn't there */
	fileInfo?: (src: string) => Promise<TFileInfo | null>;
	/**
	 * What the page at `url` says about itself, fetched once as a bookmark, an embed or a mention is made, with a
	 * bookmark's image and icon and an embed's poster kept beside the page; left out, blocks show the link's host.
	 * Refresh preview names the image the block had as `replacing`, which the new one takes the place of.
	 */
	linkPreview?: (url: string, purpose: TPreviewFor, replacing?: string) => Promise<TLinkPreview>;
	/** The settings of a fenced block such as a bookmark, `body` its YAML, as their text, as the format reads them */
	blockSettings: (body: string) => Promise<Record<string, string>>;
	/**
	 * `body`, the YAML of the fenced block `name`, such as `bookmark`, with `change` written into it by the format's
	 * writer: a key with text set, one with `null` or `''` removed, every other line kept
	 */
	withBlockSettings: (
		name: string,
		body: string,
		change: Record<string, string | null>
	) => Promise<string>;
	/**
	 * Where the app serves the page that plays YouTube videos, `http://127.0.0.1:<port>`, or `null` when it isn't
	 * running, so a video opens in the browser instead
	 */
	videoPlayer?: () => Promise<string | null>;
	/** Opens Settings at Load embeds, which an embed waiting for a click links; left out, it links nothing */
	openEmbedSettings?: () => void;
}

/** A file a page links, as a file block shows it */
export interface TFileInfo {
	size: number;
	/** Too large for GitHub, so it stays on this Mac */
	isOnlyHere: boolean;
}

export type TPreviewFor = 'mention' | 'bookmark' | 'embed';

/** What a web page says about itself, with its image and icon named as the page links them */
export interface TLinkPreview {
	title: string | null;
	description: string | null;
	image: string | null;
	icon: string | null;
}

/**
 * A page's icon: an emoji, or an image by a URL that loads it. For a link that more than one page fits, how many,
 * which the link shows as a quiet chip that asks which one is meant. `none` for a link that shows no icon, such as to
 * a database without one.
 */
export type TLinkIcon =
	{ emoji: string } | { image: string } | { ambiguous: number } | { database: true };

/** What a database view block's view gets: its settings as written, and the page it is on */
export interface TDatabaseViewProps {
	/** The ` ```kioku-view ` block's YAML */
	source: string;
	isSelected: boolean;
	onSourceChange: (source: string) => void;
	onRemove: () => void;
	/** The page showing the block, which `$this` in its settings means */
	pagePath: string;
	readOnly: boolean;
}

/** The `/` menu's group of the app's own blocks, named after the app */
export const APP_BLOCK_GROUP = appConfig.name;

/**
 * A `/` menu group, such as `Basic blocks` or `Media`; a group the built-ins don't name follows theirs, see
 * `blockGroups`
 */
export type TBlockGroup = string;
