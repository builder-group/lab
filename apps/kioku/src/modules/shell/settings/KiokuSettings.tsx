import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	Card,
	copyText,
	FolderIcon,
	Kbd,
	SegmentedControl,
	Select,
	SettingRow,
	SettingsGroup,
	SidebarRow,
	SidebarSection,
	Slider,
	SliderEnds,
	Switch,
	useTheme,
	type TTheme
} from '@/components';
import { appConfig, openLink } from '@/environment';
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
import { glimpseName } from '../home/home-view';
import { useGlimpses } from '../home/use-glimpses';
import { shellShortcuts } from '../shortcuts';
import { SearchField } from '../sidebar/SearchField';
import { useOpenOnStart, type TOpenOnStart } from '../start/start-folders';
import type { WindowCx } from '../window/WindowCx';
import { useDeveloperTools } from './developer-tools';
import { Setting, SettingsNavGroup, SettingsPage, SettingTarget } from './setting-parts';
import { sectionInfo, useKiokuSections, type TKiokuSection } from './settings-sections';
import { SIZE_RANGE, useInterfaceSize, usePageTextSize, type TSize } from './sizes';

/**
 * Kioku settings, the app's own on this Mac and the same in every workspace, a place of the window as Home is: a
 * sidebar of its sections and the workspaces, and the section shown in a card beside it, as a workspace's settings
 * show, without the sidebar's modes, since no workspace shows. A workspace's row opens it at its own settings. See
 * docs/decisions/personal-state-stays-on-the-device.md.
 */
export const KiokuSettings: React.FC<TKiokuSettingsProps> = (props) => {
	const { window: place, sidebarWidth, workspaces, onOpenWorkspace } = props;
	const sections = useKiokuSections();
	const shown = useFeatureState(place.$kiokuSettings);
	// A section listed no more, such as Components once Developer tools is off, shows Preferences
	const section = sections.some((s) => s.id === shown.section) ? shown.section : 'preferences';
	const at = useFeatureState(place.$settingsFocus);
	const focus = React.useMemo(
		() => ({ at, clear: () => place.$settingsFocus.set(null) }),
		[at, place]
	);
	return (
		<div className="flex min-h-0 flex-1">
			<nav
				aria-label="Sidebar"
				style={{ width: sidebarWidth }}
				className="density-sidebar flex shrink-0 flex-col"
			>
				<div className="flex shrink-0 flex-col px-2.5 pb-2">
					<SearchField label="Search settings" onClick={() => place.$isPaletteOpen.set(true)} />
				</div>
				<div className="scroll-fade-y flex min-h-0 flex-1 flex-col overflow-y-auto">
					<KiokuSettingsNav
						window={place}
						section={section}
						part={shown.part}
						workspaces={workspaces}
						onOpenWorkspace={onOpenWorkspace}
					/>
				</div>
			</nav>
			<div className="isolate flex min-w-0 flex-1 pr-2 pb-2">
				<Card variant="panel" className="min-w-0 flex-1">
					<SettingsPage
						label={sectionInfo(section).label}
						isWide={section === 'components'}
						focus={focus}
					>
						{section === 'preferences' ? <PreferencesSection /> : null}
						{section === 'shortcuts' ? <ShortcutsSection /> : null}
						{section === 'about' ? <AboutSection /> : null}
						{section === 'components' ? <ComponentsSection part={shown.part} /> : null}
					</SettingsPage>
				</Card>
			</div>
		</div>
	);
};

interface TKiokuSettingsProps {
	window: WindowCx;
	/** The sidebar's width, the workspace's, so the two settings look alike */
	sidebarWidth: number;
	/** The workspaces this device remembers, newest first, as Home lists them */
	workspaces: string[];
	/** Opens the workspace at `path` in this window at its settings */
	onOpenWorkspace: (path: string) => void;
}

/**
 * Kioku settings' sidebar: its sections under "Kioku", Components' categories under it while it shows, then the
 * workspaces this device remembers, each opening at its own settings
 */
const KiokuSettingsNav: React.FC<TKiokuSettingsNavProps> = (props) => {
	const { window: place, section, part, workspaces, onOpenWorkspace } = props;
	const sections = useKiokuSections();
	const glimpses = useGlimpses(workspaces);
	const category = section === 'components' ? designCategory(part).id : null;
	return (
		<nav aria-label="Settings sections" className="flex flex-col px-2.5 pt-1 pb-2">
			<SettingsNavGroup
				label={appConfig.name}
				sections={sections}
				current={section}
				isWithin={category != null}
				onOpen={(id) => place.openSettings(id as TKiokuSection)}
			>
				{category != null
					? DESIGN_CATEGORIES.map((entry) => (
							<SidebarRow
								key={entry.id}
								type="button"
								isActive={entry.id === category}
								aria-current={entry.id === category ? 'page' : undefined}
								onClick={() => place.openSettings('components', { part: entry.id })}
								className="pl-7"
							>
								<entry.icon />
								<span className="label-fade flex-1">{entry.label}</span>
							</SidebarRow>
						))
					: null}
			</SettingsNavGroup>
			{workspaces.length > 0 ? (
				<>
					<SidebarSection label="Workspaces" className="mt-(--sidebar-section-gap)" />
					{workspaces.map((path) => (
						<SidebarRow key={path} type="button" title={path} onClick={() => onOpenWorkspace(path)}>
							<FolderIcon />
							<span className="label-fade flex-1">{glimpseName(glimpses[path], path)}</span>
						</SidebarRow>
					))}
				</>
			) : null}
		</nav>
	);
};

interface TKiokuSettingsNavProps {
	window: WindowCx;
	section: TKiokuSection;
	part: string | null;
	workspaces: string[];
	onOpenWorkspace: (path: string) => void;
}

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
				<Setting id="theme" label="Theme">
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
				<Setting id="interface-size" label="Interface size">
					<SizeSlider label="Interface size" size={interfaceSize} />
				</Setting>
				<Setting id="page-text-size" label="Page text size">
					<SizeSlider label="Page text size" size={pageTextSize} />
				</Setting>
				<Setting id="wrap-code" label="Wrap code">
					<Switch
						aria-label="Wrap code"
						checked={codeWrap.isWrapped}
						onCheckedChange={() => codeWrap.toggle()}
					/>
				</Setting>
			</SettingsGroup>
			<SettingsGroup title="Pages">
				<Setting id="week-start" label="Start week on Monday">
					<Switch
						aria-label="Start week on Monday"
						checked={weekStart.isMonday}
						onCheckedChange={(checked) => weekStart.set(checked)}
					/>
				</Setting>
				<Setting id="smart-quotes" label="Smart quotes">
					<Switch
						aria-label="Smart quotes"
						checked={smartQuotes.isOn}
						onCheckedChange={(checked) => smartQuotes.set(checked)}
					/>
				</Setting>
				<Setting id="load-embeds" label="Load embeds">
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
				<Setting id="open-on-start" label="Open on start">
					<Select<TOpenOnStart>
						variant="ghost"
						label="Open on start"
						value={openOnStart.value}
						onValueChange={openOnStart.set}
						options={OPEN_ON_START}
					/>
				</Setting>
				<Setting id="developer-tools" label="Developer tools">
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
						onClick={() => void copyText(`${appConfig.name} ${BUILD}`, 'version')}
					>
						Copy
					</Button>
				</Setting>
				<Setting id="license" label="License">
					<LinkButton url={appConfig.links.license}>Read</LinkButton>
				</Setting>
				<Setting id="notices" label="Third-party software">
					<LinkButton url={appConfig.links.notices}>Read</LinkButton>
				</Setting>
				<Setting id="source" label="Source code">
					<LinkButton url={appConfig.links.source}>Open</LinkButton>
				</Setting>
				<Setting id="issues" label="Report a problem">
					<LinkButton url={appConfig.links.issues}>Open</LinkButton>
				</Setting>
			</SettingsGroup>
		</>
	);
};

const LinkButton: React.FC<{ url: string; children: string }> = (props) => {
	const { url, children } = props;
	return (
		<Button variant="solid" onClick={() => openLink('url', url)}>
			{children}
		</Button>
	);
};
