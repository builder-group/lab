import {
	CopyIcon,
	CornerUpRightIcon,
	FileCodeIcon,
	FileTextIcon,
	FolderOpenIcon,
	HistoryIcon,
	LinkIcon,
	LockIcon,
	MoveHorizontalIcon,
	PanelTopOpenIcon,
	PencilIcon,
	PlusIcon,
	SearchIcon,
	StarIcon,
	StarOffIcon,
	Table2Icon,
	Trash2Icon,
	tryOrTell,
	type TAction
} from '@/components';
import { commands, isNative } from '@/environment';
import { PLACE_ICONS } from '@/ui';
import {
	moveToTrash,
	nodeOf,
	type PageCx,
	type TPageSettings,
	type WorkspaceCx
} from '../../workspace';
import type { ShellCx } from '../ShellCx';
import { PAGE_KEYS } from './page-keys';

/**
 * The actions on a page or database, one list for every page menu, so the same page offers the same things from
 * wherever its menu opens, as Notion's do: the sidebar row's ⋯ and right-click, the open page's ⋯ and the peek's.
 * Each place adds only what belongs there: the sidebar its Open in side peek, New page inside and Rename, a page and
 * a peek their settings, Version history and Find in page, and the open page Edit as Markdown, or a database Edit as YAML. A database gets every
 * action that applies to it, Duplicate and Open in new tab among them, from this same list. A row's shortcut shows
 * where its key works.
 */
export function pageActions(input: TPageActionInput): TPageAction[][] {
	const { workspace, shell, path, place, kind, isFavorite, page, settings, isTextMode } = input;
	const isPage = kind === 'page';
	const isDatabase = kind === 'database';
	const isFolder = kind === 'folder';
	const isSidebar = place === 'sidebar';
	const isLocked = settings?.isLocked ?? false;
	const sidebar = input.sidebar ?? {};

	const open: TPageAction[] = [
		...(isSidebar && isPage
			? [
					{
						id: 'peek',
						label: 'Open in side peek',
						icon: PLACE_ICONS.side_peek,
						shortcut: '⌥-click',
						run: () => workspace.peekPage(path)
					}
				]
			: []),
		// Every menu, the open page's too, so a page and a database offer the same list wherever it opens
		{
			id: 'new-tab',
			label: 'Open in new tab',
			icon: PanelTopOpenIcon,
			shortcut: '⇧⌘-click',
			run: () => workspace.tabs.open(path, 'new-tab')
		},
		...(sidebar.newPageInside != null
			? [{ id: 'new-page', label: 'New page inside', icon: PlusIcon, run: sidebar.newPageInside }]
			: []),
		...(sidebar.newDatabaseInside != null
			? [
					{
						id: 'new-database',
						label: 'New database inside',
						icon: Table2Icon,
						run: sidebar.newDatabaseInside
					}
				]
			: [])
	];

	const common: TPageAction[] = [
		// The page's top bar has the star, so only the sidebar needs it here
		...(isSidebar && !isFolder
			? [
					{
						id: 'favorite',
						label: isFavorite ? 'Remove from Favorites' : 'Add to Favorites',
						icon: isFavorite ? StarOffIcon : StarIcon,
						run: () =>
							void tryOrTell("Couldn't change Favorites", () =>
								workspace.settings.setFavorite(path, !isFavorite)
							)
					}
				]
			: []),
		...(!isFolder
			? [
					{
						id: 'copy-link',
						label: 'Copy link',
						icon: LinkIcon,
						run: () => workspace.copyLink(path)
					}
				]
			: []),
		...(isPage || isDatabase
			? [
					{
						id: 'duplicate',
						label: 'Duplicate',
						icon: CopyIcon,
						run: () =>
							void tryOrTell(`Couldn't duplicate the ${kind}`, () =>
								workspace.pages.duplicate(path)
							)
					}
				]
			: []),
		...(sidebar.rename != null
			? [
					{
						id: 'rename',
						label: 'Rename',
						icon: PencilIcon,
						shortcut: PAGE_KEYS.rename.label,
						run: sidebar.rename
					}
				]
			: []),
		{
			id: 'move',
			label: 'Move to…',
			icon: CornerUpRightIcon,
			shortcut: PAGE_KEYS.moveTo.label,
			run: () => workspace.$movingPath.set(path)
		},
		...(!isSidebar
			? [
					{
						id: 'history',
						label: 'Version history',
						icon: HistoryIcon,
						run: () => shell.pagePanel.showHistory(path)
					}
				]
			: []),
		// The open page's and database's are in their panel's Info
		...(isNative && isSidebar
			? [
					{
						id: 'reveal',
						label: 'Reveal in Finder',
						icon: FolderOpenIcon,
						run: () => void commands.revealInFinder(workspace.root, path)
					}
				]
			: [])
	];

	const look: TPageAction[] =
		page != null && settings != null && !isSidebar
			? [
					{
						id: 'full-width',
						label: 'Full width',
						icon: MoveHorizontalIcon,
						checked: settings.isFullWidth,
						isDisabled: isLocked,
						run: () => page.setFullWidth(!settings.isFullWidth)
					},
					{
						id: 'lock',
						label: 'Lock page',
						icon: LockIcon,
						checked: isLocked,
						run: () => page.setLocked(!isLocked)
					}
				]
			: [];

	const tools: TPageAction[] =
		(isPage || isDatabase) && !isSidebar
			? [
					...(page != null && !isTextMode
						? [
								{
									id: 'find',
									label: 'Find in page',
									icon: SearchIcon,
									shortcut: '⌘F',
									run: () => page.openFind()
								}
							]
						: []),
					// Text mode is the tab's; the peek's page always shows as a page
					...(place === 'page'
						? [
								{
									id: 'text-mode',
									label: isTextMode
										? 'Edit as page'
										: isDatabase
											? 'Edit as YAML'
											: 'Edit as Markdown',
									icon: isTextMode ? FileTextIcon : FileCodeIcon,
									shortcut: '⇧⌘\\',
									run: () => input.toggleTextMode?.()
								}
							]
						: [])
				]
			: [];

	const trash: TPageAction = {
		id: 'trash',
		label: 'Move to Trash',
		icon: Trash2Icon,
		isDanger: true,
		isDisabled: isLocked,
		run: () => void moveToTrash(workspace, nodeOf(workspace, path))
	};

	const isReadOnly = workspace.tree.$isReadOnly.get();
	return [common, look, tools, open, [trash]]
		.map((group) => (isReadOnly ? group.filter((action) => READS.has(action.id)) : group))
		.filter((group) => group.length > 0);
}

// What is left while nothing in the workspace can change, see `useIsReadOnly`
const READS = new Set(['peek', 'new-tab', 'copy-link', 'history', 'reveal', 'find']);

export interface TPageActionInput {
	workspace: WorkspaceCx;
	shell: ShellCx;
	path: string;
	place: TPageMenuPlace;
	kind: 'page' | 'database' | 'folder';
	isFavorite: boolean;
	/** The open page, for its settings and Find; absent for a database and in the sidebar */
	page: PageCx | null;
	settings: TPageSettings | null;
	isTextMode: boolean;
	toggleTextMode?: () => void;
	/** The sidebar row's own actions */
	sidebar?: {
		rename?: () => void;
		newPageInside?: () => void;
		newDatabaseInside?: () => void;
	};
}

/** Where a page's menu opens: its sidebar row, the open page's top bar, or the peek's */
export type TPageMenuPlace = 'sidebar' | 'page' | 'peek';

/** A page's action, an `ActionMenu`'s */
export type TPageAction = TAction;
