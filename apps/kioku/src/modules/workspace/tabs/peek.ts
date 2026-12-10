import type React from 'react';
import type { OpenPagesIn } from '@/environment';
import { PLACE_ICONS } from '@/ui';
import { movedPath } from '../PathFollower';

/** Where a view opens its rows; a side peek when the view doesn't say, like Notion's tables */
export type TOpenPagesIn = OpenPagesIn;

export interface TOpenMode {
	mode: TOpenPagesIn;
	label: string;
	icon: React.FC<{ className?: string }>;
}

const SIDE_PEEK: TOpenMode = { mode: 'side_peek', label: 'Side peek', icon: PLACE_ICONS.side_peek };

/**
 * Notion's "Open pages in", each with its place's icon. A row's Open, the view's setting and the peek's switch show the
 * same icon, so it tells where a row opens.
 */
export const OPEN_MODES: TOpenMode[] = [
	SIDE_PEEK,
	{ mode: 'center_peek', label: 'Center peek', icon: PLACE_ICONS.center_peek },
	{ mode: 'full_page', label: 'Full page', icon: PLACE_ICONS.full_page }
];

/** How a view opens its rows: a side peek when it doesn't say */
export function openMode(mode: TOpenPagesIn | null | undefined): TOpenMode {
	return OPEN_MODES.find((m) => m.mode === mode) ?? SIDE_PEEK;
}

/** A page shown in the peek beside or over the current tab's, with the rows ↑ and ↓ move between */
export interface TPeekTarget {
	path: string;
	/** The view's rows in its order, as far as they are loaded; only `path` for a page peeked on its own */
	rows: readonly string[];
	mode: Exclude<TOpenPagesIn, 'full_page'>;
	/** Saves another way to open the view's rows, Notion's "Open pages in", when the view can keep one */
	setMode?: (mode: TOpenPagesIn) => void;
}

/** `peek` after a page or folder moved: on its page's and its rows' new paths, the same one where none of them moved */
export function movedPeek(peek: TPeekTarget, move: { from: string; to: string }): TPeekTarget {
	const path = movedPath(peek.path, [move]);
	const rows = peek.rows.map((row) => movedPath(row, [move]));
	return path !== peek.path || rows.some((row, i) => row !== peek.rows[i])
		? { ...peek, path, rows }
		: peek;
}

/** Whether a click asks for the side peek: ⌥-click, like Notion's */
export function isPeekClick(event: Pick<MouseEvent, 'altKey' | 'metaKey'>): boolean {
	return event.altKey && !event.metaKey;
}
