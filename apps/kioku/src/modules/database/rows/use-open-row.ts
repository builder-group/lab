import { useEventCallback } from 'feature-react/state';
import { openTargetOf, useWorkspace, type TOpenPagesIn } from '../../workspace';
import type { TView } from '../database';

/**
 * Opens a row the way its view says, like Notion: in the workspace's side peek by default, a center peek, or as a
 * full page. ⌘-click opens the full page in a tab of its own, as links do.
 */
export function useOpenRow(
	view: TView,
	rows: () => readonly string[],
	setMode?: (mode: TOpenPagesIn) => void
): (path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => void {
	const workspace = useWorkspace();
	const mode = view.open ?? 'side_peek';
	return useEventCallback((path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => {
		if (event?.metaKey === true) {
			workspace.tabs.open(path, openTargetOf(event));
		} else if (mode === 'full_page') {
			workspace.tabs.open(path);
		} else {
			workspace.peek({ path, rows: rows(), mode, setMode });
		}
	});
}
