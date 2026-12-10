import { useFeatureState } from 'feature-react/state';
import { useWorkspace } from './WorkspaceProvider';

/**
 * Whether the workspace's files are in a newer format than this Kioku's: it shows what it can of them, and nothing that
 * would change them is offered, as `pages::apply` in Rust refuses every write of them
 */
export function useIsReadOnly(): boolean {
	return useFeatureState(useWorkspace().tree.$isReadOnly);
}
