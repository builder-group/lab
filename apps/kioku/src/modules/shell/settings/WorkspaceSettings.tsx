import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, Select, SettingsGroup, Switch, tryOrTell } from '@/components';
import { commands } from '@/environment';
import { AppsNavRows, AppsSettings, useAppsTitle } from '../../apps';
import { useIsReadOnly, useWorkspace, type TSettingsSection } from '../../workspace';
import { SyncSettings } from '../backup/SyncSettings';
import type { ShellCx } from '../ShellCx';
import {
	Setting,
	SettingsNavGroup,
	SettingsPage,
	SettingTarget,
	TextSetting
} from './setting-parts';
import { VERSION_MODES, versionMode, versionSettingsOf } from './setting-values';
import { sectionInfo, WORKSPACE_SECTIONS } from './settings-sections';

/**
 * A workspace's settings, the Workspace settings mode of its sidebar and its tab: what belongs to this workspace, its
 * name and folder, the apps that connect to it, and how its versions are made and backed up. The app's own settings are
 * Kioku settings, the window's own tab beside the house. See docs/decisions/tabs-and-modes.md.
 */
export const WorkspaceSettingsView: React.FC<{ shell: ShellCx; section: TSettingsSection }> = (
	props
) => {
	const { shell, section } = props;
	const { tabs } = useWorkspace();
	const at = useFeatureState(tabs.$settingsFocus);
	const part = useFeatureState(tabs.$settingsPart);
	const focus = React.useMemo(
		() => ({ at, clear: () => tabs.$settingsFocus.set(null) }),
		[at, tabs]
	);
	// An app's page inside Apps, its row under Apps in the sidebar
	const appPart = section === 'apps' ? part : null;
	const appsTitle = useAppsTitle(appPart);
	return (
		<SettingsPage label={section === 'apps' ? appsTitle : sectionInfo(section).label} focus={focus}>
			{section === 'workspace' ? <GeneralSection /> : null}
			{section === 'connections' ? <ConnectionsSection shell={shell} /> : null}
			{section === 'apps' ? <AppsSettings /> : null}
			{section === 'sync' ? <VersionsSection /> : null}
		</SettingsPage>
	);
};

/**
 * Workspace settings' sidebar: the workspace's sections, with no heading as Kioku settings has none, the shown one
 * selected, and while Apps shows its apps under it, as Components' categories are under Components. Kioku settings
 * isn't one of its rows: it is the app's, opened by ⌘, or from Home, beside which its tab sits.
 */
export const WorkspaceSettingsNav: React.FC<{
	shell: ShellCx;
	section: TSettingsSection | null;
}> = (props) => {
	const { shell, section } = props;
	const { tabs } = useWorkspace();
	const part = useFeatureState(tabs.$settingsPart);
	const appPart = section === 'apps' ? part : null;
	return (
		<nav aria-label="Settings sections" className="flex flex-col px-2.5 pt-1">
			<SettingsNavGroup
				sections={WORKSPACE_SECTIONS}
				current={section}
				isWithin={appPart != null}
				onOpen={(id) => shell.openSettings(id as TSettingsSection)}
				parts={section === 'apps' ? <AppsNavRows current={appPart} /> : null}
			/>
		</nav>
	);
};

/** What is set once for the folder: its name and where it is */
const GeneralSection: React.FC = () => {
	const workspace = useWorkspace();
	const isReadOnly = useIsReadOnly();
	const name = useFeatureState(workspace.tree.$name);
	return (
		<>
			<SettingsGroup title="Workspace">
				<Setting id="workspace-name" label="Name">
					{isReadOnly ? (
						<span className="text-muted text-sm">{name}</span>
					) : (
						<TextSetting
							key={name}
							label="Workspace name"
							value={name}
							placeholder={workspace.info.name}
							onCommit={(next) =>
								tryOrTell("Couldn't rename the workspace", () => workspace.settings.setName(next))
							}
						/>
					)}
				</Setting>
				<Setting id="folder" label="Folder" description={workspace.root} isPath>
					<Button
						variant="default"
						onClick={() =>
							void tryOrTell("Couldn't show the folder", () =>
								commands.revealInFinder(workspace.root, '')
							)
						}
					>
						Reveal in Finder
					</Button>
				</Setting>
			</SettingsGroup>
		</>
	);
};

/** The apps that reach into the workspace: agents that edit it, and Notion to bring pages over from */
const ConnectionsSection: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const isReadOnly = useIsReadOnly();
	return (
		<>
			<SettingsGroup title="Agents and apps">
				<Setting id="agents" label="Agents">
					<Button variant="default" onClick={() => shell.$isConnectOpen.set(true)}>
						Connect an agent…
					</Button>
				</Setting>
				<Setting
					id="import"
					label="Import from Notion"
					description="Bring pages and databases over from Notion, from its export or its API"
				>
					<Button
						variant="default"
						isDisabled={isReadOnly}
						onClick={() => shell.$isImportOpen.set(true)}
					>
						Import…
					</Button>
				</Setting>
			</SettingsGroup>
		</>
	);
};

/**
 * The workspace's versions and their copy elsewhere, one flow on one page: backing up to a git repository and syncing
 * through it, see `SyncSettings`, first, since History's backup badge and the setup row land on it, then when versions
 * are made and the name they carry. All of it is kept on this Mac, for this workspace.
 */
const VersionsSection: React.FC = () => {
	const workspace = useWorkspace();
	const { versions } = workspace;
	const settings = useFeatureState(versions.$settings);
	// Backing up after each version waits for a backup: until one is set up, the row is dimmed and its switch off, as
	// a Mac's setting that depends on another, keeping the choice for when there is one
	const hasBackup = useFeatureState(versions.$sync).remote != null;
	return (
		<>
			<SettingsGroup title="Backup">
				<SettingTarget id="backup">
					<SyncSettings />
				</SettingTarget>
				<Setting
					id="backup-after-version"
					label="Back up after each version"
					description="Once the workspace is backed up"
					isDisabled={!hasBackup}
				>
					<Switch
						aria-label="Back up after each version"
						checked={hasBackup && settings.isBackupAfterVersion}
						isDisabled={!hasBackup}
						onCheckedChange={(checked) => versions.setSettings({ isBackupAfterVersion: checked })}
					/>
				</Setting>
			</SettingsGroup>
			<SettingsGroup title="Versions">
				<Setting
					id="versions"
					label="Make versions"
					description="Also when you close Kioku, and at midnight. Your edits are saved on disk either way."
				>
					<Select
						variant="ghost"
						label="Make versions"
						value={versionMode(settings)}
						onValueChange={(value) => versions.setSettings(versionSettingsOf(value))}
						options={VERSION_MODES}
					/>
				</Setting>
				<Setting
					id="author"
					label="Your name on versions"
					description="History shows it on the versions you save"
				>
					<AuthorName />
				</Setting>
			</SettingsGroup>
		</>
	);
};

/** The name versions are saved under, git's own `user.name` of the repository */
const AuthorName: React.FC = () => {
	const workspace = useWorkspace();
	const [user, setUser] = React.useState(workspace.info.user);
	return (
		<TextSetting
			key={user}
			label="Your name on versions"
			value={user}
			onCommit={(next) =>
				tryOrTell("Couldn't change your name", async () =>
					setUser(await workspace.settings.setAuthorName(next))
				)
			}
		/>
	);
};
