import type React from 'react';
import { type TActionPress } from '@/components';
import { appConfig } from '@/environment/configs';
import type { TBlockPanel } from './actions';
import type { TBlockPlaces } from './types';

/**
 * Everything blocks get from the rest of the app, the one way they reach pages, files, the web and databases, split
 * into capabilities. A capability names what it does for any block, never which block asks, and one a place can't
 * give, such as files in a review's read-only part, is left out, so a block shows what it can without it. A block
 * never imports another app module, so a block could later come from outside the app, granted only the capabilities
 * it declares.
 */
export interface TBlockHost {
	links: TLinksCapability;
	files?: TFilesCapability;
	web?: TWebCapability;
	database?: TDatabaseCapability;
	references?: TReferencesCapability;
	apps?: TAppsCapability;
}

/** The click on a link, whose ⌘, ⇧ and button say where its page opens */
export type TLinkPress = Pick<MouseEvent, 'metaKey' | 'shiftKey' | 'button'>;

/** Pages a `[[link]]` names, and web links */
export interface TLinksCapability {
	/**
	 * Opens the page a `[[link]]` names by its target, the part before `#` and `|` as the engine read it, and for a
	 * link to a block its anchor after it, `page#^id`, which opens the page at the block
	 */
	openPage: (target: string, press?: TLinkPress) => void;
	/** Reads the page a `[[link]]` names before it opens, as the button goes down on the link, so it shows at once */
	readPageAhead?: (target: string) => void;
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
	/**
	 * Whether the page at `url` refuses to be shown in a frame, as its answer's headers say, asked as a frame of it
	 * would load, so a block shows a placeholder that opens it in the browser rather than a blank frame; left out,
	 * frames load as they are
	 */
	refuses?: (url: string) => Promise<boolean>;
	/**
	 * Where the app serves a PDF on the web whose site refuses frames, so it shows in the window's PDF viewer as a
	 * workspace's PDF does; `null` when it can't, and left out, such a PDF shows a placeholder that opens it in the
	 * browser
	 */
	pdf?: (url: string) => Promise<string | null>;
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
	/** The database module's view of a database, from a ` ```kioku.view ` block's settings */
	View: React.FC<TDatabaseViewProps>;
}

/** The workspace's apps, whose blocks draw in a frame the apps module runs, see `docs/apps.md` */
export interface TAppsCapability {
	/** An app's block, or what a block of an app this workspace doesn't have shows */
	Block: React.FC<TAppBlockProps>;
}

/** What an app's block gets: its identity as written, its YAML, and the page it is on */
export interface TAppBlockProps {
	/** The fence's language, ```` example.habits.heatmap@1 ```` */
	identity: string;
	/** The fence's YAML, the block's data and the database it is connected to */
	source: string;
	onSourceChange: (source: string) => void;
	/** Puts the caret in the YAML, shown above the block, to edit it by hand */
	onEdit: () => void;
	isSelected: boolean;
	pagePath: string;
	/** The block's anchor, `^id` on its fence, which names this one block in its page; `null` until it has one */
	anchor: string | null;
	/** Gives the block an anchor, or answers the one it has; `null` where the page can't be changed */
	anchored: (() => Promise<string>) | null;
	readOnly: boolean;
	/** Its height before its page tells its own, in pixels */
	height: number | null;
	/** Its block menu's Settings › while it shows, which the block draws its settings into */
	settingsPanel: TBlockPanel | null;
	/** Opens its block menu at Settings ›, as its Set up does */
	onOpenSettings: () => void;
}

/**
 * Blocks that refer to blocks, by the anchors that name them (the body spec's section 8.4): a block's anchor for a
 * link to it, a synced block and its copies, and what an embed shows. Rust writes each change, so the editor never
 * makes an id; a block's place comes from its part's `place`. A change beyond an anchor answers a `TPageChange`,
 * which the editor takes as one step of its history.
 */
export interface TReferencesCapability {
	/** Gives the block at `at` an anchor, or answers the one it has, as Copy link to block does */
	anchor: (at: TBlockPlaces) => Promise<string>;
	/** Wraps the sibling blocks from the first to the last of `blocks` in a synced block */
	sync: (blocks: TBlockPlaces) => Promise<TPageChange>;
	/**
	 * Stops syncing: an embed's original's blocks take its place, and a synced block's own blocks, its anchor
	 * `anchor`, take its place and every copy's, as Notion's Unsync and Unsync all
	 */
	unsync: (at: TBlockPlaces, anchor: string | null) => Promise<TPageChange>;
	/**
	 * Deletes an original, its anchor `anchor`, after writing its blocks in place of every copy, as Notion's Delete and
	 * unsync copies
	 */
	deleteOriginal: (at: TBlockPlaces, anchor: string) => Promise<TPageChange>;
	/**
	 * Copies a link to the block anchored `anchor`, `[[page#^id]]`, or with `isEmbed` a copy of it that pastes as one,
	 * `![[page#^id]]`: the block of this page, or with `target` of the page that link target names; with no anchor,
	 * of the whole page
	 */
	copyLink: (link: { anchor: string | null; isEmbed: boolean; target?: string }) => void;
	/** The pages, other than this one, that show this page's block anchored `anchor`, as asked before deleting it */
	shownIn: (anchor: string) => Promise<string[]>;
	/**
	 * Notion's label in the bar over a synced block in its own page, "Editing original", which lists the pages showing
	 * this page's block anchored `anchor` and opens them; nothing while none does
	 */
	ShownIn: React.FC<TShownInProps>;
	/** What an embed shows, read from its original as it is now and again whenever that changes */
	Embed: React.FC<TEmbedProps>;
}

/**
 * A change Rust wrote in the page and maybe in other pages, such as a synced block's unsync or Move to: the page's text
 * after it, which the editor takes as one step of its history, and how that step takes back and does again what
 * changed in the other pages
 */
export interface TPageChange {
	/** The page's text after the change, without its frontmatter */
	text: string;
	elsewhere: TChangeElsewhere;
}

/**
 * What an action of the editor changed outside its page, such as Move to's blocks added to another page, which the
 * action's step of the editor's history takes back and does again
 */
export interface TChangeElsewhere {
	undo: () => Promise<void>;
	/** Does again what `undo` took back */
	redo: () => Promise<void>;
}

export interface TShownInProps {
	anchor: string;
}

/** An embed, `![[target]]` or `![[target#^block]]`, as its block holds it */
export interface TEmbedProps {
	/** The page it names, as a link names it */
	target: string;
	/** The anchor of the block it shows, `null` for the whole page */
	block: string | null;
	isSelected: boolean;
	/** Whether the page showing it can't change, so the copy can't be pointed elsewhere and its views can't change */
	readOnly: boolean;
	/** What the bar over it ends in, after the pages it is synced to */
	tools: React.ReactNode;
	/** Points the embed at another page holding its block, as a block moved in another editor asks */
	onPoint: (target: string) => void;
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
	/** The ` ```kioku.view ` block's YAML */
	source: string;
	isSelected: boolean;
	onSourceChange: (source: string) => void;
	onRemove: () => void;
	/** The page showing the block, which `$this` in its settings means */
	pagePath: string;
	readOnly: boolean;
	/**
	 * Where the view puts how it runs the block menu's own actions, `open-page` and `open-peek`, which open its
	 * database; answers whether it ran one
	 */
	actionsRef: React.RefObject<((id: string, press?: TActionPress) => boolean) | null>;
}

/** The `/` menu's group of the app's own blocks, named after the app */
export const APP_BLOCK_GROUP = appConfig.name;

/** The `/` menu's one group of the blocks the workspace's apps add, each row naming its app */
export const APPS_BLOCK_GROUP = 'Apps';

/**
 * A `/` menu group, such as `Basic blocks` or `Media`; a group the built-ins don't name follows theirs, see
 * `blockGroups`
 */
export type TBlockGroup = string;
