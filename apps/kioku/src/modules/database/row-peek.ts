import { useEventCallback } from 'feature-react/state';
import React from 'react';
import type { OpenPagesIn } from '@/environment';
import { openTargetOf, useWorkspace } from '../workspace';
import type { TView } from './database';

/** Where a view opens its rows; a side peek when the view doesn't say, like Notion's tables */
export type TOpenPagesIn = OpenPagesIn;

/** A row shown in a peek beside or over its view, with the rows ↑ and ↓ move between */
export interface TPeekTarget {
	path: string;
	/** The view's rows in its order, as far as they are loaded */
	rows: readonly string[];
	mode: Exclude<TOpenPagesIn, 'full_page'>;
	/** Saves another way to open the view's rows, Notion's "Open pages in", when the view can keep one */
	setMode?: (mode: TOpenPagesIn) => void;
}

/** The window's peek, which the shell draws, see `RowPeekContext` */
export interface TRowPeek {
	/** The row in the peek, `null` while none is open */
	path: string | null;
	open: (target: TPeekTarget) => void;
}

/** The shell's peek; without one, rows open as full pages */
export const RowPeekContext = React.createContext<TRowPeek | null>(null);

/**
 * Opens a row the way its view says, like Notion: in a side peek by default, a center peek, or as a full page.
 * ⌘-click opens the full page in a tab of its own, as links do.
 */
export function useOpenRow(
	view: TView,
	rows: () => readonly string[],
	setMode?: (mode: TOpenPagesIn) => void
): (path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => void {
	const workspace = useWorkspace();
	const peek = React.use(RowPeekContext);
	const mode = view.open ?? 'side_peek';
	return useEventCallback((path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => {
		if (event?.metaKey === true) {
			workspace.open(path, openTargetOf(event));
		} else if (peek == null || mode === 'full_page') {
			workspace.open(path);
		} else {
			peek.open({ path, rows: rows(), mode, setMode });
		}
	});
}

/** The row in the window's peek, for its view to mark */
export function usePeekedPath(): string | null {
	return React.use(RowPeekContext)?.path ?? null;
}
