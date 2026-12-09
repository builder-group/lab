import React from 'react';
import { usePaneShown } from '@/hooks';

/**
 * A request from outside a database's page, such as ⌘K's Filter… and Add view…, to open one of its toolbar's
 * popups. The database's own page that shows takes it as it is asked, or nothing does: one hidden in a kept tab
 * doesn't, and a request no page took is gone, so a popup never opens later on its own.
 */
export type TToolbarAsk = 'filter' | 'add-view';

type TTaker = (folder: string, ask: TToolbarAsk) => boolean;

const takers = new Set<TTaker>();

/** Asks the shown page of the database at `folder` to open its toolbar's `ask`, saying whether one did */
export function askToolbar(folder: string, ask: TToolbarAsk): boolean {
	for (const take of takers) {
		if (take(folder, ask)) {
			return true;
		}
	}
	return false;
}

/**
 * Calls `onAsk` when the toolbar of the database at `folder` is asked to open `ask` while its page shows; a toolbar
 * with no `folder`, a view block's, is never asked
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
		if (folder == null) {
			return;
		}
		const take: TTaker = (asked, what) => {
			if (asked !== folder || what !== ask || !shown.get()) {
				return false;
			}
			onAskRef.current();
			return true;
		};
		takers.add(take);
		return () => {
			takers.delete(take);
		};
	}, [folder, ask, shown]);
}
