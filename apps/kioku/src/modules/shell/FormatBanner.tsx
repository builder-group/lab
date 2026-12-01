import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, tryOrTell } from '@/components';
import { useWorkspace } from '../workspace';

/**
 * One banner above the workspace while its files are in a format this build doesn't write, which keeps it read-only:
 * an older one, which "Update files" moves to this build's as one version, or a newer one, which only a newer Kioku
 * changes. It never updates on its own, so the format change is a version the person chose.
 */
export const FormatBanner: React.FC = () => {
	const workspace = useWorkspace();
	const format = useFeatureState(workspace.$format);
	const [isUpdating, setIsUpdating] = React.useState(false);
	if (format == null || format.state === 'current') {
		return null;
	}
	const isOlder = format.state === 'older';
	const update = async (): Promise<void> => {
		setIsUpdating(true);
		await tryOrTell("Couldn't update this workspace's files", () => workspace.updateFormat());
		setIsUpdating(false);
	};
	return (
		<div
			role="status"
			data-format-banner
			className="bg-base-200 text-muted flex items-center gap-3 px-4 py-1.5 text-sm"
		>
			<p className="min-w-0 flex-1">
				{isOlder
					? "This workspace's files use an older format. Update them to keep editing. It's one version you can undo."
					: "This workspace's files use a newer format than this version of Kioku. Update Kioku to change them."}
			</p>
			{isOlder ? (
				<Button size="sm" intent="primary" disabled={isUpdating} onClick={() => void update()}>
					Update files
				</Button>
			) : null}
		</div>
	);
};
