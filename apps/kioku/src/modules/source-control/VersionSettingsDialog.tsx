import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	Select,
	Switch
} from '@/components';
import { IDLE_MINUTES, useWorkspace, type TIdleMinutes } from '../workspace';

/**
 * How versions are made, kept per workspace on this device: automatically at natural breaks or only when you save,
 * how long a break is, and backing up after each version. Changes' ⋯ menu opens it; they change rarely, so they stay
 * in a dialog beside the versions rather than in Settings.
 */
export const VersionSettingsDialog: React.FC<TVersionSettingsDialogProps> = (props) => {
	const { open, onOpenChange } = props;
	const { versions } = useWorkspace();
	const settings = useFeatureState(versions.$settings);
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-md">
				<DialogHeader>
					<DialogTitle>Version settings</DialogTitle>
					<DialogDescription>For this workspace on this device.</DialogDescription>
				</DialogHeader>
				<DialogBody className="gap-0 pt-3">
					<SettingRow label="Make versions" hint="Your edits are saved on disk either way.">
						<Select
							label="Make versions"
							value={settings.isAutomatic ? 'automatic' : 'manual'}
							onValueChange={(value) =>
								versions.setSettings({ isAutomatic: value === 'automatic' })
							}
							options={MODES}
						/>
					</SettingRow>
					{settings.isAutomatic ? (
						<SettingRow label="After a break of" hint="Also when you close Kioku, and at midnight.">
							<Select
								label="After a break of"
								value={String(settings.idleMinutes)}
								onValueChange={(value) =>
									versions.setSettings({ idleMinutes: Number(value) as TIdleMinutes })
								}
								options={IDLE_MINUTES.map((minutes) => ({
									value: String(minutes),
									label: `${minutes} min`
								}))}
							/>
						</SettingRow>
					) : null}
					<SettingRow label="Back up after each version" hint="When the workspace is backed up.">
						<Switch
							aria-label="Back up after each version"
							checked={settings.isBackupAfterVersion}
							onCheckedChange={(checked) => versions.setSettings({ isBackupAfterVersion: checked })}
						/>
					</SettingRow>
				</DialogBody>
			</DialogContent>
		</Dialog>
	);
};

interface TVersionSettingsDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

const MODES = [
	{ value: 'automatic', label: 'Automatically' },
	{ value: 'manual', label: 'Only when I save' }
] as const;

const SettingRow: React.FC<{ label: string; hint: string; children: React.ReactNode }> = (
	props
) => {
	const { label, hint, children } = props;
	return (
		<div className="border-border-1 flex items-center gap-4 border-b-[0.5px] py-3 last:border-b-0">
			<div className="min-w-0 flex-1">
				<p className="text-foreground text-sm">{label}</p>
				<p className="text-muted-foreground-2 text-xs">{hint}</p>
			</div>
			{children}
		</div>
	);
};
