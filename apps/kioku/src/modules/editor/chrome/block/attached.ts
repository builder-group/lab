import type { EditorView } from 'prosemirror-view';

/**
 * The editor and the frame the block chrome works on, each `null` while it is not there. `BlockChromeCx` sets them
 * as its plugin's view and its frame come and go; its parts only read them.
 */
export interface TAttached {
	view: EditorView | null;
	frame: HTMLElement | null;
}
