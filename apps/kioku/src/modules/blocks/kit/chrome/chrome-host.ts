import type React from 'react';

/**
 * What the block chrome asks of the page it edits: the blocks' Markdown as the file has it, who last edited them,
 * and moving them to another page. The page's editor gives it, since it knows the file around the editor's text.
 */
export interface TBlockChromeHost {
	/** The blocks' Markdown as the page's file has it: unedited blocks as written, the rest as the editor writes */
	source: (blocks: TBlockSource) => string;
	/** When the blocks last changed and who changed them, from git and the editor's text now */
	lastEdit: (blocks: TBlockSource) => Promise<TBlockEdit | null>;
	/**
	 * Adds Markdown to the end of the page at `path` through the workspace's normal write, which refuses a page with
	 * an outside change waiting. Resolves to the page's title and a function that takes the blocks out again.
	 */
	moveTo: (path: string, markdown: string) => Promise<TMoved>;
	/** A page search for Move to, like the one `[[` opens */
	PagePicker: React.FC<TPagePickerProps>;
}

/** Blocks the chrome acts on, as the page's editor needs them to find them in the file */
export interface TBlockSource {
	/** The blocks as the editor writes them */
	markdown: string;
	/** The index of the top-level block they are, or are inside */
	top: number;
	/** How many top-level blocks they are, 0 when they are inside one, such as list items */
	count: number;
	/** How many top-level blocks the page has */
	total: number;
	/** The first block's first line as plain text, to find blocks inside a top-level one */
	firstLine: string;
}

/** Who last edited blocks and when */
export interface TBlockEdit {
	/** "You", an agent whose kept suggestion wrote them, or whoever saved the version */
	who: string;
	/** Unix seconds */
	time: number;
	/** The blocks differ from the last version */
	isUnsaved: boolean;
}

export interface TMoved {
	title: string;
	undo: () => Promise<void>;
}

/** Offers every page but the one the blocks are on */
export interface TPagePickerProps {
	onPick: (path: string) => void;
}
