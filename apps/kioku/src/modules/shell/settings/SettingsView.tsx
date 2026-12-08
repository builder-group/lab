import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	ComponentIcon,
	copyText,
	FolderIcon,
	HistoryIcon,
	InfoIcon,
	Input,
	Kbd,
	KeyboardIcon,
	SegmentedControl,
	Select,
	SettingRow,
	SettingsGroup,
	SidebarRow,
	SidebarSection,
	Slider,
	SliderEnds,
	SlidersHorizontalIcon,
	Switch,
	tryOrTell,
	useTheme,
	WindowHeader,
	type TIcon,
	type TSettingRowProps,
	type TTheme
} from '@/components';
import { appConfig, commands, openLink } from '@/environment';
import { useWeekStart } from '@/hooks';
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
import { SIZE_RANGE, useInterfaceSize, usePageTextSize, type TSize } from './sizes';

/**
 * The sections of Settings, listed in its sidebar under their group, the person's before the workspace's as in Notion,
 * the app's own, its shortcuts and About, then the pages for people who build Kioku while Developer tools is on
 */
export const SETTINGS_SECTIONS: TSettingsSectionInfo[] = [
	{ id: 'preferences', label: 'Preferences', icon: SlidersHorizontalIcon, group: 'On this Mac' },
	{ id: 'workspace', label: 'Workspace', icon: FolderIcon, group: 'This workspace' },
	{ id: 'sync', label: 'Versions and backup', icon: HistoryIcon, group: 'This workspace' },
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
				{/* The pane's title in its bar, as System Settings' toolbar shows it */}
				<WindowHeader className="pr-1.5 pl-4">
					<h1 className="text-base-content truncate px-1 text-base font-semibold">{label}</h1>
				</WindowHeader>
				<div className="min-h-0 flex-1 overflow-y-auto">
					<main
						aria-label={`Settings: ${label}`}
						className={cn(
							'mx-auto flex w-full flex-col pb-12',
							// Components shows its examples side by side in both themes, which needs a page's width
							section === 'components'
								? 'max-w-(--w-page-wide) gap-10 px-10 pt-8'
								: // A group's card 56px below the one above, its heading between, as System Settings'
									'max-w-(--w-settings-column) gap-(--gap-settings-group) px-5 pt-5'
						)}
					>
						{section === 'preferences' ? <PreferencesSection /> : null}
						{section === 'workspace' ? <WorkspaceSection shell={shell} /> : null}
						{section === 'sync' ? <VersionsSection /> : null}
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
		<nav aria-label="Settings sections" className="flex flex-col px-2.5 pt-1">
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
									<item.icon />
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
												<entry.icon />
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

/**
 * The person's own settings on this Mac, grouped as Notion's Preferences are: how Kioku looks, how pages behave, and
 * the app itself, the most used first in each
 */
const PreferencesSection: React.FC = () => {
	const { theme, setTheme } = useTheme();
	const codeWrap = useCodeWrap();
	const smartQuotes = useSmartQuotes();
	const weekStart = useWeekStart();
	const openOnStart = useOpenOnStart();
	const embedLoading = useEmbedLoading();
	const developerTools = useDeveloperTools();
	const interfaceSize = useInterfaceSize();
	const pageTextSize = usePageTextSize();
	return (
		<>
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
					id="interface-size"
					label="Interface size"
					description="The sidebar, bars, menus and Settings"
				>
					<SizeSlider label="Interface size" size={interfaceSize} />
				</Setting>
				<Setting
					id="page-text-size"
					label="Page text size"
					description="Text in pages and databases"
				>
					<SizeSlider label="Page text size" size={pageTextSize} />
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
					<Select<TFrameLoading>
						variant="ghost"
						label="Load embeds"
						value={embedLoading}
						onValueChange={setEmbedLoading}
						options={EMBED_LOADING}
					/>
				</Setting>
			</SettingsGroup>
			<SettingsGroup title="App">
				<Setting
					id="open-on-start"
					label="Open on start"
					description="What opens when you start Kioku"
				>
					<Select<TOpenOnStart>
						variant="ghost"
						label="Open on start"
						value={openOnStart.value}
						onValueChange={openOnStart.set}
						options={OPEN_ON_START}
					/>
				</Setting>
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

/** A size between a small and a large A, in 5% steps, with its percentage */
const SizeSlider: React.FC<{ label: string; size: TSize }> = (props) => {
	const { label, size } = props;
	return (
		<SliderEnds value={size.value}>
			<Slider
				aria-label={label}
				min={SIZE_RANGE.min}
				max={SIZE_RANGE.max}
				step={SIZE_RANGE.step}
				hasTicks
				value={size.value}
				onValueChange={size.set}
				className="w-40"
			/>
		</SliderEnds>
	);
};

const EMBED_LOADING = [
	{ value: 'auto', label: 'Automatically' },
	{ value: 'click', label: 'On click' }
] as const;

const OPEN_ON_START = [
	{ value: 'last', label: 'Last workspace' },
	{ value: 'choose', label: 'Choose a workspace' }
] as const;

/** What is set once for the folder: its name, where it is, and the apps that connect to it */
const WorkspaceSection: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const name = useFeatureState(workspace.tree.$name);
	return (
		<>
			<SettingsGroup title="General">
				<Setting
					id="workspace-name"
					label="Name"
					description="Shown in the sidebar. Saved in the workspace, so it goes wherever the workspace goes."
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
						variant="solid"
						size="regular"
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
				<Setting
					id="agents"
					label="Agents"
					description="Let Claude Code or another app read and edit this workspace, with every change credited"
				>
					<Button variant="solid" size="regular" onClick={() => shell.$isConnectOpen.set(true)}>
						Connect an agent…
					</Button>
				</Setting>
				<Setting
					id="import"
					label="Import from Notion"
					description="Bring pages and databases over from Notion, from its export or its API"
				>
					<Button variant="solid" size="regular" onClick={() => shell.$isImportOpen.set(true)}>
						Import…
					</Button>
				</Setting>
			</SettingsGroup>
		</>
	);
};

/**
 * The workspace's versions and their copy elsewhere, one flow on one page: backing up to a git repository and syncing
 * through it, see `SyncSettings`, first, since History's backup badge and the setup card land on it, then when versions
 * are made and the name they carry. All of it is kept on this Mac, for this workspace.
 */
const VersionsSection: React.FC = () => {
	const workspace = useWorkspace();
	const { versions } = workspace;
	const settings = useFeatureState(versions.$settings);
	// Backing up after each version waits for a backup: until one is set up, the switch is off and dimmed, as a
	// Mac's setting that depends on another, keeping the choice for when there is one
	const hasBackup = useFeatureState(versions.$sync).remote != null;
	const [user, setUser] = React.useState(workspace.info.user);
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
			</SettingsGroup>
		</>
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

/**
 * The app's keyboard shortcuts, listed from the tables the shell's and the editor's keys run from, so the list never
 * drifts from what the keys do. Read only, as Notion's list is.
 */
const ShortcutsSection: React.FC = () => {
	const groups = React.useMemo(() => [...shellShortcuts(), ...editorShortcuts()], []);
	return (
		<>
			<SettingTarget id="shortcuts" className="rounded-(--radius-group)">
				<div className="flex flex-col gap-(--gap-settings-group)">
					{groups.map((group) => (
						<SettingsGroup key={group.title} title={group.title}>
							{group.rows.map((row) => (
								<SettingRow key={row.label} label={row.label}>
									<span className="flex shrink-0 items-center gap-1.5">
										{[...row.keys, ...(row.typed != null ? [row.typed] : [])].map((keys, index) => (
											<React.Fragment key={keys}>
												{index > 0 ? <span className="text-muted text-xs">or</span> : null}
												<Kbd variant="value" className={cn(keys === row.typed && 'font-mono')}>
													{keys}
												</Kbd>
											</React.Fragment>
										))}
									</span>
								</SettingRow>
							))}
						</SettingsGroup>
					))}
				</div>
			</SettingTarget>
		</>
	);
};

/**
 * Kioku itself, as System Settings' About: the app's icon and name over a card of its version and links. The version
 * row stays a row, which ⌘K lands on and Copy copies for a report.
 */
const AboutSection: React.FC = () => {
	return (
		<>
			<header className="flex flex-col items-center gap-2 pt-3">
				<img
					src={appConfig.icon}
					alt=""
					draggable={false}
					className="size-[round(calc(64px*var(--ui-scale)),1px)] select-none"
				/>
				<h2 className="text-base-content text-base font-bold">{appConfig.name}</h2>
			</header>
			<SettingsGroup>
				<Setting id="version" label="Version" description={`${appConfig.name} ${BUILD}`}>
					<Button
						variant="solid"
						size="regular"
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
		<Button variant="solid" size="regular" onClick={() => openLink('url', url)}>
			{children}
		</Button>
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
 * It sits at the row's end as a grouped form's field does on macOS 27, 200px wide with its text right-aligned in line
 * with the controls above and below, its well showing under the pointer and while it is edited.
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
			variant="ghost"
			className="-mr-2 [field-sizing:fixed] w-50 text-right font-normal"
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
 * link landed on, and gives its control the keys, so the setting found can be changed at once. The landing ends as the
 * highlight fades, so the row shows plain when its section shows again.
 */
function useSettingFocus(id: string): boolean {
	const { tabs } = useWorkspace();
	const focus = React.use(SettingsFocusContext);
	const at = focus?.id === id ? focus.at : null;
	React.useEffect(() => {
		if (at == null) {
			return;
		}
		const row = document.querySelector<HTMLElement>(`[data-setting="${id}"]`);
		row?.scrollIntoView({ block: 'center' });
		// After the palette has closed and given focus back
		const frame = window.requestAnimationFrame(() =>
			row?.querySelector<HTMLElement>(SETTING_CONTROL)?.focus({ preventScroll: true })
		);
		const timer = window.setTimeout(() => tabs.$settingsFocus.set(null), HIGHLIGHT_MS);
		return () => {
			window.cancelAnimationFrame(frame);
			window.clearTimeout(timer);
		};
	}, [at, id, tabs]);
	return at != null;
}

/** The first control of a setting that takes the keys: a switch, a select, a field, a slider's knob or a button */
const SETTING_CONTROL =
	'button:not(:disabled,[tabindex="-1"]), input:not(:disabled,[type="hidden"],[tabindex="-1"]), [role="switch"]:not([tabindex="-1"])';

const HIGHLIGHT_MS = 1600;

/**
 * A setting that isn't one row, which ⌘K lands on as on a row: Backup's form, a row of its card with a row's padding,
 * or the whole list of Shortcuts, placed by `className`
 */
const SettingTarget: React.FC<{ id: string; className?: string; children: React.ReactNode }> = (
	props
) => {
	const { id, className = 'px-2.5 py-1.75', children } = props;
	const isHighlighted = useSettingFocus(id);
	return (
		<div
			data-setting={id}
			data-highlighted={isHighlighted ? '' : undefined}
			className={cn('data-highlighted:bg-surface-hover transition-colors duration-300', className)}
		>
			{children}
		</div>
	);
};
