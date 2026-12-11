import { useEventCallback } from 'feature-react/state';
import {
	openTargetOf,
	useWorkspace,
	type TOpenPagesIn,
	type TOpenPress,
	type TOpenTarget
} from '../../workspace';
import type { TView } from '../database';

/**
 * Opens a row the way its view says, like Notion: in the workspace's side peek by default, a center peek, or as a
 * full page. ⌘-click opens the full page in a tab of its own, as links do.
 */
export function useOpenRow(
	view: TView,
	rows: () => readonly string[],
	setMode?: (mode: TOpenPagesIn) => void
): (path: string, press?: TOpenPress) => void {
	const workspace = useWorkspace();
	const mode = view.open ?? 'side_peek';
	const open = useEventCallback((path: string, target: TOpenTarget) => {
		if (target !== 'current-tab') {
			workspace.tabs.open(path, target);
		} else if (mode === 'full_page') {
			workspace.tabs.open(path);
		} else {
			// A row in several groups is one page to ↑ and ↓
			workspace.peek({ path, rows: [...new Set(rows())], mode, setMode });
		}
	});
	return useEventCallback((path: string, press?: TOpenPress) => {
		const target = openTargetOf(press);
		// A row just added or renamed opens once its file is there
		void workspace.paths.pathAfterMoves(path).then((now) => open(now, target));
	});
}
