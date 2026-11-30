import { useCompute } from 'feature-react/state';
import type { PageCx } from './PageCx';
import { useWorkspace } from './WorkspaceProvider';

/** The tab's open page at `path`, whose menu and Locked badge the top bar shows; `null` while none is open there */
export function useTabPage(path: string): PageCx | null {
	const workspace = useWorkspace();
	return useCompute(
		workspace.$pages,
		(pages) => pages.find((page) => page.isTab && page.path === path) ?? null,
		[path]
	);
}
