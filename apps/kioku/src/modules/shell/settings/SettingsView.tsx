import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	Card,
	CloudIcon,
	ComponentIcon,
	copyText,
	FolderIcon,
	InfoIcon,
	Input,
	Kbd,
	KeyboardIcon,
	SegmentedControl,
	Select,
	SettingRow,
	SidebarRow,
	SidebarSection,
	SlidersHorizontalIcon,
	Switch,
	tryOrTell,
	useTheme,
	useWeekStart,
	WindowHeader,
	type TIcon,
	type TSettingRowProps,
	type TTheme
} from '@/components';
import { appConfig, commands, openLink } from '@/environment';
import { BUILD, cn } from '@/lib';
import { ComponentsSection, DESIGN_CATEGORIES, designCategory } from '../../design';
import {
	editorShortcuts,
	setEmbedLoading,
	useCodeWrap,
	useEmbedLoading,
	useSmartQuotes,
	type TFrameLoading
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
import { useDeveloperTools } from './developer-tools';

/**
 * The sections of Settings, listed in its sidebar under their group, the person's before the workspace's as in Notion,
 * the app's own, its shortcuts and About, then the pages for people who build Kioku while Developer tools is on
 */
export const SETTINGS_SECTIONS: TSettingsSectionInfo[] = [
	{ id: 'preferences', label: 'Preferences', icon: SlidersHorizontalIcon, group: 'On this Mac' },
	{ id: 'workspace', label: 'Workspace', icon: FolderIcon, group: 'This workspace' },
	{ id: 'sync', label: 'Backup', icon: CloudIcon, group: 'This workspace' },
	{ id: 'shortcuts', label: 'Shortcuts', icon: KeyboardIcon, group: appConfig.name },
	{ id: 'about', label: 'About', icon: InfoIcon, group: appConfig.name },
	{
		id: 'components',
		label: 'Components',
		icon: ComponentIcon,
		group: 'Developer',
		isDeveloper: true
	}
];

export interface TSettingsSectionInfo {
	id: TSettingsSection;
	label: string;
	icon: TIcon;
	group: string;
	/** Listed only while Developer tools is on */
	isDeveloper?: boolean;
}

/** The sections Settings lists now, the developer ones only while Developer tools is on */
export function useSettingsSections(): TSettingsSectionInfo[] {
	const developerTools = useDeveloperTools();
	return SETTINGS_SECTIONS.filter((item) => item.isDeveloper !== true || developerTools.isOn);
}

/**
 * Settings as a mode of its own: its sidebar lists the sections and its tab shows the chosen one, opened by ⌘,,
 * the app menu's Settings…, the workspace menu and ⌘K. What is the person's on this Mac, such as the theme, is kept on
 * the device; what belongs to the workspace, such as its name, goes into kioku.yaml. See
 * docs/decisions/personal-state-stays-on-the-device.md and docs/decisions/tabs-and-modes.md.
 */
export const SettingsView: React.FC<{ shell: ShellCx; section: TSettingsSection }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const part = useFeatureState(workspace.tabs.$settingsPart);
	const sections = useSettingsSections();
	// A section listed no more, such as Components once Developer tools is off, shows Preferences
	const section = sections.some((s) => s.id === props.section) ? props.section : 'preferences';
	const label = SETTINGS_SECTIONS.find((s) => s.id === section)?.label ?? 'Settings';
	const focus = useFeatureState(workspace.tabs.$settingsFocus);
	return (
		<SettingsFocusContext value={focus}>
			<div className="flex min-h-0 min-w-0 flex-1 flex-col">
				<WindowHeader className="pr-1.5 pl-4">
					<span className="text-muted truncate px-1 text-sm">Settings</span>
					<span className="text-faint text-sm">/</span>
					<span className="text-base-content truncate px-1 text-sm">{label}</span>
				</WindowHeader>
				<div className="min-h-0 flex-1 overflow-y-auto">
					<main
						aria-label={`Settings: ${label}`}
						className={cn(
							'mx-auto flex flex-col gap-8 px-10 pt-8 pb-12',
							// Components shows its examples side by side in both themes, which needs a page's width
							section === 'components' ? 'max-w-(--w-page-wide)' : 'max-w-(--w-settings-column)'
						)}
					>
						{section === 'preferences' ? <PreferencesSection /> : null}
						{section === 'workspace' ? <WorkspaceSection shell={shell} /> : null}
						{section === 'sync' ? <SyncSection /> : null}
						{section === 'shortcuts' ? <ShortcutsSection /> : null}
						{section === 'about' ? <AboutSection /> : null}
						{section === 'components' ? <ComponentsSection part={part} /> : null}
					</main>
				</div>
			</div>
		</SettingsFocusContext>
	);
};

/**
 * The Settings sidebar: its sections under their groups, the shown one selected, each showing in the Settings
 * tab. Components lists its categories under it while it shows.
 */
export const SettingsNav: React.FC<{ shell: ShellCx; section: TSettingsSection | null }> = (
	props
) => {
	const { shell, section } = props;
	const workspace = useWorkspace();
	const part = useFeatureState(workspace.tabs.$settingsPart);
	const sections = useSettingsSections();
	const groups = [...new Set(sections.map((item) => item.group))];
	const category = section === 'components' ? designCategory(part).id : null;
	return (
		<nav aria-label="Settings sections" className="flex flex-col gap-px px-2 pt-1">
			{groups.map((group) => (
				<React.Fragment key={group}>
					<SidebarSection label={group} className="not-first:mt-(--sidebar-section-gap)" />
					{sections
						.filter((item) => item.group === group)
						.map((item) => (
							<React.Fragment key={item.id}>
								<SidebarRow
									type="button"
									isActive={item.id === section && category == null}
									aria-current={item.id === section ? 'page' : undefined}
									onClick={() => shell.openSettings(item.id)}
								>
									<item.icon className="size-(--icon-sm)" />
									{item.label}
								</SidebarRow>
								{item.id === 'components' && category != null
									? DESIGN_CATEGORIES.map((entry) => (
											<SidebarRow
												key={entry.id}
												type="button"
												isActive={entry.id === category}
												aria-current={entry.id === category ? 'page' : undefined}
												onClick={() => shell.openSettings('components', { part: entry.id })}
												className="pl-7"
											>
												<entry.icon className="size-(--icon-sm)" />
												{entry.label}
											</SidebarRow>
										))
									: null}
							</React.Fragment>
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
	const developerTools = useDeveloperTools();
	return (
		<>
			<SectionTitle title="Preferences" description="How Kioku looks and behaves on this Mac" />
			<SettingsGroup title="Appearance">
				<Setting id="theme" label="Theme" description="Light, dark, or as macOS is set">
					<SegmentedControl<TTheme>
						value={theme}
						onValueChange={setTheme}
						options={[
							{ value: 'light', label: 'Light' },
							{ value: 'dark', label: 'Dark' },
							{ value: 'system', label: 'System' }
						]}
					/>
				</Setting>
				<Setting
					id="wrap-code"
					label="Wrap code"
					description="Long lines in code blocks wrap instead of scrolling"
				>
					<Switch
						aria-label="Wrap code"
						checked={codeWrap.isWrapped}
						onCheckedChange={() => codeWrap.toggle()}
					/>
				</Setting>
			</SettingsGroup>
			<SettingsGroup title="Pages">
				<Setting
					id="smart-quotes"
					label="Smart quotes"
					description="Typed quotes and apostrophes curl, except in code and equations"
				>
					<Switch
						aria-label="Smart quotes"
						checked={smartQuotes.isOn}
						onCheckedChange={(checked) => smartQuotes.set(checked)}
					/>
				</Setting>
				<Setting
					id="load-embeds"
					label="Load embeds"
					description="Videos, maps, playlists and other pages load as they come into view, or each on a click"
				>
					<SegmentedControl<TFrameLoading>
						value={embedLoading}
						onValueChange={setEmbedLoading}
						options={[
							{ value: 'auto', label: 'Automatically' },
							{ value: 'click', label: 'On click' }
						]}
					/>
				</Setting>
				<Setting
					id="week-start"
					label="Start week on Monday"
					description="Calendars and new weekly repeats start their week on Monday, else on Sunday"
				>
					<Switch
						aria-label="Start week on Monday"
						checked={weekStart.isMonday}
						onCheckedChange={(checked) => weekStart.set(checked)}
					/>
				</Setting>
			</SettingsGroup>
			<SettingsGroup title="Starting Kioku">
				<Setting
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
				</Setting>
			</SettingsGroup>
			<SettingsGroup title="Developer">
				<Setting
					id="developer-tools"
					label="Developer tools"
					description="Settings lists Components, the app's parts in their states, for people who build Kioku"
				>
					<Switch
						aria-label="Developer tools"
						checked={developerTools.isOn}
						onCheckedChange={(checked) => developerTools.set(checked)}
					/>
				</Setting>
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
				<Setting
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
				</Setting>
				<Setting id="folder" label="Folder" description={workspace.root} isPath>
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
				</Setting>
			</SettingsGroup>
			<SettingsGroup title="Versions">
				<Setting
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
				</Setting>
				<Setting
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
				</Setting>
				{versions.isAutomatic ? (
					<Setting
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
					</Setting>
				) : null}
			</SettingsGroup>
			<SettingsGroup title="Connections">
				<Setting
					id="agents"
					label="Agents"
					description="Let Claude Code or another app read and edit this workspace, with every change credited"
				>
					<Button variant="outline" size="sm" onClick={() => shell.$isConnectOpen.set(true)}>
						Connect an agent…
					</Button>
				</Setting>
				<Setting
					id="import"
					label="Import from Notion"
					description="Bring pages and databases over from Notion, from its export or its API"
				>
					<Button variant="outline" size="sm" onClick={() => shell.$isImportOpen.set(true)}>
						Import…
					</Button>
				</Setting>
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
				<Setting
					id="backup-after-version"
					label="Back up after each version"
					description="When the workspace is backed up. Kept on this Mac."
				>
					<Switch
						aria-label="Back up after each version"
						checked={settings.isBackupAfterVersion}
						onCheckedChange={(checked) => versions.setSettings({ isBackupAfterVersion: checked })}
					/>
				</Setting>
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
				<Setting id="version" label="Version" description={`${appConfig.name} ${BUILD}`}>
					<Button
						variant="outline"
						size="sm"
						onClick={() => void copyText(`${appConfig.name} ${BUILD}`, 'version')}
					>
						Copy
					</Button>
				</Setting>
				<Setting id="license" label="License" description="GNU Affero General Public License v3.0">
					<LinkButton url={appConfig.links.license}>Read</LinkButton>
				</Setting>
				<Setting
					id="notices"
					label="Third-party software"
					description="The open-source libraries and fonts Kioku is built with, and their licenses"
				>
					<LinkButton url={appConfig.links.notices}>Read</LinkButton>
				</Setting>
				<Setting
					id="source"
					label="Source code"
					description="Kioku is open source, built in the open"
				>
					<LinkButton url={appConfig.links.source}>Open</LinkButton>
				</Setting>
				<Setting id="issues" label="Report a problem" description="Issues and ideas are welcome">
					<LinkButton url={appConfig.links.issues}>Open</LinkButton>
				</Setting>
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

/**
 * A setting's row, `SettingRow`, by its entry in `SETTINGS_ENTRIES`, which ⌘K finds: the row ⌘K lands on scrolls into
 * view and is highlighted for a moment
 */
const Setting: React.FC<TSettingProps> = (props) => {
	const { id, ...rest } = props;
	return <SettingRow data-setting={id} isHighlighted={useSettingFocus(id)} {...rest} />;
};

interface TSettingProps extends Omit<TSettingRowProps, 'isHighlighted' | 'isAligned'> {
	/** Its entry in `SETTINGS_ENTRIES`, which ⌘K finds and lands on */
	id: string;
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

/** The setting a link landed on, see `TabsCx.$settingsFocus` */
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
