import { useFeatureState } from 'feature-react/state';
import { useNow } from '@/hooks';
import { useWorkspace } from '../../workspace';
import { syncView, type TSyncView } from './sync-view';

/** Where syncing stands, for the footer, the workspace menu and Settings: `null` without a backup */
export function useSyncView(): TSyncView | null {
	const workspace = useWorkspace();
	const status = useFeatureState(workspace.versions.$sync);
	const state = useFeatureState(workspace.sync.$state);
	const backedUpAt = useFeatureState(workspace.sync.$backedUpAt);
	const now = useNow(30_000);
	return syncView(state, status, backedUpAt, now, (path) => workspace.tree.pageTitle(path));
}
