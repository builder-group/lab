import type { OpenPagesIn } from '@/environment';

/** Where a view opens its rows; a side peek when the view doesn't say, like Notion's tables */
export type TOpenPagesIn = OpenPagesIn;

/** A page shown in the peek beside or over the current tab's, with the rows ↑ and ↓ move between */
export interface TPeekTarget {
	path: string;
	/** The view's rows in its order, as far as they are loaded; only `path` for a page peeked on its own */
	rows: readonly string[];
	mode: Exclude<TOpenPagesIn, 'full_page'>;
	/** Saves another way to open the view's rows, Notion's "Open pages in", when the view can keep one */
	setMode?: (mode: TOpenPagesIn) => void;
}

/** Whether a click asks for the side peek: ⌥-click, like Notion's */
export function isPeekClick(event: Pick<MouseEvent, 'altKey' | 'metaKey'>): boolean {
	return event.altKey && !event.metaKey;
}
