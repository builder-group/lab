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
import { IMPORT_REPORT, type Version } from '@/environment';
import { useNow } from '@/hooks';
import { relativeTime } from '@/lib';
import { readPathAhead } from '../../database';
import { PagePreviewPane } from '../../page';
import { useHistory, useReviewItems } from '../../source-control';
import {
	ownerPath,
	pageAncestors,
	useIsReadOnly,
	useWorkspace,
	type WorkspaceCx
} from '../../workspace';
import { pageActions } from '../page-menu/page-actions';
import { useWorkspaceSettingValues } from '../settings/setting-values';
import { isKiokuSection, type TAnySection } from '../settings/settings-sections';
import type { ShellCx } from '../ShellCx';
import type { TPanelPane } from '../side-placement';
import {
	commandItem,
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
import { suggestedGroups, typedGroups, type TAction, type TPaletteRows } from './palette-groups';
import type { TGroup, TItem } from './palette-model';
import { palettePages } from './palette-pages';
import type { TPaletteScreen } from './palette-screen';
import { useEditOrder, useTextSearch } from './palette-search';
import { useSettingItems } from './palette-settings';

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
	const pane = cx.pagePanel.frontPane();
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
	const isPanelShown = useCompute(shell.pagePanel.$state, () => shell.pagePanel.isShown(pane), [
		pane
	]);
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
				item: commandItem(command, context)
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
						isTextMode: false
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
		const rows: TPaletteRows = {
			pages,
			pageItem,
			openPage: opening.page,
			recent,
			edited,
			hits: hits.filter((hit) => hit.path !== IMPORT_REPORT && !templates.has(hit.path)),
			actions,
			sections,
			settings,
			changes,
			versions: versionItems
		};
		return shownQuery.trim() === ''
			? suggestedGroups(screen, rows)
			: typedGroups(shownQuery, { screen, scope }, rows);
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

	// ⌘Enter opens a page in a new tab in front, ⌘-click in one behind and ⌥ in the side peek, as clicks on a link do
	const run = (item: TItem, how: TRunHow): void => {
		if (item.path == null) {
			close(false, () => item.run());
		} else if (how === 'peek' && workspace.tree.isPage(item.path)) {
			close(true);
			workspace.peekPage(item.path);
		} else if (how === 'new-tab' || how === 'background-tab') {
			close(true);
			workspace.tabs.open(item.path, how);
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
			// The highlighted page or database is read ahead, so ↵ opens it at once
			onHighlight={(item) => item.path != null && readPathAhead(workspace, item.path)}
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
	pane: TPanelPane;
	/** The page in that pane, `null` for anything else */
	page: string | null;
	/** The database the tab shows, `null` for anything else */
	database: string | null;
}

/** The page menu's actions ⌘K offers on a page, Notion's three, with what each does for the preview */
const PAGE_ACTIONS: Record<string, string> = {
	'copy-link': 'A link to this page, which opens it in Kioku',
	'move': 'This page and its subpages under another page, or to the top',
	'history': 'Every version of this page, in the page panel, to compare or restore'
};
