import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	Card,
	CloudIcon,
	copyText,
	FolderIcon,
	InfoIcon,
	Input,
	Kbd,
	KeyboardIcon,
	SegmentedControl,
	Select,
	SidebarRow,
	SidebarSection,
	SlidersHorizontalIcon,
	Switch,
	tryOrTell,
	useTheme,
	useWeekStart,
	WindowHeader,
	type TIcon,
	type TTheme
} from '@/components';
import { appConfig, commands, openLink } from '@/environment';
import { BUILD, cn } from '@/lib';
import {
	editorShortcuts,
	setEmbedLoading,
	useCodeWrap,
	useEmbedLoading,
	useSmartQuotes,
	type TEmbedLoading
} from '../../editor';
import {
	IDLE_MINUTES,
	useWorkspace,
	type TIdleMinutes,
	type TSettingsSection
} from '../../workspace';
import { SyncSettings } from '../backup/SyncSettings';
import type { ShellCx } from '../ShellCx';
import { shellShortcuts } from '../shortcuts';
import { useOpenOnStart, type TOpenOnStart } from '../start/start-folders';

/**
 * The sections of Settings, listed in its sidebar under their group, the person's before the workspace's as in Notion,
 * and the app's own, its shortcuts and About, last
 */
export const SETTINGS_SECTIONS: {
	id: TSettingsSection;
	label: string;
	icon: TIcon;
	group: string;
}[] = [
	{ id: 'preferences', label: 'Preferences', icon: SlidersHorizontalIcon, group: 'On this Mac' },
	{ id: 'workspace', label: 'Workspace', icon: FolderIcon, group: 'This workspace' },
	{ id: 'sync', label: 'Backup', icon: CloudIcon, group: 'This workspace' },
	{ id: 'shortcuts', label: 'Shortcuts', icon: KeyboardIcon, group: appConfig.name },
	{ id: 'about', label: 'About', icon: InfoIcon, group: appConfig.name }
];

/**
 * Settings as a mode of its own: its sidebar lists the sections and its tab shows the chosen one, opened by ⌘,,
 * the app menu's Settings…, the workspace menu and ⌘K. What is the person's on this Mac, such as the theme, is kept on
 * the device; what belongs to the workspace, such as its name, goes into kioku.yaml. See
 * docs/decisions/personal-state-stays-on-the-device.md and docs/decisions/tabs-and-modes.md.
 */
export const SettingsView: React.FC<{ shell: ShellCx; section: TSettingsSection }> = (props) => {
	const { shell, section } = props;
	const label = SETTINGS_SECTIONS.find((s) => s.id === section)?.label ?? 'Settings';
	const focus = useFeatureState(shell.$settingsFocus);
	return (
		<SettingsFocusContext value={focus}>
			<div className="flex min-w-0 flex-1 flex-col">
				<WindowHeader className="pr-1.5 pl-4">
					<span className="text-muted truncate px-1 text-sm">Settings</span>
					<span className="text-faint text-sm">/</span>
					<span className="text-base-content truncate px-1 text-sm">{label}</span>
				</WindowHeader>
				<div className="min-h-0 flex-1 overflow-y-auto">
					<main
						aria-label={`Settings: ${label}`}
						className="mx-auto flex max-w-(--w-settings-column) flex-col gap-8 px-10 pt-8 pb-12"
					>
						{section === 'preferences' ? <PreferencesSection /> : null}
						{section === 'workspace' ? <WorkspaceSection shell={shell} /> : null}
						{section === 'sync' ? <SyncSection /> : null}
						{section === 'shortcuts' ? <ShortcutsSection /> : null}
						{section === 'about' ? <AboutSection /> : null}
					</main>
				</div>
			</div>
		</SettingsFocusContext>
	);
};

/**
 * The Settings sidebar: its sections under their groups, the shown one selected, each showing in the Settings
 * tab
 */
export const SettingsNav: React.FC<{ shell: ShellCx; section: TSettingsSection | null }> = (
	props
) => {
	const { shell, section } = props;
	const groups = [...new Set(SETTINGS_SECTIONS.map((item) => item.group))];
	return (
		<nav aria-label="Settings sections" className="flex flex-col gap-px px-2 pt-1">
			{groups.map((group) => (
				<React.Fragment key={group}>
					<SidebarSection label={group} className="not-first:mt-(--sidebar-section-gap)" />
					{SETTINGS_SECTIONS.filter((item) => item.group === group).map((item) => (
						<SidebarRow
							key={item.id}
							type="button"
							isActive={item.id === section}
							aria-current={item.id === section ? 'page' : undefined}
							onClick={() => shell.openSettings(item.id)}
						>
							<item.icon className="size-(--icon-sm)" />
							{item.label}
						</SidebarRow>
					))}
				</React.Fragment>
			))}
		</nav>
	);
};

/** The person's own settings on this Mac, grouped as Notion's Preferences are */
const PreferencesSection: React.FC = () => {
	const { theme, setTheme } = useTheme();
	const codeWrap = useCodeWrap();
	const smartQuotes = useSmartQuotes();
	const weekStart = useWeekStart();
	const openOnStart = useOpenOnStart();
	const embedLoading = useEmbedLoading();
	return (
		<>
			<SectionTitle title="Preferences" description="How Kioku looks and behaves on this Mac" />
			<SettingsGroup title="Appearance">
				<SettingRow id="theme" label="Theme" description="Light, dark, or as macOS is set">
					<SegmentedControl<TTheme>
						value={theme}
						onValueChange={setTheme}
						options={[
							{ value: 'light', label: 'Light' },
							{ value: 'dark', label: 'Dark' },
							{ value: 'system', label: 'System' }
						]}
					/>
				</SettingRow>
				<SettingRow
					id="wrap-code"
					label="Wrap code"
					description="Long lines in code blocks wrap instead of scrolling"
				>
					<Switch
						aria-label="Wrap code"
						checked={codeWrap.isWrapped}
						onCheckedChange={() => codeWrap.toggle()}
					/>
				</SettingRow>
			</SettingsGroup>
			<SettingsGroup title="Pages">
				<SettingRow
					id="smart-quotes"
					label="Smart quotes"
					description="Typed quotes and apostrophes curl, except in code and equations"
				>
					<Switch
						aria-label="Smart quotes"
						checked={smartQuotes.isOn}
						onCheckedChange={(checked) => smartQuotes.set(checked)}
					/>
				</SettingRow>
				<SettingRow
					id="load-embeds"
					label="Load embeds"
					description="Videos, maps, playlists and other pages load as they come into view, or each on a click"
				>
					<SegmentedControl<TEmbedLoading>
						value={embedLoading}
						onValueChange={setEmbedLoading}
						options={[
							{ value: 'auto', label: 'Automatically' },
							{ value: 'click', label: 'On click' }
						]}
					/>
				</SettingRow>
				<SettingRow
					id="week-start"
					label="Start week on Monday"
					description="Calendars and new weekly repeats start their week on Monday, else on Sunday"
				>
					<Switch
						aria-label="Start week on Monday"
						checked={weekStart.isMonday}
						onCheckedChange={(checked) => weekStart.set(checked)}
					/>
				</SettingRow>
			</SettingsGroup>
			<SettingsGroup title="Starting Kioku">
				<SettingRow
					id="open-on-start"
					label="Open on start"
					description="Choose what opens when you start Kioku"
				>
					<SegmentedControl<TOpenOnStart>
						value={openOnStart.value}
						onValueChange={openOnStart.set}
						options={[
							{ value: 'last', label: 'Last workspace' },
							{ value: 'choose', label: 'Choose a workspace' }
						]}
					/>
				</SettingRow>
			</SettingsGroup>
		</>
	);
};

const WorkspaceSection: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const name = useFeatureState(workspace.tree.$name);
	const versions = useFeatureState(workspace.versions.$settings);
	const [user, setUser] = React.useState(workspace.info.user);
	return (
		<>
			<SectionTitle
				title="Workspace"
				description="This folder of pages, its versions, and the apps that work with it"
			/>
			<SettingsGroup>
				<SettingRow
					id="workspace-name"
					label="Name"
					description="Shown in the sidebar. Saved in the workspace, so it goes wherever the workspace goes."
					isStacked
				>
					<TextSetting
						key={name}
						label="Workspace name"
						value={name}
						placeholder={workspace.info.name}
						onCommit={(next) =>
							tryOrTell("Couldn't rename the workspace", () => workspace.settings.setName(next))
						}
					/>
				</SettingRow>
				<SettingRow id="folder" label="Folder" description={workspace.root} isPath>
					<Button
						variant="outline"
						size="sm"
						onClick={() =>
							void tryOrTell("Couldn't show the folder", () =>
								commands.revealInFinder(workspace.root, '')
							)
						}
					>
						Reveal in Finder
					</Button>
				</SettingRow>
			</SettingsGroup>
			<SettingsGroup title="Versions">
				<SettingRow
					id="author"
					label="Your name on versions"
					description="History shows it on the versions you save. Kept on this Mac, for this workspace."
					isStacked
				>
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
				</SettingRow>
				<SettingRow
					id="versions"
					label="Make versions"
					description="Your edits are saved on disk either way. Kept on this Mac, for this workspace."
				>
					<Select
						label="Make versions"
						value={versions.isAutomatic ? 'automatic' : 'manual'}
						onValueChange={(value) =>
							workspace.versions.setSettings({ isAutomatic: value === 'automatic' })
						}
						options={VERSION_MODES}
					/>
				</SettingRow>
				{versions.isAutomatic ? (
					<SettingRow
						id="version-break"
						label="After a break of"
						description="Also when you close Kioku, and at midnight"
					>
						<Select
							label="After a break of"
							value={String(versions.idleMinutes)}
							onValueChange={(value) =>
								workspace.versions.setSettings({ idleMinutes: Number(value) as TIdleMinutes })
							}
							options={IDLE_MINUTES.map((minutes) => ({
								value: String(minutes),
								label: `${minutes} min`
							}))}
						/>
					</SettingRow>
				) : null}
			</SettingsGroup>
			<SettingsGroup title="Connections">
				<SettingRow
					id="agents"
					label="Agents"
					description="Let Claude Code or another app read and edit this workspace, with every change credited"
				>
					<Button variant="outline" size="sm" onClick={() => shell.$isConnectOpen.set(true)}>
						Connect an agent…
					</Button>
				</SettingRow>
				<SettingRow
					id="import"
					label="Import from Notion"
					description="Bring pages and databases over from Notion, from its export or its API"
				>
					<Button variant="outline" size="sm" onClick={() => shell.$isImportOpen.set(true)}>
						Import…
					</Button>
				</SettingRow>
			</SettingsGroup>
		</>
	);
};

const VERSION_MODES = [
	{ value: 'automatic', label: 'Automatically' },
	{ value: 'manual', label: 'Only when I save' }
] as const;

/** Backing up to a git repository and syncing through it, see `SyncSettings` */
const SyncSection: React.FC = () => {
	const { versions } = useWorkspace();
	const settings = useFeatureState(versions.$settings);
	return (
		<>
			<SectionTitle
				title="Backup"
				description="Back up this workspace and sync it between your devices"
			/>
			<SettingTarget id="backup">
				<SyncSettings />
			</SettingTarget>
			<SettingsGroup>
				<SettingRow
					id="backup-after-version"
					label="Back up after each version"
					description="When the workspace is backed up. Kept on this Mac."
				>
					<Switch
						aria-label="Back up after each version"
						checked={settings.isBackupAfterVersion}
						onCheckedChange={(checked) => versions.setSettings({ isBackupAfterVersion: checked })}
					/>
				</SettingRow>
			</SettingsGroup>
		</>
	);
};

/**
 * The app's keyboard shortcuts, listed from the tables the shell's and the editor's keys run from, so the list never
 * drifts from what the keys do. Read only, as Notion's list is.
 */
const ShortcutsSection: React.FC = () => {
	const groups = React.useMemo(() => [...shellShortcuts(), ...editorShortcuts()], []);
	return (
		<>
			<SectionTitle
				title="Shortcuts"
				description="Keys for what you do most, as the menus and tooltips show them"
			/>
			<SettingTarget id="shortcuts">
				<div className="flex flex-col gap-8">
					{groups.map((group) => (
						<SettingsGroup key={group.title} title={group.title}>
							{group.rows.map((row) => (
								<div
									key={row.label}
									className="flex min-h-9 items-center justify-between gap-x-6 px-4 py-1.5"
								>
									<span className="text-base-content text-sm">{row.label}</span>
									<span className="flex shrink-0 items-center gap-1.5">
										{[...row.keys, ...(row.typed != null ? [row.typed] : [])].map((keys, index) => (
											<React.Fragment key={keys}>
												{index > 0 ? <span className="text-subtle text-xs">or</span> : null}
												<Kbd variant="chip" className={cn(keys === row.typed && 'font-mono')}>
													{keys}
												</Kbd>
											</React.Fragment>
										))}
									</span>
								</div>
							))}
						</SettingsGroup>
					))}
				</div>
			</SettingTarget>
		</>
	);
};

const AboutSection: React.FC = () => {
	return (
		<>
			<SectionTitle
				title="About"
				description="Notes in plain files you own, with every version kept"
			/>
			<SettingsGroup>
				<SettingRow id="version" label="Version" description={`${appConfig.name} ${BUILD}`}>
					<Button
						variant="outline"
						size="sm"
						onClick={() => void copyText(`${appConfig.name} ${BUILD}`, 'version')}
					>
						Copy
					</Button>
				</SettingRow>
				<SettingRow
					id="license"
					label="License"
					description="GNU Affero General Public License v3.0"
				>
					<LinkButton url={appConfig.links.license}>Read</LinkButton>
				</SettingRow>
				<SettingRow
					id="notices"
					label="Third-party software"
					description="The open-source libraries and fonts Kioku is built with, and their licenses"
				>
					<LinkButton url={appConfig.links.notices}>Read</LinkButton>
				</SettingRow>
				<SettingRow
					id="source"
					label="Source code"
					description="Kioku is open source, built in the open"
				>
					<LinkButton url={appConfig.links.source}>Open</LinkButton>
				</SettingRow>
				<SettingRow id="issues" label="Report a problem" description="Issues and ideas are welcome">
					<LinkButton url={appConfig.links.issues}>Open</LinkButton>
				</SettingRow>
			</SettingsGroup>
		</>
	);
};

const LinkButton: React.FC<{ url: string; children: string }> = (props) => {
	const { url, children } = props;
	return (
		<Button variant="outline" size="sm" onClick={() => openLink('url', url)}>
			{children}
		</Button>
	);
};

const SectionTitle: React.FC<{ title: string; description: string }> = (props) => {
	const { title, description } = props;
	return (
		<header className="flex flex-col gap-1">
			<h2 className="text-base-content text-xl font-medium">{title}</h2>
			<p className="text-subtle text-sm">{description}</p>
		</header>
	);
};

/**
 * Rows under a section's title on a card, divided by hairlines, so related settings read as one group, with a heading
 * of their own above the card when given
 */
const SettingsGroup: React.FC<{ title?: string; children: React.ReactNode }> = (props) => {
	const { title, children } = props;
	const rows = <Card variant="rows">{children}</Card>;
	if (title == null) {
		return rows;
	}
	return (
		<section aria-label={title} className="flex flex-col gap-3">
			<h3 className="text-base-content text-base font-medium">{title}</h3>
			{rows}
		</section>
	);
};

/** A setting's name and what it does on the left, its control on the right, or below it for a text field */
const SettingRow: React.FC<TSettingRowProps> = (props) => {
	const { id, label, description, isStacked = false, isPath = false, children } = props;
	const isHighlighted = useSettingFocus(id);
	return (
		<div
			data-setting={id}
			data-highlighted={isHighlighted ? '' : undefined}
			className={cn(
				'flex gap-x-6 gap-y-2 p-4 transition-colors duration-300 data-highlighted:bg-[color:color-mix(in_oklab,var(--base-content)_3%,var(--base-100))]',
				isStacked ? 'flex-col' : 'items-center justify-between'
			)}
		>
			<div className="flex min-w-0 flex-col gap-0.5">
				<span className="text-base-content text-sm font-medium">{label}</span>
				<span
					className={cn(
						'text-subtle text-sm text-pretty',
						isPath && 'font-mono break-all select-text'
					)}
				>
					{description}
				</span>
			</div>
			{children != null ? <div className="shrink-0">{children}</div> : null}
		</div>
	);
};

interface TSettingRowProps {
	/** Its entry in `SETTINGS_ENTRIES`, which ⌘K finds and lands on */
	id: string;
	label: string;
	description: string;
	/** The control goes below the text, for a field that needs the width */
	isStacked?: boolean;
	/** The description is a path, shown in full */
	isPath?: boolean;
	children?: React.ReactNode;
}

/**
 * A text field saved when it loses focus or on Return, like Notion's workspace name. Escape puts back what is saved;
 * a failed save puts it back too. Keyed by its value where it is used, so a value changed elsewhere starts it again.
 */
const TextSetting: React.FC<TTextSettingProps> = (props) => {
	const { label, value, placeholder, onCommit } = props;
	const [draft, setDraft] = React.useState(value);
	const commit = async (): Promise<void> => {
		if (draft.trim() === value.trim()) {
			return;
		}
		const ok = await onCommit(draft);
		if (!ok) {
			setDraft(value);
		}
	};
	return (
		<Input
			aria-label={label}
			value={draft}
			placeholder={placeholder}
			className="max-w-80"
			onChange={(e) => setDraft(e.target.value)}
			onBlur={() => void commit()}
			onKeyDown={(e) => {
				if (e.key === 'Enter') {
					e.currentTarget.blur();
				} else if (e.key === 'Escape' && draft !== value) {
					// Escape only undoes the typing
					e.stopPropagation();
					setDraft(value);
				}
			}}
		/>
	);
};

interface TTextSettingProps {
	label: string;
	value: string;
	placeholder?: string;
	/** Saves the text, resolving to whether it worked */
	onCommit: (value: string) => Promise<boolean>;
}

/** The setting ⌘K landed on, see `ShellCx.$settingsFocus` */
const SettingsFocusContext = React.createContext<{ id: string; at: number } | null>(null);

/**
 * Brings the setting `id` into view and highlights it for a moment when ⌘K lands on it, as the reference highlights a row a
 * link landed on
 */
function useSettingFocus(id: string): boolean {
	const focus = React.use(SettingsFocusContext);
	const at = focus?.id === id ? focus.at : null;
	// The landing the highlight has faded for
	const [fadedAt, setFadedAt] = React.useState<number | null>(null);
	React.useEffect(() => {
		if (at == null) {
			return;
		}
		document.querySelector(`[data-setting="${id}"]`)?.scrollIntoView({ block: 'center' });
		const timer = window.setTimeout(() => setFadedAt(at), HIGHLIGHT_MS);
		return () => window.clearTimeout(timer);
	}, [at, id]);
	return at != null && fadedAt !== at;
}

const HIGHLIGHT_MS = 1600;

/** A setting that isn't one row, such as Sync's, which ⌘K lands on as on a row */
const SettingTarget: React.FC<{ id: string; children: React.ReactNode }> = (props) => {
	const { id, children } = props;
	const isHighlighted = useSettingFocus(id);
	return (
		<div
			data-setting={id}
			data-highlighted={isHighlighted ? '' : undefined}
			className="-mx-2 rounded px-2 transition-colors duration-300 data-highlighted:bg-[color:color-mix(in_oklab,var(--base-content)_3%,var(--base-100))]"
		>
			{children}
		</div>
	);
};
