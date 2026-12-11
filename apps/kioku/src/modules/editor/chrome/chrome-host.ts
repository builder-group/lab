import type { Transaction } from 'prosemirror-state';
import type React from 'react';
import type { TBlock } from '../ops/blocks';
import type { TChangeElsewhere, TPageChange, TReferencesCapability } from '../spec/host';
import type { TBlockPlaces } from '../spec/types';

/** What the block chrome asks of the page it edits: opening and making page links, and moving blocks to another page */
export interface TBlockChromeHost {
	/** Opens a page link, as written between its brackets, as a click on it does */
	openLink: (value: string) => void;
	/**
	 * Moves runs of this page's blocks to the end of the page at `path`, Notion's Move to, with their anchors, so every
	 * link to them follows. `runs` are the places of each run's first and last block, in pairs. Resolves to the other
	 * page's title and the change, which the editor takes as one step of its history.
	 */
	moveTo: (path: string, runs: TBlockPlaces) => Promise<TMoved>;
	/** A page search for Move to, like the one `[[` opens */
	PagePicker: React.FC<TPagePickerProps>;
	/** The link field the selection toolbar's link button and ⌘K open */
	LinkPicker: React.FC<TLinkPickerProps>;
	/**
	 * Makes a page or a database inside this one, as `/page` and `/database` full page do: `place` puts the link to
	 * it, as written between `[[` and `]]`, in the text before the new one opens with its title taking the caret. An
	 * inline database's `place` gets the YAML of the view block that shows it, whose title then takes the caret.
	 * Left out, none can be made.
	 */
	createSubPage?: (place: (link: string) => void, kind: TSubPageKind) => void;
	/**
	 * Makes a page inside this one with `title` and `markdown` as its text, without opening it, as Turn into Page
	 * does. Resolves to the link to it, as written between `[[` and `]]`, and how to delete it again and bring it back.
	 * Left out, Turn into has no Page.
	 */
	createPageFrom?: (title: string, markdown: string) => Promise<TMadePage>;
	/**
	 * Turns the simple table at `place` into a database inside this page with a view of it in the table's place, as
	 * Notion's Turn into database, written by the app; resolves to the change, which the editor takes as one step of
	 * its history. Left out, a table's menu has no Turn into database.
	 */
	turnIntoDatabase?: (place: TBlockPlaces) => Promise<TPageChange>;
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
	/** Where runs of blocks are, the first and the last block of each, see `KernelEditorCx.placesAt` */
	places: (runs: readonly (readonly TBlock[])[]) => TBlockPlaces;
	/**
	 * Takes `text`, the page's text as a change of the app wrote it, as one step of the editor's history that `step`
	 * marks, see `KernelEditorCx.receiveStep`; `false` when the editor didn't take it
	 */
	receiveStep: (
		text: string,
		step: (tr: Transaction, before: string, after: string) => Transaction
	) => Promise<boolean>;
	/**
	 * Ties the document to a text of the page it shows, so its save writes that text as it was, see
	 * `KernelEditorCx.tieTo`
	 */
	tieTo: (text: string) => void;
	/** Reads the page again, for a change the app wrote that the editor didn't take, see `KernelEditorCx.reload` */
	reload: () => Promise<void>;
	/** Anchors and synced blocks, for Copy link to block and Turn into Synced block; left out, neither shows */
	references?: TReferencesCapability;
}

/** A page Turn into Page made: `undo` deletes it, wherever it went since, and `redo` brings it back as it was */
export interface TMadePage extends TChangeElsewhere {
	link: string;
}

/**
 * What `/page`, the full-page `/database` and Database - Inline make inside the page: a page or a database linked from
 * a line, or a database shown in the page, which `place` gets the view block's YAML of
 */
export type TSubPageKind = 'page' | 'database' | 'inline-database';

/** Who last edited blocks and when */
export interface TBlockEdit {
	/** "You", the agent whose write has them, or whoever saved the version */
	who: string;
	/** Unix seconds */
	time: number;
	/** The blocks differ from the last version */
	isUnsaved: boolean;
}

/** Blocks Move to moved to another page, a change of this page and that one */
export interface TMoved extends TPageChange {
	/** The page's title */
	title: string;
}

/** Offers every page but the one the blocks are on */
export interface TPagePickerProps {
	onPick: (path: string) => void;
}

/**
 * The link field of selected text, as Notion's "Paste link or search pages": a web address typed or pasted, or a page
 * found by its title. Editing a link, Notion's Link title field under it renames the linked text.
 */
export interface TLinkPickerProps {
	/** The text's web address, which the field starts with; empty for text without a link */
	current: string;
	/** The linked text, which Link title shows while the text has a link; `null` without one */
	title: string | null;
	/** A web address, with the text's new title when Link title changed it */
	onPickUrl: (url: string, title?: string) => void;
	/** A page, as a link to it is written between `[[` and `]]`, with the text's new title as for a web address */
	onPickPage: (value: string, title?: string) => void;
	/** Offered as Remove link while the text has one */
	onRemove: (() => void) | null;
	/** Escape: the text stays as it was */
	onClose: () => void;
}
