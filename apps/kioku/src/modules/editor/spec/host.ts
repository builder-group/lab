import type React from 'react';
import { appConfig } from '@/environment/configs';

/**
 * Everything blocks get from the rest of the app, the one way they reach pages, files, the web and databases, split
 * into capabilities. A capability names what it does for any block, never which block asks, and one a place can't
 * give, such as files in a review's read-only part, is left out, so a block shows what it can without it. A block
 * never imports another app module, so a block could later come from outside the app, granted only the capabilities
 * it declares.
 */
export interface TBlockHost {
	links: TLinksCapability;
	settings: TSettingsCapability;
	files?: TFilesCapability;
	web?: TWebCapability;
	database?: TDatabaseCapability;
}

/** Pages a `[[link]]` names, and web links */
export interface TLinksCapability {
	/** Opens the page a `[[link]]` names by its target, the part before `#` and `|` as the engine read it */
	openPage: (target: string) => void;
	/** Opens a web link, such as a linked image's or file's `https://…`, in the browser */
	openUrl: (url: string) => void;
	/**
	 * Calls `onIcon` with the icon of the page a `[[link]]`'s target names, `null` when it has none or doesn't exist, or
	 * how many pages it may mean when more than one fits, and with that page's title as it shows, which a link
	 * without a label shows (the body spec's "Page links"), `null` while it names no one page. Again whenever that
	 * changes, until the returned function is called.
	 */
	watchIcon: (
		target: string,
		onIcon: (icon: TLinkIcon | null, title: string | null) => void
	) => () => void;
}

/** A fenced block's YAML, read and changed by the format's writer, never by the window */
export interface TSettingsCapability {
	/** The settings of a fenced block's YAML `body`, as their text, as the format reads them */
	read: (body: string) => Promise<Record<string, string>>;
	/**
	 * `body`, the YAML of the fenced block `name`, such as `bookmark` or `acme-chart@1`, with `change` written into it:
	 * a key with text set, one with `null` or `''` removed, every other line kept
	 */
	write: (name: string, body: string, change: Record<string, string | null>) => Promise<string>;
}

/** Files beside the page, which a block links by `src` as the page writes it; each is left out where it can't be */
export interface TFilesCapability {
	/**
	 * Saves a file beside the page, as a pasted image is, and answers how the page links it, such as `Trip/photo.png`,
	 * or `null` when it was refused, as a file too large for the backup is, which the app has said; left out, media
	 * blocks take links only
	 */
	add?: (file: File) => Promise<string | null>;
	/** Shows a linked file in Finder; left out, a web link opens in the browser */
	reveal?: (src: string) => void;
	/** Opens a linked file in its default app, such as a PDF in Preview */
	open?: (src: string) => void;
	/** A linked file's size and whether it can go to the backup, `null` when it isn't there */
	info?: (src: string) => Promise<TFileInfo | null>;
}

/** Other sites: what a page says about itself, and frames that show one */
export interface TWebCapability {
	/**
	 * What the page at `url` says about itself, fetched once as a block is made from it, with the images `keep` names
	 * kept beside the page. Refresh preview names the image the block had as `replacing`, which the new one takes the
	 * place of. Left out, blocks show the link's host.
	 */
	preview?: (url: string, keep: TPreviewImages, replacing?: string) => Promise<TLinkPreview>;
	frames: TFramesCapability;
}

/**
 * The images a preview keeps beside the page: none, a card's image and the site's icon, or a poster as large as a
 * frame, which shows before the frame loads
 */
export type TPreviewImages = 'none' | 'card' | 'poster';

/** Frames of other sites in a page, and when they load */
export interface TFramesCapability {
	/** When frames load, as the person set it on this device: as they come into view, or only on a click */
	loading: TWatched<TFrameLoading>;
	/**
	 * The origin of the page the app serves for sites that play only in a page with an address, as YouTube does,
	 * `http://127.0.0.1:<port>`, or `null` when it isn't running, so such a site opens in the browser instead
	 */
	playerOrigin: () => Promise<string | null>;
	/** Opens the setting of when frames load, which a frame waiting for a click links; left out, it links nothing */
	openSettings?: () => void;
}

export type TFrameLoading = 'auto' | 'click';

/** A value the app keeps, read now and watched for changes, as `React.useSyncExternalStore` takes it */
export interface TWatched<T> {
	get: () => T;
	/** Calls `listener` after each change, until the returned function is called */
	watch: (listener: () => void) => () => void;
}

/** A database's rows, as the database module shows them */
export interface TDatabaseCapability {
	/** The database module's view of a database, from a ` ```kioku-view ` block's settings */
	View: React.FC<TDatabaseViewProps>;
}

/** A file a page links, as a file block shows it */
export interface TFileInfo {
	size: number;
	/** Too large for GitHub, so it stays on this Mac */
	isOnlyHere: boolean;
}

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
