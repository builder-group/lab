import type React from 'react';
import type { TBlock } from '../ops/blocks';
import type { TBlockHost } from '../spec/host';

/** What the block chrome asks of the page it edits: opening and making page links, and moving blocks to another page */
export interface TBlockChromeHost {
	/** Opens a page link, as written between its brackets, as a click on it does */
	openLink: (value: string) => void;
	/**
	 * Adds Markdown to the end of the page at `path` through the workspace's normal write, which refuses a page with
	 * an outside change waiting. Resolves to the page's title and how to take the blocks out again and add them back.
	 */
	moveTo: (path: string, markdown: string) => Promise<TMoved>;
	/** A page search for Move to, like the one `[[` opens */
	PagePicker: React.FC<TPagePickerProps>;
	/** The link field the selection toolbar's link button and ⌘K open */
	LinkPicker: React.FC<TLinkPickerProps>;
	/**
	 * Makes a page or a database inside this one, as `/page` and `/database` full page do: `place` puts the link to
	 * it, as written between `[[` and `]]`, in the text before the new one opens with its title taking the caret.
	 * Left out, neither can be made.
	 */
	createSubPage?: (place: (link: string) => void, kind: TSubPageKind) => void;
	/**
	 * Makes a page inside this one with `title` and `markdown` as its text, without opening it, as Turn into Page
	 * does. Resolves to the link to it, as written between `[[` and `]]`, and how to delete it again and bring it back.
	 * Left out, Turn into has no Page.
	 */
	createPageFrom?: (title: string, markdown: string) => Promise<TMadePage>;
	/**
	 * Called when Escape lets go of selected blocks, for what holds the page to go too, such as the side peek, which
	 * closes on it as Notion's peek closes on a second Escape. Left out, Escape only lets go of them.
	 */
	onEscapeOut?: () => void;
}

/** What the chrome needs of its editor: blocks' Markdown and who last edited them */
export interface TBlockChromeEnv {
	/** The blocks' bytes in the file when none changed since the last save, else `null` */
	bytesOf: (blocks: readonly TBlock[]) => string | null;
	/** The blocks written by the Markdown engine */
	writeBlocks: (blocks: readonly TBlock[]) => Promise<string>;
	lastEdit: (blocks: readonly TBlock[]) => Promise<TBlockEdit | null>;
	/** Whether files dropped on the page are saved beside it, so a drag of files shows where they land */
	acceptsFiles: () => boolean;
	/** A fence's settings as the format reads and changes them, for the block menu's options stored there */
	settings: Pick<TBlockHost, 'blockSettings' | 'withBlockSettings'>;
}

/**
 * A change an action of the editor made outside its page, such as Move to's blocks added to another page, which the
 * action's step of the editor's history takes back and does again
 */
export interface TChangeElsewhere {
	undo: () => Promise<void>;
	/** Does again what `undo` took back */
	redo: () => Promise<void>;
}

/** A page Turn into Page made: `undo` deletes it, wherever it went since, and `redo` brings it back as it was */
export interface TMadePage extends TChangeElsewhere {
	link: string;
}

/** What `/page` and the full-page `/database` make inside the page */
export type TSubPageKind = 'page' | 'database';

/** Who last edited blocks and when */
export interface TBlockEdit {
	/** "You", the agent whose write has them, or whoever saved the version */
	who: string;
	/** Unix seconds */
	time: number;
	/** The blocks differ from the last version */
	isUnsaved: boolean;
}

/** Blocks Move to added to another page: `undo` takes them out again, and `redo` adds them again */
export interface TMoved extends TChangeElsewhere {
	/** The page's title */
	title: string;
}

/** Offers every page but the one the blocks are on */
export interface TPagePickerProps {
	onPick: (path: string) => void;
}

/**
 * The link field of selected text, as Notion's "Paste link or search pages": a web address typed or pasted, or a page
 * found by its title
 */
export interface TLinkPickerProps {
	/** The text's web address, which the field starts with; empty for text without a link */
	current: string;
	onPickUrl: (url: string) => void;
	/** A page, as a link to it is written between `[[` and `]]` */
	onPickPage: (value: string) => void;
	/** Offered as Remove link while the text has one */
	onRemove: (() => void) | null;
	/** Escape: the text stays as it was */
	onClose: () => void;
}
