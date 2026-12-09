import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	Dialog,
	DialogContent,
	EmptyState,
	FileTextIcon,
	GitCompareArrowsIcon,
	HistoryIcon,
	Kbd,
	ListRow,
	MenuShortcut,
	PopoverLabel,
	SearchIcon,
	Spinner,
	Table2Icon,
	useFocusReturn,
	useListNavigation,
	useTheme,
	type TIcon,
	type TListRowNavigation
} from '@/components';
import { commands as host, IMPORT_REPORT, type SearchHit, type Version } from '@/environment';
import { useNow } from '@/hooks';
import { cn, foldText, rankMatch, relativeTime } from '@/lib';
import { DESIGN_CATEGORIES } from '../../design';
import { PagePreviewPane } from '../../page';
import { useHistory, useReviewItems } from '../../source-control';
import {
	IconGlyph,
	isPeekClick,
	ownerPath,
	pageAncestors,
	useWorkspace,
	type TAncestor,
	type TPageIcon,
	type TSettingsSection,
	type TTabMode
} from '../../workspace';
import { useDeveloperTools } from '../settings/developer-tools';
import { SETTINGS_ENTRIES } from '../settings/settings-entries';
import {
	sectionInfo,
	useKiokuSections,
	WORKSPACE_SECTIONS,
	type TKiokuSection,
	type TSectionInfo
} from '../settings/settings-sections';
import { hasPagePanel, type ShellCx } from '../ShellCx';
import { APP_COMMANDS, menuShortcut, runAppCommand, type TCommandContext } from './app-commands';
import { palettePages, rankPages } from './palette-pages';

/** ⌘K: jump to any page, search page text or run a command by typing a few letters */
export const CommandPalette: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const isOpen = useFeatureState(shell.window.$isPaletteOpen);
	const workspace = useWorkspace();
	const tabMode = useFeatureState(workspace.tabs.$mode);
	// Kioku settings is the window's, and ⌘K there looks for settings first, as in the workspace's
	const mode = useFeatureState(shell.window.$place) === 'settings' ? 'settings' : tabMode;
	// ⌘K opens without a trigger, so what had focus is remembered as it opens: closing gives focus back with a ring
	// only when it had one, and opening a page leaves focus with nothing, never on an old sidebar row
	const focusReturn = useFocusReturn();
	React.useEffect(
		() =>
			shell.window.$isPaletteOpen.listen(({ value }) => {
				if (value) {
					focusReturn.remember();
				}
			}),
		[shell, focusReturn]
	);
	return (
		<Dialog open={isOpen} onOpenChange={(open) => shell.window.$isPaletteOpen.set(open)}>
			<DialogContent
				size="palette"
				aria-label="Search"
				finalFocus={focusReturn.finalFocus}
				className="@container max-w-(--w-palette)"
			>
				{/* Mounted while open, so every opening starts with an empty query */}
				{mode === 'versions' ? (
					<VersionsFeed>
						{(versions) => (
							<PaletteBody
								shell={shell}
								mode={mode}
								versions={versions}
								onOpenPage={focusReturn.forget}
							/>
						)}
					</VersionsFeed>
				) : (
					<PaletteBody shell={shell} mode={mode} versions={null} onOpenPage={focusReturn.forget} />
				)}
			</DialogContent>
		</Dialog>
	);
};

/** The workspace's newest versions, loaded only while ⌘K opens in Versions */
const VersionsFeed: React.FC<{ children: (versions: Version[]) => React.ReactNode }> = (props) => {
	const { children } = props;
	const { versions } = useHistory();
	return children(versions ?? []);
};

/**
 * One palette for every mode. Results are always the whole workspace's; the mode only changes what shows before
 * typing and which kind ranks first: pages in Pages, changed pages and versions in Versions, settings in Settings.
 */
const PaletteBody: React.FC<TPaletteBodyProps> = (props) => {
	const { shell, mode, versions, onOpenPage } = props;
	const reviewItems = useReviewItems();
	const now = useNow(60_000);
	const workspace = useWorkspace();
	const { setTheme } = useTheme();
	const files = useFeatureState(workspace.tree.$files);
	const icons = useFeatureState(workspace.tree.$icons);
	// Rows name pages by the tree's titles
	useFeatureState(workspace.tree.$tree);
	const recent = useFeatureState(workspace.$recent);
	const openPage = useCompute(workspace.tabs.$path, (path) =>
		workspace.tree.isPage(path) ? path : null
	);
	// The pane that had the keys as ⌘K opened, whose page panel its commands are for, read before the field takes them
	const [pane] = React.useState(() => shell.panelPane());
	const isPanelShown = useCompute(shell.$pagePanel, () => shell.showsPanel(pane), [pane]);
	const inFront =
		pane === 'peek' || openPage != null
			? 'page'
			: hasPagePanel(workspace, workspace.tabs.$path.get())
				? 'database'
				: null;
	// Keys typed between ⌘K and the field showing, which the shell held, start the query
	const [query, setQuery] = React.useState(() => shell.window.takePaletteKeys());
	// The field shows each key at once, and the results follow when React has time
	const shownQuery = React.useDeferredValue(query);
	const listRef = React.useRef<HTMLDivElement>(null);
	const { hits, isSearching } = useTextSearch(query);
	const pages = React.useMemo(
		() => palettePages(files, (path) => workspace.tree.pageTitle(path)),
		[files, workspace]
	);
	// Templates open from their database's New menu, so search leaves them out as Notion's does
	const templates = React.useMemo(
		() => new Set(files.filter((f) => f.templateOf != null).map((f) => f.path)),
		[files]
	);

	// Rows are made only for what shows, never for every page on a key
	const pageItem = React.useMemo(() => {
		return (path: string, id = path): TItem => ({
			id,
			icon: (workspace.tree.entry(path)?.kind ?? 'page') === 'page' ? FileTextIcon : Table2Icon,
			path,
			pageIcon: icons[path],
			ancestors: pageAncestors(path, workspace.tree),
			label: workspace.tree.pageTitle(path),
			run: () => workspace.tabs.open(path)
		});
	}, [icons, workspace]);

	// Pages put away as archived or deprecated, read once per opening, which rank after all others, and pages by
	// their last edit, which rank next after the ones opened lately
	const edited = useEditOrder();

	const context = React.useMemo(
		(): TCommandContext => ({
			shell,
			workspace,
			setTheme,
			openPage,
			pane,
			inFront,
			isPanelShown
		}),
		[shell, workspace, setTheme, openPage, pane, inFront, isPanelShown]
	);
	const commands = React.useMemo(
		(): TItem[] =>
			APP_COMMANDS.filter((command) => command.isAvailable?.(context) ?? true).map((command) => ({
				id: command.id,
				icon: command.icon,
				label: command.label,
				hint: command.menu != null ? menuShortcut(command.menu) : undefined,
				keywords: command.keywords,
				isSearchOnly: command.isSearchOnly,
				description: command.description,
				run: () => runAppCommand(command, context)
			})),
		[context]
	);

	const isDeveloper = useDeveloperTools().isOn;
	const kiokuSections = useKiokuSections();
	const sections = React.useMemo(
		(): TSectionInfo[] => [...kiokuSections, ...WORKSPACE_SECTIONS],
		[kiokuSections]
	);
	const settings = React.useMemo(
		(): TItem[] => [
			...SETTINGS_ENTRIES.map((entry) => {
				const section = sectionInfo(entry.section);
				return {
					id: `setting:${entry.id}`,
					icon: section.icon,
					label: entry.label,
					trail: `${entry.scope === 'kioku' ? 'Kioku settings' : 'Settings'} / ${section.label}`,
					description: entry.description,
					keywords: entry.keywords,
					isCommon: entry.isCommon,
					run: () => shell.openSetting(entry.id)
				};
			}),
			// Each category of Components, while Developer tools lists it
			...(isDeveloper
				? DESIGN_CATEGORIES.map((category) => ({
						id: `components:${category.id}`,
						icon: category.icon,
						label: `Components: ${category.label}`,
						trail: 'Kioku settings / Components',
						keywords: ['design system', 'components', 'library'],
						run: () => shell.window.openSettings('components', { part: category.id })
					}))
				: [])
		],
		[shell, isDeveloper]
	);
	const changes = React.useMemo(
		(): TItem[] =>
			reviewItems.map((item) => ({
				id: `change:${item.path}`,
				icon: GitCompareArrowsIcon,
				label: workspace.tree.pageTitle(ownerPath(item.path)),
				trail: 'Changes',
				run: () => workspace.tabs.openReview(item.target)
			})),
		[reviewItems, workspace]
	);
	const versionItems = React.useMemo(
		(): TItem[] =>
			(versions ?? []).map((version) => ({
				id: `version:${version.id}`,
				icon: HistoryIcon,
				label: version.message,
				trail: relativeTime(version.time * 1000, now),
				run: () =>
					workspace.tabs.openReview({
						kind: 'version',
						id: version.id,
						path: null,
						message: version.message
					})
			})),
		[versions, workspace, now]
	);

	const groups = React.useMemo((): TGroup[] => {
		if (shownQuery.trim() === '') {
			// The mode's own kind first: settings' sections and the ones changed most, or what waits and what was saved
			const own: TGroup[] =
				mode === 'settings'
					? [
							{
								label: 'Settings',
								items: sections.map((section): TItem => ({
									id: `section:${section.id}`,
									icon: section.icon,
									label: section.label,
									trail: 'Settings',
									run: () =>
										section.scope === 'kioku'
											? shell.window.openSettings(section.id as TKiokuSection)
											: shell.openSettings(section.id as TSettingsSection)
								}))
							},
							{ label: 'Common settings', items: settings.filter((item) => item.isCommon === true) }
						]
					: mode === 'versions'
						? [
								{ label: 'Changes', items: changes.slice(0, RECENT_COUNT) },
								{ label: 'Versions', items: versionItems.slice(0, RECENT_COUNT) }
							]
						: [];
			const listed = new Set(pages.map((page) => page.path));
			// As Notion's: the pages opened last, without the one open, and nothing else until typing
			const recentItems = recent
				.filter((path) => listed.has(path) && path !== openPage)
				.slice(0, RECENT_PAGES)
				.map((path) => pageItem(path, `recent:${path}`));
			// A workspace opened for the first time has none yet, so its first pages show instead
			const firstItems =
				recentItems.length > 0 || mode !== 'pages'
					? []
					: pages
							.filter((page) => page.path !== openPage)
							.slice(0, RECENT_PAGES)
							.map((page) => pageItem(page.path));
			const all: TGroup[] = [
				...own,
				{ label: 'Recent', items: toldApart(recentItems) },
				{ label: 'Pages', items: firstItems }
			];
			return all.filter((group) => group.items.length > 0);
		}
		const matchingPages = rankPages(pages, shownQuery, LIST_LIMIT, {
			recent,
			edited
		}).map(({ path, positions }): TItem => ({ ...pageItem(path), matches: positions }));
		const shown = new Set(matchingPages.map((item) => item.id));
		// Pages whose text matches come last, unless their name already matched, in Rust's order of relevance. When no
		// page has every word, Rust answers the pages with most of them instead, which show as partial matches.
		const textHits = hits
			.filter(
				(hit) => !shown.has(hit.path) && hit.path !== IMPORT_REPORT && !templates.has(hit.path)
			)
			.map((hit): { isPartial: boolean; item: TItem } => ({
				isPartial: hit.partial,
				item: { ...pageItem(hit.path, `text:${hit.path}`), snippet: hit.snippet }
			}));
		const byText = textHits.filter((hit) => !hit.isPartial).map((hit) => hit.item);
		const partial = textHits.filter((hit) => hit.isPartial).map((hit) => hit.item);
		const matchingCommands = rankCommands(commands, shownQuery);
		const commandGroup: TGroup = { label: 'Commands', items: matchingCommands.items };
		const settingsGroup: TGroup = {
			label: 'Settings',
			items: rankCommands(settings, shownQuery).items
		};
		const versionGroups: TGroup[] = [
			{ label: 'Changes', items: rankCommands(changes, shownQuery).items },
			{ label: 'Versions', items: rankCommands(versionItems, shownQuery).items }
		];
		const pageOrder: TGroup[] = [
			...(matchingCommands.isNamed ? [commandGroup] : []),
			{ label: 'Pages', items: toldApart(matchingPages) },
			...(matchingCommands.isNamed ? [] : [commandGroup]),
			...(mode === 'settings' ? [] : [settingsGroup]),
			...(mode === 'versions' ? [] : versionGroups),
			{ label: 'In page text', items: toldApart(byText) },
			{ label: 'Partial matches', items: toldApart(partial) }
		];
		// The current mode's kind ranks first, then everything else in Pages' order
		const all: TGroup[] =
			mode === 'settings'
				? [settingsGroup, ...pageOrder]
				: mode === 'versions'
					? [...versionGroups, ...pageOrder]
					: pageOrder;
		return exactFirst(
			all.filter((group) => group.items.length > 0),
			shownQuery
		);
	}, [
		pages,
		templates,
		pageItem,
		commands,
		settings,
		changes,
		versionItems,
		mode,
		sections,
		shell,
		recent,
		openPage,
		edited,
		shownQuery,
		hits
	]);

	const items = React.useMemo(() => groups.flatMap((group) => group.items), [groups]);
	// The first result is highlighted as the query changes, and the keys stop at the list's ends
	const navigation = useListNavigation({
		count: items.length,
		resetKey: query,
		isLooping: false,
		listRef
	});
	const index = navigation.active;
	const highlighted = items[index];

	// MARK: - Actions

	// ⌥ opens a page in the side peek, as ⌥-click on a link does
	const run = (item: TItem | undefined, isPeek = false): void => {
		if (item == null) {
			return;
		}
		if (item.path != null) {
			onOpenPage();
		}
		shell.window.$isPaletteOpen.set(false);
		if (isPeek && item.path != null && workspace.tree.isPage(item.path)) {
			workspace.peekPage(item.path);
		} else {
			item.run();
		}
	};

	// MARK: - UI

	const starts = groups.map((_group, i) =>
		groups.slice(0, i).reduce((sum, group) => sum + group.items.length, 0)
	);
	return (
		<>
			{/* As Spotlight's and Notion's, the query is set larger than the results, 15 beside an 18 icon */}
			<div className="border-separator flex h-(--field-h) shrink-0 items-center gap-2.5 border-b px-4">
				<SearchIcon aria-hidden className="text-faint size-(--icon-lg) shrink-0" />
				<input
					autoFocus
					value={query}
					onChange={(e) => setQuery(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
							e.preventDefault();
							navigation.move(e.key === 'ArrowDown' ? 1 : -1);
						}
						if (e.key === 'Enter') {
							e.preventDefault();
							run(items[index], e.altKey);
						}
					}}
					placeholder={PLACEHOLDERS[mode]}
					aria-label="Search pages or type a command"
					className="text-base-content placeholder:text-faint h-full w-full min-w-0 flex-1 bg-transparent text-base font-normal outline-none"
				/>
				{isSearching ? <Spinner /> : null}
			</div>
			<div
				// size: one height for the list and the preview, whatever they hold, so the palette never grows or
				// shrinks under the pointer as the highlighted row's preview changes
				className="flex h-[min(440px,60vh)] min-h-0 shrink-0"
			>
				<div
					ref={listRef}
					role="listbox"
					aria-label="Results"
					className="flex h-full min-w-0 flex-1 scroll-py-1.5 flex-col overflow-y-auto p-1.5"
				>
					{/* Nothing found sits in the middle of the palette's one height, as Spotlight's and Raycast's do, rather than
					    at its top over an empty block */}
					{!items.length ? (
						isSearching || shownQuery.trim() === '' ? (
							<EmptyState variant="pane" title={isSearching ? 'Searching…' : 'No results'} />
						) : (
							// As Notion's: a page that isn't found may be in Trash, which opens searching for the same words
							<EmptyState
								variant="pane"
								title={
									<>
										<span className="text-base-content block font-medium">No results</span>
										<span className="mt-0.5 block">Some results may be in your deleted pages.</span>
										<Button
											variant="link"
											size="auto"
											className="mt-1"
											onClick={() => {
												onOpenPage();
												shell.window.$isPaletteOpen.set(false);
												shell.openTrash(shownQuery.trim());
											}}
										>
											Search deleted pages
										</Button>
									</>
								}
							/>
						)
					) : null}
					{groups.map((group, g) => (
						<div key={group.label} role="group" aria-label={group.label} className="flex flex-col">
							<PopoverLabel render={<p />}>{group.label}</PopoverLabel>
							{group.items.map((item, i) => {
								const itemIndex = (starts[g] ?? 0) + i;
								return (
									<PaletteRow
										key={item.id}
										item={item}
										index={itemIndex}
										navigation={navigation.row(itemIndex)}
										onRun={run}
									/>
								);
							})}
						</div>
					))}
				</div>
				{/* Notion's preview of the highlighted page beside the list where the window has room, a pane of the palette
				apart by a line, as Spotlight's and Raycast's are, rather than a well of another color */}
				{items.length > 0 ? (
					<div className="border-separator hidden w-(--w-popover) shrink-0 border-l-[0.5px] @3xl:flex">
						{highlighted?.path != null ? (
							<PagePreviewPane
								key={highlighted.path}
								path={highlighted.path}
								// A match in the text shows where it is in the page
								query={highlighted.snippet != null ? shownQuery : undefined}
								className={PREVIEW_PANE}
							/>
						) : highlighted?.description != null ? (
							<SettingGlimpse item={highlighted} />
						) : null}
					</div>
				) : null}
			</div>
			<div
				// size: ⌘K's foot of key hints, Spotlight's band
				className="border-separator text-subtle flex h-10 shrink-0 items-center gap-4 border-t px-4 text-xs"
			>
				<span className="flex items-center gap-1">
					<Kbd>↑</Kbd>
					<Kbd>↓</Kbd>
					<span className="ml-0.5">Navigate</span>
				</span>
				<span className="flex items-center gap-1.5">
					<Kbd>↵</Kbd>
					Open
				</span>
				<span className="flex items-center gap-1.5">
					<Kbd>esc</Kbd>
					Close
				</span>
			</div>
		</>
	);
};

// The preview beside the list, on the palette's own surface
const PREVIEW_PANE = 'min-w-0 flex-1 px-6 pt-6';

/**
 * The preview of a highlighted setting or command, in a page's place: where a setting is in Settings, its name and
 * what it is, a setting's the line its row has under its label, so the right half says what Enter opens rather than
 * staying blank
 */
const SettingGlimpse: React.FC<{ item: TItem }> = (props) => {
	const { item } = props;
	const Icon = item.icon;
	return (
		<div aria-label={`About ${item.label}`} className={cn(PREVIEW_PANE, 'flex flex-col gap-1')}>
			<Icon aria-hidden className="text-faint mb-3 size-(--icon-xl) shrink-0" />
			{item.trail != null ? <p className="text-subtle text-xs">{item.trail}</p> : null}
			<p className="text-base-content text-base font-semibold">{item.label}</p>
			<p className="text-muted text-sm text-pretty">{item.description}</p>
		</div>
	);
};

/**
 * A result: the library's row of a list whose focus stays in its search, at the palette's row, the sidebar's 32, as
 * the same pages show there, whatever matched: its title and where it is as quiet text after it. A match in a page's
 * text shows in the preview beside, which marks it in the page, so every row keeps one height and the list one rhythm.
 * Its highlight is a menu row's, concentric in the list's 6px inset inside the dialog's 12.
 */
const PaletteRow: React.FC<TPaletteRowProps> = (props) => {
	const { item, index, navigation, onRun } = props;
	const Icon = item.icon;
	return (
		<ListRow
			data-index={index}
			aria-selected={navigation['data-highlighted'] != null}
			{...navigation}
			onClick={(e) => onRun(item, isPeekClick(e))}
		>
			{item.pageIcon != null && item.path != null ? (
				<IconGlyph icon={item.pageIcon} owner={item.path} />
			) : (
				<Icon className="text-faint size-(--icon-row) shrink-0" />
			)}
			<span className="flex min-w-0 flex-1 flex-col">
				<span className="flex min-w-0 items-center gap-2">
					<Highlighted
						text={item.label}
						positions={item.matches}
						// A title keeps its width and the trail fades out after it, and a title too long for the row ends
						// in an ellipsis, as in the sidebar. A title shown twice gives way to the trail that tells the two
						// apart.
						className={cn(
							'text-base-content truncate text-sm',
							item.trailDepth != null ? 'min-w-8' : 'max-w-full shrink-0'
						)}
					/>
					{item.ancestors != null && item.ancestors.length > 0 ? (
						<PathTrail ancestors={item.ancestors} depth={item.trailDepth} />
					) : item.trail != null ? (
						<span className="text-subtle label-fade text-xs">{item.trail}</span>
					) : null}
				</span>
			</span>
			{item.hint != null ? <MenuShortcut>{item.hint}</MenuShortcut> : null}
		</ListRow>
	);
};

/**
 * A page's last ancestors, two unless more tell a title shown twice apart, muted, such as "… / Plans & Reviews /
 * Daily", fading out at the end when even those don't fit, so a deep page reads by where it is rather than as a row
 * of cut-off names
 */
const PathTrail: React.FC<{ ancestors: TAncestor[]; depth?: number }> = (props) => {
	const { ancestors, depth = 2 } = props;
	const shown = ancestors.slice(-depth).map((ancestor) => ancestor.title);
	const trail = [...(ancestors.length > depth ? ['…'] : []), ...shown].join(' / ');
	return (
		<span
			title={ancestors.map((ancestor) => ancestor.title).join(' / ')}
			className="text-subtle label-fade text-xs"
		>
			{trail}
		</span>
	);
};

/**
 * Text with the characters at `positions` in bold, as the query matched them, but only runs that start a word, as
 * Spotlight marks a match: letters found inside a word, such as "re" in "software", stay plain rather than bold
 * where they happen to fall
 */
const Highlighted: React.FC<{ text: string; positions?: number[]; className?: string }> = (
	props
) => {
	const { text, positions, className } = props;
	const marked = new Set(wordStartRuns(text, positions ?? []));
	if (!marked.size) {
		return <span className={className}>{text}</span>;
	}
	const runs: { text: string; isMatch: boolean }[] = [];
	for (const [i, char] of text.split('').entries()) {
		const isMatch = marked.has(i);
		const last = runs.at(-1);
		if (last?.isMatch === isMatch) {
			last.text += char;
		} else {
			runs.push({ text: char, isMatch });
		}
	}
	return (
		<span className={className}>
			{runs.map((run, i) =>
				run.isMatch ? (
					// Runs have no identity beyond their order
					// eslint-disable-next-line @eslint-react/no-array-index-key
					<mark key={i} className="text-base-content bg-transparent font-bold">
						{run.text}
					</mark>
				) : (
					run.text
				)
			)}
		</span>
	);
};

interface TPaletteRowProps {
	item: TItem;
	index: number;
	/** Its highlight by the keys and the pointer, the list's one model */
	navigation: TListRowNavigation;
	onRun: (item: TItem, isPeek: boolean) => void;
}

interface TGroup {
	label: string;
	items: TItem[];
}

interface TItem {
	id: string;
	icon: TIcon;
	/** The page or database it opens */
	path?: string;
	/** The page's `icon:`, shown instead of `icon` */
	pageIcon?: TPageIcon;
	/** The folders above the page, shown muted after its title */
	ancestors?: TAncestor[];
	/** How many ancestors tell this page apart from another of its title in the list, see `toldApart` */
	trailDepth?: number;
	label: string;
	/** Characters of the label the query matched */
	matches?: number[];
	/** Text around a match inside the page */
	snippet?: string;
	hint?: string;
	/** Other words a command is found by, such as "changes" for Source control */
	keywords?: string[];
	/** Shown only for a matching query, not in the full list */
	isSearchOnly?: boolean;
	/** Where it is, muted after the label, for what isn't a page, such as "Settings / Preferences" */
	trail?: string;
	/** What it is, for a setting or a command that says, which the preview shows in a page's place */
	description?: string;
	/** A setting listed before typing while Settings shows */
	isCommon?: boolean;
	run: () => void;
}

interface TPaletteBodyProps {
	shell: ShellCx;
	mode: TTabMode;
	/** The newest versions in Versions, `null` in the other modes */
	versions: Version[] | null;
	onOpenPage: () => void;
}

/** The field's words in each mode, naming the mode's own kind first */
const PLACEHOLDERS: Record<TTabMode, string> = {
	pages: 'Search pages or type a command',
	versions: 'Search versions, pages or commands',
	settings: 'Search settings, pages or commands'
};

// Changes and versions shown before typing in Versions, pages listed at most, so a big workspace still opens the
// palette at once, and recent pages shown before typing, Notion's handful
const RECENT_COUNT = 5;
const LIST_LIMIT = 60;
const RECENT_PAGES = 8;

/**
 * Commands whose name matches, best first, then those found by one of their other words, so "chang" finds Versions.
 * `isNamed` when a query of three letters or more starts the name, one of its other words or a word of either, as
 * "dark" does Dark appearance and "chang" Versions by "changes": the person asked for the command, so the commands
 * list above the pages, as a group of actions.
 */
function rankCommands(commands: TItem[], query: string): { items: TItem[]; isNamed: boolean } {
	const isLongEnough = foldText(query.trim()).length >= 3;
	const isStart = (found: ReturnType<typeof rankMatch>): boolean =>
		isLongEnough && (found?.kind === 'prefix' || found?.kind === 'word');
	let isNamed = false;
	const items = commands
		.flatMap((item) => {
			const found = rankMatch(item.label, query, { wordStarts: true });
			if (found != null) {
				isNamed = isNamed || isStart(found);
				return [{ item: { ...item, matches: found.positions }, score: found.score }];
			}
			const byKeyword = (item.keywords ?? []).map((word) => rankMatch(word, query));
			isNamed = isNamed || byKeyword.some(isStart);
			// Below every match by name
			return byKeyword.some((f) => f != null) ? [{ item, score: -1 }] : [];
		})
		.sort((a, b) => b.score - a.score)
		.map((s) => s.item);
	return { items, isNamed };
}

/**
 * The groups with the first one holding a name that is the query, a page's, a command's or a setting's, moved to the
 * top, as Spotlight's top hit and Notion's search put an exact title first, so typing a whole name and ↵ runs it
 * whatever the mode ranks first. Each group already ranks an exact name first among its own.
 */
function exactFirst(groups: TGroup[], query: string): TGroup[] {
	const folded = foldText(query.trim());
	if (folded === '') {
		return groups;
	}
	const at = groups.findIndex((group) =>
		group.items.some((item) => foldText(item.label) === folded)
	);
	if (at <= 0) {
		return groups;
	}
	return [groups[at] as TGroup, ...groups.filter((_group, i) => i !== at)];
}

/**
 * Pages of the same title shown in one list, each with as many of its ancestors as tell it apart from the others,
 * at least the two every row shows: "Projects / Notes" and "Archive / Notes" rather than "Notes" twice
 */
function toldApart(items: TItem[]): TItem[] {
	const byTitle = new Map<string, TItem[]>();
	for (const item of items) {
		if (item.ancestors != null) {
			byTitle.set(item.label, [...(byTitle.get(item.label) ?? []), item]);
		}
	}
	return items.map((item) => {
		const same = byTitle.get(item.label) ?? [];
		if (same.length < 2 || item.ancestors == null) {
			return item;
		}
		const trail = (other: TItem, depth: number): string =>
			(other.ancestors ?? [])
				.slice(-depth)
				.map((ancestor) => ancestor.title)
				.join('/');
		let depth = 1;
		while (
			depth < item.ancestors.length &&
			same.some((other) => other !== item && trail(other, depth) === trail(item, depth))
		) {
			depth++;
		}
		return { ...item, trailDepth: Math.max(2, depth) };
	});
}

/** Each page's and database's place by its last edit, the latest 0, read when the palette opens */
function useEditOrder(): ReadonlyMap<string, number> {
	const workspace = useWorkspace();
	const [edited, setEdited] = React.useState<ReadonlyMap<string, number>>(() => new Map());
	React.useEffect(() => {
		let isCurrent = true;
		host
			.pagesByEdit(workspace.root)
			.then((paths) => {
				if (isCurrent) {
					setEdited(new Map(paths.map((path, i) => [path, i])));
				}
			})
			.catch((error: unknown) => console.error(error));
		return () => {
			isCurrent = false;
		};
	}, [workspace]);
	return edited;
}

// Short enough to feel instant, long enough not to query on every key while typing fast
const SEARCH_DELAY_MS = 80;

/** Pages whose text, title or properties contain the words, from the index */
function useTextSearch(query: string): { hits: SearchHit[]; isSearching: boolean } {
	const workspace = useWorkspace();
	const [result, setResult] = React.useState<{ query: string; hits: SearchHit[] }>({
		query: '',
		hits: []
	});
	const text = query.trim();

	React.useEffect(() => {
		if (text.length < 2) {
			return;
		}
		let isCurrent = true;
		const timer = window.setTimeout(() => {
			host
				.search(workspace.root, text, 20)
				.catch((error: unknown) => {
					console.error(error);
					return [];
				})
				.then((hits) => {
					if (isCurrent) {
						setResult({ query: text, hits });
					}
				});
		}, SEARCH_DELAY_MS);
		return () => {
			isCurrent = false;
			window.clearTimeout(timer);
		};
	}, [workspace, text]);

	if (text.length < 2) {
		return { hits: [], isSearching: false };
	}
	// Only hits for exactly this text show, so Enter never opens a result of an earlier query
	const isSearching = result.query !== text;
	return { hits: isSearching ? [] : result.hits, isSearching };
}

/**
 * The positions of `positions` in runs that start a word of `text`, its first letter or one after a space, dash,
 * slash or other break: a run inside a word is left out
 */
function wordStartRuns(text: string, positions: readonly number[]): number[] {
	const sorted = [...positions].sort((a, b) => a - b);
	const kept: number[] = [];
	let run: number[] = [];
	const flush = (): void => {
		const first = run[0];
		if (first != null && (first === 0 || /[\s\-_/([.]/.test(text[first - 1] ?? ''))) {
			kept.push(...run);
		}
		run = [];
	};
	for (const at of sorted) {
		if (run.length && at !== (run.at(-1) ?? 0) + 1) {
			flush();
		}
		run.push(at);
	}
	flush();
	return kept;
}
