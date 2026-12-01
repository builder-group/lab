import { useCompute } from 'feature-react/state';
import type { PageCx } from '../PageCx';
import { useWorkspace } from '../WorkspaceProvider';

/**
 * The open page at `path` in a tab, or with `isPeek` in the peek, whose menu and Locked badge the top bar shows; `null`
 * while none is open there
 */
export function useTabPage(path: string, isPeek = false): PageCx | null {
	const workspace = useWorkspace();
	return useCompute(
		workspace.openPages.$pages,
		(pages) => pages.find((page) => page.isTab !== isPeek && page.path === path) ?? null,
		[path, isPeek]
	);
}
