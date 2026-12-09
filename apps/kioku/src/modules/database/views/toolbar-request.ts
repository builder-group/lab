import { createState } from 'feature-state';
import React from 'react';
import { usePaneShown } from '@/hooks';

/**
 * A request from outside a database's page, such as ⌘K's Filter… and Add view…, to open one of its toolbar's
 * popups. The database's own page that shows takes it, once: one hidden in a kept tab doesn't.
 */
export type TToolbarAsk = 'filter' | 'add-view';

interface TToolbarRequest {
	folder: string;
	ask: TToolbarAsk;
	/** When it was asked: a request no shown page took at once, as in a toolbar folded too narrow, lapses */
	at: number;
}

// Long enough for ⌘K to close and the page to show, short enough that a popup never opens later on its own
const LAPSE_MS = 1000;

const $request = createState<TToolbarRequest | null>(null);

/** Asks the shown page of the database at `folder` to open its toolbar's `ask` */
export function askToolbar(folder: string, ask: TToolbarAsk): void {
	$request.set({ folder, ask, at: Date.now() });
}

/**
 * Calls `onAsk` when the toolbar of the database at `folder` is asked to open `ask` while its page shows, taking the
 * request; a toolbar with no `folder`, a view block's, is never asked
 */
export function useToolbarAsk(
	folder: string | undefined,
	ask: TToolbarAsk,
	onAsk: () => void
): void {
	const shown = usePaneShown();
	const onAskRef = React.useRef(onAsk);
	React.useLayoutEffect(() => {
		onAskRef.current = onAsk;
	});
	React.useEffect(() => {
		const take = (request: TToolbarRequest | null): void => {
			if (
				folder != null &&
				request?.folder === folder &&
				request.ask === ask &&
				Date.now() - request.at < LAPSE_MS &&
				shown.get()
			) {
				$request.set(null);
				onAskRef.current();
			}
		};
		take($request.get());
		return $request.listen(({ value }) => take(value));
	}, [folder, ask, shown]);
}
