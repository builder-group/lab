import type React from 'react';

/** What the block chrome asks of the page it edits: opening page links and moving blocks to another page */
export interface TBlockChromeHost {
	/** Opens a page link, as written between its brackets, as a click on it does */
	openLink: (value: string) => void;
	/**
	 * Adds Markdown to the end of the page at `path` through the workspace's normal write, which refuses a page with
	 * an outside change waiting. Resolves to the page's title and a function that takes the blocks out again.
	 */
	moveTo: (path: string, markdown: string) => Promise<TMoved>;
	/** A page search for Move to, like the one `[[` opens */
	PagePicker: React.FC<TPagePickerProps>;
}

/** Who last edited blocks and when */
export interface TBlockEdit {
	/** "You", the agent whose write has them, or whoever saved the version */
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
