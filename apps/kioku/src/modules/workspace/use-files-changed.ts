import React from 'react';
import type { FilesChanged } from '@/environment';
import { useWorkspace } from './WorkspaceProvider';

/**
 * Calls `listener` while the component is mounted whenever files of the open workspace change on disk, see
 * `WorkspaceCx.onFilesChanged`. The latest `listener` is called, so it needn't be stable.
 */
export function useFilesChanged(listener: (change: FilesChanged) => void): void {
	const workspace = useWorkspace();
	const listenerRef = React.useRef(listener);
	React.useEffect(() => {
		listenerRef.current = listener;
	});
	React.useEffect(
		() => workspace.onFilesChanged((change) => listenerRef.current(change)),
		[workspace]
	);
}
