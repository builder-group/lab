import React from 'react';
import { LockIcon } from '@/components';
import { appConfig } from '@/environment';

/**
 * The line along the window's bottom while the workspace's files are in a newer format than this Kioku's, see
 * `useIsReadOnly`: it stays, since nothing here can change until Kioku is updated
 */
export const ReadOnlyBar: React.FC = () => (
	<div
		role="status"
		className="text-muted border-separator flex min-h-(--row-h) shrink-0 items-center justify-center gap-1.5 border-t-[0.5px] px-4 py-1.5 text-sm"
	>
		<LockIcon className="size-icon-sm shrink-0" />
		<span className="text-pretty">
			A newer {appConfig.name} saved this workspace, so you can read it here but not change it.
			Update {appConfig.name} to edit.
		</span>
	</div>
);
