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
import { ComponentsSection, DESIGN_CATEGORIES, DESIGN_GROUPS, designCategory } from '../../design';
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
import type { TKiokuSettingsTab, WindowCx } from '../window/WindowCx';
import { useDeveloperTools } from './developer-tools';
import { Setting, SettingsNavGroup, SettingsPage, SettingTarget } from './setting-parts';
import { EMBED_LOADING, OPEN_ON_START, THEMES } from './setting-values';
import { sectionInfo, useKiokuSections, type TKiokuSection } from './settings-sections';
import { SIZE_RANGE, useInterfaceSize, usePageTextSize, type TSize } from './sizes';

/**
 * Kioku settings, the app's own on this Mac and the same in every workspace, the window's own tab: the section shown in
 * a card, as a workspace's settings show, beside its sidebar, `KiokuSettingsSidebar`. See
 * docs/decisions/personal-state-stays-on-the-device.md.
 */
export const KiokuSettings: React.FC<{ window: WindowCx }> = (props) => {
	const { window: place } = props;
	const shown = useShownSection(place);
	const at = useFeatureState(place.$settingsFocus);
	const focus = React.useMemo(
		() => ({ at, clear: () => place.$settingsFocus.set(null) }),
		[at, place]
	);
	return (
		<Card variant="panel" className="min-w-0 flex-1">
			<SettingsPage
				label={sectionInfo(shown.section).label}
				isWide={shown.section === 'components'}
				focus={focus}
			>
				{shown.section === 'general' ? <GeneralSection /> : null}
				{shown.section === 'appearance' ? <AppearanceSection /> : null}
				{shown.section === 'shortcuts' ? <ShortcutsSection /> : null}
				{shown.section === 'about' ? <AboutSection /> : null}
				{shown.section === 'components' ? <ComponentsSection part={shown.part} /> : null}
			</SettingsPage>
		</Card>
	);
};

/**
 * Kioku settings' sidebar, laid out as a workspace's: the search, its sections with no heading over them, the workspaces
 * this device remembers, each opening at its own settings, then while Developer tools is on a Developer heading over
 * Components, with its categories under it while it shows
 */
export const KiokuSettingsSidebar: React.FC<TKiokuSettingsSidebarProps> = (props) => {
	const { window: place, workspaces, onOpenWorkspace } = props;
	const sections = useKiokuSections();
	const shown = useShownSection(place);
	const glimpses = useGlimpses(workspaces);
	const category = shown.section === 'components' ? designCategory(shown.part).id : null;
	const appSections = sections.filter((section) => section.isDeveloper !== true);
	const developerSections = sections.filter((section) => section.isDeveloper === true);
	const open = (id: string): void => place.openSettings(id as TKiokuSection);
	return (
		<>
			<div className="flex shrink-0 flex-col px-2.5 pb-2">
				<SearchField label="Search settings" onClick={() => place.$isPaletteOpen.set(true)} />
			</div>
			<div className="scroll-fade-y flex min-h-0 flex-1 flex-col overflow-y-auto">
				<nav aria-label="Settings sections" className="flex flex-col px-2.5 pt-1 pb-2">
					<SettingsNavGroup sections={appSections} current={shown.section} onOpen={open} />
					{workspaces.length > 0 ? (
						<>
							<SidebarSection label="Workspaces" className="mt-(--sidebar-section-gap)" />
							{workspaces.map((path) => (
								<SidebarRow
									key={path}
									type="button"
									title={path}
									onClick={() => onOpenWorkspace(path)}
								>
									<FolderIcon />
									<span className="label-fade flex-1">{glimpseName(glimpses[path], path)}</span>
								</SidebarRow>
							))}
						</>
					) : null}
					{developerSections.length > 0 ? (
						<SettingsNavGroup
							label="Developer"
							sections={developerSections}
							current={shown.section}
							isWithin={category != null}
							onOpen={open}
							parts={
								category != null
									? DESIGN_CATEGORIES.map((entry, index) => (
											<React.Fragment key={entry.id}>
												{/* Each group's name above its first category, the library's apart from Kioku's own */}
												{entry.group !== DESIGN_CATEGORIES[index - 1]?.group ? (
													<SidebarSection label={DESIGN_GROUPS[entry.group]} className="pl-7" />
												) : null}
												<SidebarRow
													type="button"
													isCurrent={entry.id === category}
													aria-current={entry.id === category ? 'page' : undefined}
													onClick={() => place.openSettings('components', { part: entry.id })}
													className="pl-7"
												>
													<entry.icon />
													<span className="label-fade flex-1">{entry.label}</span>
												</SidebarRow>
											</React.Fragment>
										))
									: null
							}
						/>
					) : null}
				</nav>
			</div>
		</>
	);
};

interface TKiokuSettingsSidebarProps {
	window: WindowCx;
	/** The workspaces this device remembers, newest first, as Home lists them */
	workspaces: string[];
	/** Opens the workspace at `path` in this window at its settings */
	onOpenWorkspace: (path: string) => void;
}

/**
 * The section the Kioku settings tab shows; one listed no more, such as Components once Developer tools is off, shows
 * General
 */
function useShownSection(place: WindowCx): TKiokuSettingsTab {
	const sections = useKiokuSections();
	const shown = useFeatureState(place.$settings) ?? DEFAULT_SECTION;
	return sections.some((s) => s.id === shown.section) ? shown : DEFAULT_SECTION;
}

const DEFAULT_SECTION: TKiokuSettingsTab = { section: 'general', part: null };

/**
 * How Kioku starts and behaves on this Mac, grouped as Notion's Preferences are, the most used first in each: what
 * opens on start, how pages behave, and the tools for people who build Kioku
 */
const GeneralSection: React.FC = () => {
	const codeWrap = useCodeWrap();
	const smartQuotes = useSmartQuotes();
	const weekStart = useWeekStart();
	const openOnStart = useOpenOnStart();
	const embedLoading = useEmbedLoading();
	const developerTools = useDeveloperTools();
	return (
		<>
			<SettingsGroup title="Start">
				<Setting id="open-on-start" label="Open on start">
					<Select<TOpenOnStart>
						variant="ghost"
						label="Open on start"
						value={openOnStart.value}
						onValueChange={openOnStart.set}
						options={OPEN_ON_START}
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
				<Setting id="wrap-code" label="Wrap code">
					<Switch
						aria-label="Wrap code"
						checked={codeWrap.isWrapped}
						onCheckedChange={() => codeWrap.toggle()}
					/>
				</Setting>
			</SettingsGroup>
			<SettingsGroup title="Developer">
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

/** How Kioku looks on this Mac: the theme and the two sizes */
const AppearanceSection: React.FC = () => {
	const { theme, setTheme } = useTheme();
	const interfaceSize = useInterfaceSize();
	const pageTextSize = usePageTextSize();
	return (
		<SettingsGroup>
			<Setting id="theme" label="Theme">
				<SegmentedControl<TTheme>
					variant="form"
					value={theme}
					onValueChange={setTheme}
					options={THEMES}
				/>
			</Setting>
			<Setting id="interface-size" label="Interface size">
				<SizeSlider label="Interface size" size={interfaceSize} />
			</Setting>
			<Setting id="page-text-size" label="Page text size">
				<SizeSlider label="Page text size" size={pageTextSize} />
			</Setting>
		</SettingsGroup>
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
						variant="default"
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
		<Button variant="default" onClick={() => openLink('url', url)}>
			{children}
		</Button>
	);
};
