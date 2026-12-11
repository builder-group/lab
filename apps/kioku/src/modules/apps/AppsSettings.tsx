import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, SettingRow, SettingsGroup, tryOrTell } from '@/components';
import { commands, type AppInfo } from '@/environment';
import { useWorkspace } from '../workspace';
import { PermissionItem } from './AppNotice';
import { useApps } from './AppsProvider';
import { clearStorage } from './host-api';
import { permissionLines } from './permissions';

/**
 * Settings › Apps: the workspace's apps, what each may do and whether this device allowed it, with Revoke, which
 * forgets the Allow and what the app kept on this device, so it asks again. Apps come with the workspace's files;
 * this is where a person sees them all at once.
 */
export const AppsSettings: React.FC = () => {
	const apps = useApps();
	const list = useFeatureState(apps.$apps);
	const workspace = useWorkspace();
	return (
		<SettingsGroup
			title="Apps"
			description="Apps add blocks and views to this workspace, from its .kioku/apps folder. What you allow is kept on this device only."
		>
			{list.length === 0 ? (
				<SettingRow
					label="No apps yet"
					description="Ask an agent connected to Kioku to build one, or run kioku app new in a terminal."
				/>
			) : (
				list.map((app) => <AppRow key={app.id} app={app} root={workspace.root} />)
			)}
		</SettingsGroup>
	);
};

const AppRow: React.FC<{ app: AppInfo; root: string }> = (props) => {
	const { app, root } = props;
	const apps = useApps();
	const lines = permissionLines(app, (key) => {
		const folders = app.approval.databases;
		return folders.length > 0 ? folders.join(', ') : key;
	});
	const state =
		app.problems.length > 0
			? `Has a problem: ${app.problems[0]?.message ?? ''}`
			: app.approval.state === 'allowed'
				? 'Allowed on this device'
				: app.approval.state === 'needsNothing'
					? 'Asks for nothing'
					: 'Waits for your OK';
	return (
		<SettingRow
			data-app={app.id}
			isStacked
			label={app.manifest != null ? `${app.name} ${app.manifest.version}` : app.name}
			description={
				<span className="flex flex-col gap-1.5">
					<span>
						{app.manifest?.description ?? ''} {state}.
					</span>
					{lines.length > 0 ? (
						<ul className="flex flex-col gap-1">
							{lines.map((line) => (
								<PermissionItem key={`${line.kind}:${line.keys.join(',')}`} line={line} />
							))}
						</ul>
					) : null}
				</span>
			}
		>
			<div className="flex gap-2">
				<Button
					variant="default"
					onClick={() =>
						void tryOrTell("Couldn't show the app", () => commands.revealInFinder(root, app.folder))
					}
				>
					Show in Finder
				</Button>
				{app.approval.state === 'allowed' ? (
					<Button
						variant="default"
						onClick={() =>
							void tryOrTell(`Couldn't revoke ${app.name}`, async () => {
								await apps.revoke(app.id);
								clearStorage(root, app.id);
							})
						}
					>
						Revoke
					</Button>
				) : null}
			</div>
		</SettingRow>
	);
};
