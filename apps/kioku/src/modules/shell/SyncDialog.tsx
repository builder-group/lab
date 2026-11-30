import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components';
import type { ShellCx } from './ShellCx';
import { SyncSettings } from './SyncSettings';

/** Back up: connects a repository as the backup, or says how it stands and what to do */
export const BackupDialog: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const isOpen = useFeatureState(shell.$isBackupOpen);
	const onClose = (): void => shell.$isBackupOpen.set(false);
	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Back up</DialogTitle>
				</DialogHeader>
				<DialogBody>
					<SyncSettings onConnected={onClose} />
				</DialogBody>
			</DialogContent>
		</Dialog>
	);
};
