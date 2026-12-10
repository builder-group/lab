import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	EmptyState,
	FileTextIcon,
	GitCompareArrowsIcon,
	HistoryIcon,
	Table2Icon,
	useTheme
} from '@/components';
import { commands as host, IMPORT_REPORT, type SearchHit, type Version } from '@/environment';
import { useNow } from '@/hooks';
import { relativeTime } from '@/lib';
import { PagePreviewPane } from '../../page';
import { useHistory, useReviewItems } from '../../source-control';
import {
	ownerPath,
	pageAncestors,
	rankPages,
	useIsReadOnly,
	useWorkspace,
	type WorkspaceCx
} from '../../workspace';
import { pageActions } from '../page-menu/page-actions';
import { useWorkspaceSettingValues } from '../settings/setting-values';
import { isKiokuSection, type TAnySection } from '../settings/settings-sections';
import type { ShellCx } from '../ShellCx';
import {
	menuShortcut,
	runAppCommand,
	WINDOW_COMMANDS,
	WORKSPACE_COMMANDS,
	type TAppCommand,
	type TCommandContext
} from './app-commands';
import {
	PaletteView,
	PREVIEW_PANE,
	usePaletteQuery,
	type TPaletteClose,
	type TRunHow
} from './CommandPalette';
import {
	LIST_LIMIT,
	rankNamed,
	shownGroups,
	toldApart,
	trailWithin,
	typedOrder,
	type TGroup,
	type TItem,
	type TPaletteScope
} from './palette-model';
import { palettePages } from './palette-pages';
import type { TPaletteScreen } from './palette-screen';
import { commonSettings, useSettingItems } from './palette-settings';

/**
 * ⌘K with a workspace open, on its pages, databases, Versions and either scope of settings: the workspace's pages,
 * its text, its actions and the window's, settings of both scopes, changes and versions. What it suggests before
 * typing follows the screen, and a chip keeps typed results to one kind, see `palette-screen.ts`.
 */
export const WorkspacePalette: React.FC<TWorkspacePaletteProps> = (props) => {
	const { shell, close } = props;
	const workspace = useWorkspace();
	// What shows as ⌘K opens, read once: the pane that had the keys, whose page its actions are for, before the field
	// takes them
	const [opening] = React.useState(() => openingOf(shell, workspace));
	const body = (versions: Version[] | null): React.ReactNode => (
		<WorkspacePaletteBody shell={shell} opening={opening} versions={versions} close={close} />
	);
	return opening.screen.kind === 'versions' ? <VersionsFeed>{body}</VersionsFeed> : body(null);
};

/** What shows as ⌘K opens: the screen, and the pane with the keys and what it shows */
function openingOf(cx: ShellCx, workspace: WorkspaceCx): TOpening {
	const pane = cx.panelPane();
	const tabPath = workspace.tabs.$path.get();
	const page =
		pane === 'peek'
			? (workspace.$peek.get()?.path ?? null)
			: workspace.tree.isPage(tabPath)
				? tabPath
				: null;
	const database =
		pane === 'tab' && tabPath != null && workspace.tree.entry(tabPath)?.kind === 'database'
			? tabPath
			: null;
	const mode = workspace.tabs.$mode.get();
	const screen: TPaletteScreen =
		cx.window.$place.get() === 'settings' || mode === 'settings'
			? { kind: 'settings' }
			: mode === 'versions' || workspace.tabs.$review.get() != null
				? { kind: 'versions' }
				: page != null
					? { kind: 'page', path: page }
					: database != null
						? { kind: 'database', path: database, name: workspace.tree.pageTitle(database) }
						: { kind: 'empty' };
	return { screen, pane, page, database };
}

interface TWorkspacePaletteProps {
	shell: ShellCx;
	close: TPaletteClose;
}

/** The workspace's newest versions, loaded only while ⌘K opens in Versions */
const VersionsFeed: React.FC<{ children: (versions: Version[]) => React.ReactNode }> = (props) => {
	const { children } = props;
	const { versions } = useHistory();
	return children(versions ?? []);
};

const WorkspacePaletteBody: React.FC<TBodyProps> = (props) => {
	const { shell, opening, versions, close } = props;
	const { screen, pane } = opening;
	const workspace = useWorkspace();
	const { setTheme } = useTheme();
	const now = useNow(60_000);
	const reviewItems = useReviewItems();
	const files = useFeatureState(workspace.tree.$files);
	const icons = useFeatureState(workspace.tree.$icons);
	// Rows name pages by the tree's titles, and are found by them
	const titles = useFeatureState(workspace.tree.$fileTitles);
	const recent = useFeatureState(workspace.$recent);
	const isPanelShown = useCompute(shell.$pagePanel, () => shell.showsPanel(pane), [pane]);
	const { query, setQuery, shownQuery, scope, removeScope } = usePaletteQuery(shell.window, screen);
	const { hits, isSearching } = useTextSearch(query);
	const edited = useEditOrder();
	const pages = React.useMemo(
		() => palettePages(files, workspace.tree),
		// eslint-disable-next-line react-hooks/exhaustive-deps -- the tree reads its titles as they are, so they say when
		[files, titles, workspace]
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
			kind: 'page',
			icon: (workspace.tree.entry(path)?.kind ?? 'page') === 'page' ? FileTextIcon : Table2Icon,
			path,
			pageIcon: icons[path],
			ancestors: pageAncestors(path, workspace.tree),
			label: workspace.tree.pageTitle(path),
			run: () => workspace.tabs.open(path)
		});
	}, [icons, workspace]);

	// MARK: - Actions

	const hasChanges = reviewItems.length > 0;
	const context = React.useMemo(
		(): TCommandContext => ({
			window: shell.window,
			shell,
			workspace,
			setTheme,
			openPage: pane === 'tab' ? opening.page : null,
			database: opening.database,
			hasChanges,
			pane,
			inFront: opening.page != null ? 'page' : opening.database != null ? 'database' : null,
			isPanelShown
		}),
		[shell, workspace, setTheme, opening, hasChanges, pane, isPanelShown]
	);
	const isReadOnly = useIsReadOnly();
	const actions = React.useMemo((): TAction[] => {
		const commands: TAppCommand<TCommandContext>[] = [...WINDOW_COMMANDS, ...WORKSPACE_COMMANDS];
		const fromCommands = commands
			.filter((command) => !(isReadOnly && command.isEdit === true))
			.filter((command) => command.isAvailable?.(context) ?? true)
			.map((command): TAction => ({
				screen: command.screen,
				item: {
					id: command.id,
					kind: 'action',
					icon: command.icon,
					label: command.label,
					hint: command.menu != null ? menuShortcut(command.menu) : undefined,
					keywords: command.keywords,
					isSearchOnly: command.isSearchOnly,
					description: command.description,
					run: () => runAppCommand(command, context)
				}
			}));
		// The page in front's own, the page menu's, so they read and run the same as there
		const page = opening.page;
		const onPage =
			page == null
				? []
				: pageActions({
						workspace,
						shell,
						path: page,
						place: pane === 'peek' ? 'peek' : 'page',
						kind: 'page',
						isFavorite: false,
						page: null,
						settings: null,
						isMarkdownMode: false
					})
						.flat()
						.filter((action) => action.id in PAGE_ACTIONS)
						.map((action): TAction => ({
							screen: 'page',
							item: {
								id: `page:${action.id}`,
								kind: 'action',
								icon: action.icon,
								label: action.label,
								hint: action.shortcut,
								description: PAGE_ACTIONS[action.id],
								run: action.run
							}
						}));
		return [...onPage, ...fromCommands];
	}, [context, isReadOnly, opening, workspace, shell, pane]);

	// MARK: - Settings, changes and versions

	const name = useFeatureState(workspace.tree.$name);
	const workspaceValues = useWorkspaceSettingValues(workspace);
	const onOpenSetting = React.useCallback((id: string) => shell.openSetting(id), [shell]);
	const onOpenSection = React.useCallback(
		(section: TAnySection) =>
			isKiokuSection(section) ? shell.window.openSettings(section) : shell.openSettings(section),
		[shell]
	);
	const onOpenComponents = React.useCallback(
		(part: string) => shell.window.openSettings('components', { part }),
		[shell]
	);
	const { sections, settings } = useSettingItems({
		workspace: React.useMemo(() => ({ name, values: workspaceValues }), [name, workspaceValues]),
		onOpenSetting,
		onOpenSection,
		onOpenComponents
	});
	const changes = React.useMemo(
		(): TItem[] =>
			reviewItems.map((item) => ({
				id: `change:${item.path}`,
				kind: 'change',
				icon: GitCompareArrowsIcon,
				label: workspace.tree.pageTitle(ownerPath(item.path)),
				// Where it is, as a page's row says it, so two changed pages of one title are told apart
				ancestors: pageAncestors(ownerPath(item.path), workspace.tree),
				trail: 'Changes',
				description: 'Changed since the last version, waiting to be saved; ↵ shows what changed',
				run: () => workspace.tabs.openReview(item.target)
			})),
		[reviewItems, workspace]
	);
	const versionItems = React.useMemo(
		(): TItem[] =>
			(versions ?? []).map((version) => ({
				id: `version:${version.id}`,
				kind: 'version',
				icon: HistoryIcon,
				label: version.message,
				trail: relativeTime(version.time * 1000, now),
				description: 'A version saved before; ↵ shows what it changed',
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

	// MARK: - Groups

	const groups = React.useMemo((): TGroup[] => {
		if (shownQuery.trim() === '') {
			const listed = new Set(pages.map((page) => page.path));
			const recentIn = (isIn: (path: string) => boolean): TItem[] =>
				recent
					.filter((path) => listed.has(path) && path !== opening.page && isIn(path))
					.slice(0, RECENT_PAGES)
					.map((path) => pageItem(path, `recent:${path}`));
			const suggested = (screenOf: TAction['screen']): TItem[] =>
				actions
					.filter((action) => action.screen === screenOf && action.item.isSearchOnly !== true)
					.map((action) => action.item);
			switch (screen.kind) {
				case 'settings':
					return shownGroups(
						[
							{ label: 'Sections', items: sections },
							{ label: 'Common settings', items: commonSettings(settings) }
						],
						''
					);
				case 'versions':
					return shownGroups(
						[
							{ label: 'Changes', items: suggested('versions') },
							{ label: 'Waiting', items: toldApart(changes.slice(0, WAITING_COUNT)) },
							{ label: 'Latest versions', items: versionItems.slice(0, VERSIONS_COUNT) }
						],
						''
					);
				case 'database':
					return shownGroups(
						[
							{ label: 'This database', items: suggested('database') },
							{
								label: 'Recent rows',
								items: toldApart(
									recentIn((path) => isRowOf(screen.path, path)).map((item) =>
										rowItem(item, screen.path)
									)
								)
							}
						],
						''
					);
				default: {
					// As Notion's: the pages opened last, without the one open; a workspace opened for the first time has
					// none yet, so its first pages show instead
					const recentItems = recentIn(() => true);
					const first =
						recentItems.length > 0
							? []
							: pages
									.filter((page) => page.path !== opening.page)
									.slice(0, RECENT_PAGES)
									.map((page) => pageItem(page.path));
					return shownGroups(
						[
							{ label: 'Recent', items: toldApart(recentItems) },
							{ label: 'Pages', items: first },
							{ label: 'This page', items: suggested('page') }
						],
						''
					);
				}
			}
		}
		const isIn = inScope(scope);
		const database = screen.kind === 'database' ? screen : null;
		const matching = (isListed: (path: string) => boolean): TItem[] =>
			rankPages(
				pages.filter((page) => isIn.pages && isListed(page.path)),
				shownQuery,
				LIST_LIMIT,
				{ recent, edited }
			).map(({ path, positions }): TItem => ({ ...pageItem(path), matches: positions }));
		const isOwnRow = (path: string): boolean => database != null && isRowOf(database.path, path);
		const rows = matching(isOwnRow);
		const matchingPages = matching((path) => !isOwnRow(path));
		const shown = new Set([...rows, ...matchingPages].map((item) => item.id));
		// Pages whose text matches come last, unless their name already matched, in Rust's order of relevance. When no
		// page has every word, Rust answers the pages with most of them instead, which show as partial matches.
		const textHits = hits
			.filter(
				(hit) =>
					!shown.has(hit.path) &&
					hit.path !== IMPORT_REPORT &&
					!templates.has(hit.path) &&
					isIn.pages
			)
			.map((hit): { isPartial: boolean; item: TItem } => ({
				isPartial: hit.partial,
				item: { ...pageItem(hit.path, `text:${hit.path}`), snippet: hit.snippet }
			}));
		const rankActions = (isListed: (action: TAction) => boolean): ReturnType<typeof rankNamed> =>
			rankNamed(
				actions
					.filter((action) => isIn.action(action.screen) && isListed(action))
					.map((action) => action.item),
				shownQuery
			);
		const matchingActions = rankActions((action) => action.screen !== 'database');
		return shownGroups(
			typedOrder({
				database:
					database != null
						? {
								name: database.name,
								rows: rows.map((item) => rowItem(item, database.path)),
								actions: rankActions((action) => action.screen === 'database').items
							}
						: undefined,
				pages: matchingPages,
				actions: matchingActions.items,
				isActionNamed: matchingActions.isNamed,
				settings: isIn.settings ? rankNamed([...sections, ...settings], shownQuery).items : [],
				changes: isIn.versions ? rankNamed(changes, shownQuery).items : [],
				versions: isIn.versions ? rankNamed(versionItems, shownQuery).items : [],
				byText: textHits.filter((hit) => !hit.isPartial).map((hit) => hit.item),
				partial: textHits.filter((hit) => hit.isPartial).map((hit) => hit.item)
			}),
			shownQuery
		);
	}, [
		shownQuery,
		scope,
		screen,
		opening,
		pages,
		templates,
		pageItem,
		actions,
		sections,
		settings,
		changes,
		versionItems,
		recent,
		edited,
		hits
	]);

	// ⌘ opens a page in a new tab and ⌥ in the side peek, as ⌘- and ⌥-click on a link do
	const run = (item: TItem, how: TRunHow): void => {
		if (item.path == null) {
			close(false, () => item.run());
		} else if (how === 'peek' && workspace.tree.isPage(item.path)) {
			close(true);
			workspace.peekPage(item.path);
		} else if (how === 'new-tab') {
			close(true);
			workspace.tabs.open(item.path, 'new-tab');
		} else {
			close(true);
			item.run();
		}
	};
	return (
		<PaletteView
			query={query}
			onQuery={setQuery}
			shownQuery={shownQuery}
			scope={scope}
			onRemoveScope={removeScope}
			groups={groups}
			isSearching={isSearching}
			onRun={run}
			renderPreview={(item, typed) =>
				item.path != null ? (
					<PagePreviewPane
						key={item.path}
						path={item.path}
						// A match in the text shows where it is in the page
						query={item.snippet != null ? typed : undefined}
						className={PREVIEW_PANE}
					/>
				) : null
			}
			noResults={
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
									close(true);
									shell.openTrash(shownQuery.trim());
								}}
							>
								Search deleted pages
							</Button>
						</>
					}
				/>
			}
		/>
	);
};

interface TBodyProps {
	shell: ShellCx;
	opening: TOpening;
	/** The newest versions in Versions, `null` on the other screens */
	versions: Version[] | null;
	close: TPaletteClose;
}

/** What showed as ⌘K opened */
interface TOpening {
	screen: TPaletteScreen;
	/** The pane that had the keys, whose page panel the panel's actions are for */
	pane: 'tab' | 'peek';
	/** The page in that pane, `null` for anything else */
	page: string | null;
	/** The database the tab shows, `null` for anything else */
	database: string | null;
}

/** An action with the screen it belongs to, where it is suggested and kept under the screen's chip */
interface TAction {
	screen?: 'page' | 'database' | 'versions';
	item: TItem;
}

/** Whether the page at `path` is in the database at `database`, one of its rows or a page inside one */
function isRowOf(database: string, path: string): boolean {
	return path.startsWith(`${database}/`);
}

/** A database's row under its database's name, see `trailWithin` */
function rowItem(item: TItem, database: string): TItem {
	return { ...item, ancestors: trailWithin(item.ancestors ?? [], database) };
}

/** What a scope keeps of the typed results: Versions' or the settings */
function inScope(scope: TPaletteScope | null): {
	pages: boolean;
	action: (screen: TAction['screen']) => boolean;
	settings: boolean;
	versions: boolean;
} {
	switch (scope) {
		case null:
			return { pages: true, action: () => true, settings: true, versions: true };
		case 'settings':
			return { pages: false, action: () => false, settings: true, versions: false };
		case 'versions':
			return {
				pages: false,
				action: (screen) => screen === 'versions',
				settings: false,
				versions: true
			};
	}
}

/** The page menu's actions ⌘K offers on a page, Notion's three, with what each does for the preview */
const PAGE_ACTIONS: Record<string, string> = {
	'copy-link': 'A link to this page, which opens it in Kioku',
	'move': 'This page and its subpages under another page, or to the top',
	'history': 'Every version of this page, in the page panel, to compare or restore'
};

// Recent pages and rows shown before typing, Notion's handful, changes waiting and the latest versions in Versions
const RECENT_PAGES = 6;
const WAITING_COUNT = 8;
const VERSIONS_COUNT = 5;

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
