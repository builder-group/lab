import { useCompute } from 'feature-react/state';
import React from 'react';
import { BAR_PRIORITY, Button, CloudAlertIcon, FloatingBar, FloatingBarLead } from '@/components';
import { useWorkspace } from '../../workspace';

/**
 * The floating bar of a page changed on this Mac and on another device in ways that don't merge, while the sync waits
 * for the person: Choose opens both sides in the Versions tab
 */
export const PageConflictBar: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const isInConflict = useCompute(
		workspace.sync.$conflicts,
		(conflicts) => conflicts?.files.some((file) => file.path === path) === true,
		[path]
	);
	if (!isInConflict) {
		return null;
	}
	return (
		<FloatingBar label="Changed on both devices" priority={BAR_PRIORITY.conflict}>
			<FloatingBarLead>
				<CloudAlertIcon className="text-error-ink size-(--icon-base) shrink-0" />
				<span className="text-base-content truncate font-medium">Changed on both devices</span>
			</FloatingBarLead>
			<Button
				variant="solid"
				intent="primary"
				size="regular"
				className="ml-1 shrink-0"
				onClick={() => workspace.tabs.openReview({ kind: 'conflict', path })}
			>
				Choose
			</Button>
		</FloatingBar>
	);
};
