import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	ArrowRightIcon,
	Button,
	Select,
	SettingsGroup,
	SettingsIcon,
	SidebarRow,
	Switch,
	tryOrTell
} from '@/components';
import { appConfig, commands } from '@/environment';
import {
	IDLE_MINUTES,
	useWorkspace,
	type TIdleMinutes,
	type TSettingsSection
} from '../../workspace';
import { SyncSettings } from '../backup/SyncSettings';
import type { ShellCx } from '../ShellCx';
import {
	Setting,
	SettingsNavGroup,
	SettingsPage,
	SettingTarget,
	TextSetting
} from './setting-parts';
import { sectionInfo, WORKSPACE_SECTIONS } from './settings-sections';

/**
 * A workspace's settings, the Settings mode of its sidebar and its tab: what belongs to this workspace, its name and
 * folder, the apps that connect to it, and how its versions are made and backed up. The app's own settings are Kioku
 * settings, a place of the window, which the sidebar's last row opens. See docs/decisions/tabs-and-modes.md.
 */
export const WorkspaceSettingsView: React.FC<{ shell: ShellCx; section: TSettingsSection }> = (
	props
) => {
	const { shell, section } = props;
	const { tabs } = useWorkspace();
	const at = useFeatureState(tabs.$settingsFocus);
	const focus = React.useMemo(
		() => ({ at, clear: () => tabs.$settingsFocus.set(null) }),
		[at, tabs]
	);
	return (
		<SettingsPage label={sectionInfo(section).label} focus={focus}>
			{section === 'workspace' ? <WorkspaceSection shell={shell} /> : null}
			{section === 'sync' ? <VersionsSection /> : null}
		</SettingsPage>
	);
};

/**
 * The Settings mode's sidebar: the workspace's sections under its name, the shown one selected, then, as the list's
 * last row, the way to Kioku settings, the settings that aren't this workspace's
 */
export const WorkspaceSettingsNav: React.FC<{
	shell: ShellCx;
	section: TSettingsSection | null;
}> = (props) => {
	const { shell, section } = props;
	const workspace = useWorkspace();
	const name = useFeatureState(workspace.tree.$name);
	return (
		<nav aria-label="Settings sections" className="flex flex-col px-2.5 pt-1">
			<SettingsNavGroup
				label={name}
				sections={WORKSPACE_SECTIONS}
				current={section}
				onOpen={(id) => shell.openSettings(id as TSettingsSection)}
			/>
			<SidebarRow
				type="button"
				className="mt-(--sidebar-section-gap)"
				onClick={() => shell.window.openSettings()}
			>
				<SettingsIcon />
				<span className="label-fade flex-1">{`${appConfig.name} settings`}</span>
				<ArrowRightIcon aria-hidden className="text-faint" />
			</SidebarRow>
		</nav>
	);
};

/** What is set once for the folder: its name, where it is, and the apps that connect to it */
const WorkspaceSection: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const name = useFeatureState(workspace.tree.$name);
	return (
		<>
			<SettingsGroup title="General">
				<Setting id="workspace-name" label="Name">
					<TextSetting
						key={name}
						label="Workspace name"
						value={name}
						placeholder={workspace.info.name}
						onCommit={(next) =>
							tryOrTell("Couldn't rename the workspace", () => workspace.settings.setName(next))
						}
					/>
				</Setting>
				<Setting id="folder" label="Folder" description={workspace.root} isPath>
					<Button
						variant="solid"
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
			<SettingsGroup title="Connections">
				<Setting id="agents" label="Agents">
					<Button variant="solid" onClick={() => shell.$isConnectOpen.set(true)}>
						Connect an agent…
					</Button>
				</Setting>
				<Setting
					id="import"
					label="Import from Notion"
					description="Bring pages and databases over from Notion, from its export or its API"
				>
					<Button variant="solid" onClick={() => shell.$isImportOpen.set(true)}>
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
						disabled={!hasBackup}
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
						value={settings.isAutomatic ? String(settings.idleMinutes) : MANUAL}
						onValueChange={(value) =>
							versions.setSettings(
								value === MANUAL
									? { isAutomatic: false }
									: { isAutomatic: true, idleMinutes: Number(value) as TIdleMinutes }
							)
						}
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

// Make versions in one choice: after a break of so many minutes, or only by hand, which keeps the minutes for later
const MANUAL = 'manual';
const VERSION_MODES = [
	...IDLE_MINUTES.map((minutes) => ({
		value: String(minutes),
		label: `After a break of ${minutes} min`
	})),
	{ value: MANUAL, label: 'Only when I save' }
];
