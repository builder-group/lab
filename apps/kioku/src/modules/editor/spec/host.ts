import type React from 'react';
import { appConfig } from '@/environment/configs';

/**
 * Everything blocks get from the rest of the app, the one way they reach pages, databases and media.
 * A block never imports another app module, so a block could later come from outside the app.
 */
export interface TBlockHost {
	/** Opens a `[[link]]` as written */
	openLink: (value: string) => void;
	/** Opens a web link, such as a linked image's or file's `https://…`, in the browser */
	openUrl: (url: string) => void;
	/**
	 * Calls `onIcon` with the icon of the page a `[[link]]` points at, `null` when it has none or doesn't exist, or
	 * how many pages it may mean when more than one fits, and again whenever that changes, until the returned
	 * function is called
	 */
	watchLinkIcon: (value: string, onIcon: (icon: TLinkIcon | null) => void) => () => void;
	/** The database module's view of a database, from a database view block's settings */
	DatabaseView: React.FC<TDatabaseViewProps>;
	/**
	 * Saves a file beside the page, as a pasted image is, and answers how the page links it, such as `Trip/photo.png`;
	 * left out, media blocks take links only
	 */
	addFile?: (file: File) => Promise<string>;
	/** Shows a file the page links, written as `src`, in Finder; left out, a web link opens in the browser */
	revealFile?: (src: string) => void;
}

/**
 * A page's icon: an emoji, or an image by a URL that loads it. For a link that more than one page fits, how many,
 * which the link shows as a quiet chip that asks which one is meant. `none` for a link that shows no icon, such as to
 * a database without one.
 */
export type TLinkIcon =
	{ emoji: string } | { image: string } | { ambiguous: number } | { none: true };

/** What a database view block's view gets: its settings as written, and the page it is on */
export interface TDatabaseViewProps {
	/** The ` ```kioku-view ` block's YAML */
	source: string;
	isSelected: boolean;
	onSourceChange: (source: string) => void;
	onRemove: () => void;
	/** The page showing the block, which `this` in its settings means */
	pagePath: string;
	readOnly: boolean;
}

/** The `/` menu's groups, in its order */
/** The `/` menu's group of the app's own blocks, named after the app */
export const APP_BLOCK_GROUP = appConfig.name;

/** The `/` menu's groups */
export type TBlockGroup = 'Basic blocks' | 'Media' | typeof APP_BLOCK_GROUP;
