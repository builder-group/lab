import {
	BotIcon,
	copyText,
	FileCodeIcon,
	FileInputIcon,
	FilePlusIcon,
	FileTextIcon,
	FolderClosedIcon,
	FolderOpenIcon,
	HistoryIcon,
	KeyboardIcon,
	LayoutGridIcon,
	Link2Icon,
	ListFilterIcon,
	MonitorIcon,
	MoonIcon,
	PanelLeftIcon,
	PlusIcon,
	SaveIcon,
	SettingsIcon,
	SquarePlusIcon,
	SunMediumIcon,
	Table2Icon,
	Trash2Icon,
	tryOrTell,
	Undo2Icon,
	type TIcon,
	type TTheme
} from '@/components';
import { commands as host, isNative, MENU_SHORTCUTS, type AppMenu } from '@/environment';
import { keysLabel, modKeys } from '@/lib';
import { PLACE_ICONS } from '@/ui';
import { askToolbar, LAYOUTS, newRowInTab } from '../../database';
import type { WorkspaceCx } from '../../workspace';
import type { ShellCx } from '../ShellCx';
import type { TPanelPane } from '../side-placement';
import type { WindowCx } from '../window/WindowCx';
import type { TItem } from './palette-model';

/*
 * The actions ⌘K runs, in two lists like Notion's and VS Code's one: the window's, which run with a workspace or
 * without, on Home and in Kioku settings too, and the open workspace's. One that is also an app menu item runs through
 * `WindowCx.run`, as its shortcut does, and shows the shortcut the menu gives it, so the two never drift apart. Each
 * reads verb first and says in its description what it does, which ⌘K's preview shows.
 */

// What finds a database's commands too, as a person looking for a board would type
const LAYOUT_TYPES = LAYOUTS.map((layout) => layout.type);

/** The window's actions, which need no workspace */
export const WINDOW_COMMANDS: TAppCommand<TWindowContext>[] = [
	{
		id: 'settings',
		icon: SettingsIcon,
		label: 'Open Kioku settings',
		menu: 'open_settings',
		keywords: ['settings', 'preferences', 'general', 'appearance', 'theme', 'about', 'version'],
		description:
			"Kioku's own settings, the same in every workspace on this Mac: General, Appearance such as the theme, the keyboard shortcuts and About"
	},
	{
		id: 'shortcuts',
		icon: KeyboardIcon,
		label: 'Show keyboard shortcuts',
		menu: 'show_shortcuts',
		keywords: ['keys', 'hotkeys', 'shortcuts'],
		isSearchOnly: true,
		description: 'Every shortcut of the window and the editor, in Kioku settings'
	},
	{
		id: 'reveal-logs',
		icon: FileTextIcon,
		label: 'Reveal logs',
		keywords: ['log', 'debug', 'report', 'problem', 'bug', 'help'],
		isSearchOnly: true,
		description:
			'Kioku’s log in Finder, as Help › Reveal Logs shows it, to attach to a report of a problem',
		run: () => void tryOrTell("Couldn't reveal the logs", () => host.revealLogs())
	},
	...(
		[
			{ theme: 'light', label: 'Use light appearance', icon: SunMediumIcon },
			{ theme: 'dark', label: 'Use dark appearance', icon: MoonIcon },
			{ theme: 'system', label: 'Use system appearance', icon: MonitorIcon }
		] as const
	).map(({ theme, label, icon }): TAppCommand<TWindowContext> => ({
		id: `theme-${theme}`,
		icon,
		label,
		keywords: ['theme', 'dark mode', 'light mode', 'appearance'],
		isSearchOnly: true,
		description:
			theme === 'system'
				? 'Kioku follows macOS between light and dark, as Kioku settings › Theme does'
				: `Kioku stays ${theme} whatever macOS is set to, as Kioku settings › Theme does`,
		run: ({ setTheme }) => setTheme(theme)
	}))
];

/** The open workspace's actions */
export const WORKSPACE_COMMANDS: TAppCommand<TCommandContext>[] = [
	{
		id: 'new',
		isEdit: true,
		icon: FilePlusIcon,
		label: 'New page',
		menu: 'new_page',
		description: 'An untitled page at the top of the sidebar, opened in this tab'
	},
	{
		id: 'new-database',
		isEdit: true,
		icon: Table2Icon,
		label: 'New database',
		keywords: LAYOUT_TYPES,
		description: 'An untitled database with a table view, its rows pages in its folder',
		run: ({ workspace }) =>
			void tryOrTell("Couldn't make the database", () => workspace.maker.createDatabase(''))
	},
	{
		id: 'new-tab',
		icon: SquarePlusIcon,
		label: 'New tab',
		menu: 'new_tab',
		isSearchOnly: true,
		description: 'An empty tab after this one'
	},

	// The database shown's own
	{
		id: 'new-row',
		isEdit: true,
		icon: PlusIcon,
		label: 'New row',
		screen: 'database',
		keywords: ['add', 'page', 'entry'],
		description:
			'A page in this database, with the shown view’s filters as its values, opened as it is made',
		isAvailable: ({ database }) => database != null,
		run: ({ workspace, database }) =>
			void tryOrTell("Couldn't add the page", () => newRowInTab(workspace, database ?? ''))
	},
	{
		id: 'filter',
		isEdit: true,
		icon: ListFilterIcon,
		label: 'Filter…',
		screen: 'database',
		keywords: ['where', 'only'],
		description: 'Shows only the rows that match, in the shown view, from its toolbar’s Filter',
		isAvailable: ({ database }) => database != null,
		run: ({ database }) => askToolbar(database ?? '', 'filter')
	},
	{
		id: 'add-view',
		isEdit: true,
		icon: LayoutGridIcon,
		label: 'Add view…',
		screen: 'database',
		keywords: ['layout', ...LAYOUT_TYPES],
		description: 'Another way to see this database’s rows, a table, board, list or gallery',
		isAvailable: ({ database }) => database != null,
		run: ({ database }) => askToolbar(database ?? '', 'add-view')
	},

	// Versions'
	{
		id: 'save',
		isEdit: true,
		icon: SaveIcon,
		label: 'Save version',
		menu: 'save_version',
		screen: 'versions',
		keywords: ['commit'],
		description:
			'Saves every change waiting as one version, which History lists and you can go back to',
		isAvailable: ({ hasChanges }) => hasChanges
	},
	{
		id: 'discard',
		isEdit: true,
		icon: Undo2Icon,
		label: 'Discard all changes…',
		screen: 'versions',
		keywords: ['revert', 'undo', 'reset'],
		// Never suggested: it throws work away, so it is only there for someone who types it
		isSearchOnly: true,
		description:
			'Puts every page back as the last version has it, after a confirm that names the new pages it deletes',
		isAvailable: ({ hasChanges }) => hasChanges,
		run: ({ shell }) => shell.$isDiscardOpen.set(true)
	},
	{
		id: 'versions',
		icon: HistoryIcon,
		label: 'Show versions',
		menu: 'show_changes',
		keywords: ['source control', 'changes', 'history', 'review'],
		description: 'The changes waiting to be saved and the versions saved before, in the sidebar',
		// Versions opens with Changes expanded from ⌘K too, as ⇧⌘G does
		run: ({ shell }) => shell.showChanges()
	},

	{
		id: 'sidebar',
		icon: PanelLeftIcon,
		label: 'Toggle sidebar',
		menu: 'toggle_sidebar',
		description: 'Shows or hides the sidebar, leaving the page the whole window'
	},
	{
		id: 'page-info',
		icon: PLACE_ICONS.page_panel,
		label: 'Show page info',
		menu: 'toggle_page_panel',
		keywords: ['page panel', 'properties', 'backlinks', 'linked from', 'history', 'words'],
		isSearchOnly: true,
		description: 'The page panel’s Info: properties, the pages linking here, history and counts',
		isAvailable: ({ inFront }) => inFront != null,
		run: ({ shell, pane }) => shell.pagePanel.show('info', pane)
	},
	{
		id: 'page-contents',
		icon: PLACE_ICONS.page_panel,
		label: 'Show contents',
		keywords: ['page panel', 'outline', 'headings', 'table of contents'],
		isSearchOnly: true,
		description: 'The page panel’s Contents: the page’s headings, to jump between them',
		isAvailable: ({ inFront }) => inFront === 'page',
		run: ({ shell, pane }) => shell.pagePanel.show('contents', pane)
	},
	{
		id: 'page-panel-hide',
		icon: PLACE_ICONS.page_panel,
		label: 'Hide page panel',
		menu: 'toggle_page_panel',
		isSearchOnly: true,
		description: 'Closes the panel beside the page',
		isAvailable: ({ inFront, isPanelShown }) => inFront != null && isPanelShown,
		run: ({ shell, pane }) => shell.pagePanel.hide(pane)
	},
	{
		id: 'markdown',
		isEdit: true,
		icon: FileCodeIcon,
		label: 'Edit as Markdown',
		menu: 'toggle_text_mode',
		keywords: ['text mode', 'source', 'raw', 'text'],
		isSearchOnly: true,
		description: 'The page as the Markdown in its file, to edit as text',
		isAvailable: ({ openPage }) => openPage != null
	},
	{
		id: 'yaml',
		isEdit: true,
		icon: FileCodeIcon,
		label: 'Edit as YAML',
		menu: 'toggle_text_mode',
		keywords: ['database.yaml', 'source', 'raw', 'text'],
		isSearchOnly: true,
		description: 'The database as the YAML in its file, to edit as text',
		isAvailable: ({ database, pane }) => database != null && pane === 'tab'
	},
	{
		id: 'copy-path',
		icon: Link2Icon,
		label: 'Copy path',
		isSearchOnly: true,
		description: 'The page file’s full path on this Mac',
		isAvailable: ({ openPage }) => openPage != null,
		run: ({ workspace, openPage }) => void copyText(`${workspace.root}/${openPage ?? ''}`, 'path')
	},
	{
		id: 'reveal',
		icon: FolderOpenIcon,
		label: 'Reveal in Finder',
		isSearchOnly: true,
		description: 'The page’s file, selected in a Finder window',
		isAvailable: ({ openPage }) => openPage != null && isNative,
		run: ({ workspace, openPage }) => void host.revealInFinder(workspace.root, openPage ?? '')
	},
	{
		id: 'connect',
		icon: BotIcon,
		label: 'Connect an agent',
		keywords: ['mcp', 'claude'],
		description:
			'Lets an agent such as Claude read and edit this workspace, its edits waiting in Changes',
		run: ({ shell }) => shell.$isConnectOpen.set(true)
	},
	{
		id: 'trash',
		icon: Trash2Icon,
		label: 'Open Trash',
		keywords: ['deleted', 'restore', 'bin'],
		description: 'The pages deleted from this workspace, to restore or delete for good',
		run: ({ shell }) => shell.openTrash()
	},
	{
		id: 'import-notion',
		isEdit: true,
		icon: FileInputIcon,
		label: 'Import from Notion…',
		description: 'Pages and databases from a Notion export or its API, into this workspace',
		run: ({ shell }) => shell.$isImportOpen.set(true)
	},
	{
		id: 'close-workspace',
		icon: FolderClosedIcon,
		label: 'Close workspace',
		menu: 'close_workspace',
		// Rare, releasing the folder, so it shows only when asked for
		keywords: ['release folder', 'leave workspace'],
		isSearchOnly: true,
		description: 'Releases this workspace’s folder and goes to Home'
	}
];

/** An action ⌘K runs */
export interface TAppCommand<TContext extends TWindowContext> {
	id: string;
	icon: TIcon;
	/** Verb first, as a menu item reads */
	label: string;
	/** The app menu item it is, which gives it its shortcut and runs it unless `run` is given */
	menu?: AppMenu;
	/**
	 * The screen it belongs to, where ⌘K suggests it before typing, unless it is search only, and where the screen's
	 * chip keeps it among the results
	 */
	screen?: 'database' | 'versions';
	/** Other words it is found by, such as "changes" for Show versions */
	keywords?: string[];
	/** What it does, shown in ⌘K's preview */
	description: string;
	/** Shown only for a matching query, never suggested before typing */
	isSearchOnly?: boolean;
	/** Whether it changes the workspace's files, so it is left out while nothing can, see `useIsReadOnly` */
	isEdit?: boolean;
	isAvailable?: (context: TContext) => boolean;
	run?: (context: TContext) => void;
}

/** What the window's actions act on */
export interface TWindowContext {
	window: WindowCx;
	setTheme: (theme: TTheme) => void;
}

/** What the workspace's actions act on and depend on, as the palette sees it when it opens */
export interface TCommandContext extends TWindowContext {
	shell: ShellCx;
	workspace: WorkspaceCx;
	/** The page the current tab shows, `null` for a database, a review or an empty tab */
	openPage: string | null;
	/** The database the current tab shows, `null` for anything else */
	database: string | null;
	/** Whether changes wait to be saved as a version */
	hasChanges: boolean;
	/** The pane that had the keys, whose page panel the panel's commands open and close */
	pane: TPanelPane;
	/** What that pane's page panel is for: the peek's page, or the tab's page or database; `null` for anything else */
	inFront: 'page' | 'database' | null;
	/** Whether that pane's page panel shows */
	isPanelShown: boolean;
}

/** An action as a row of ⌘K */
export function commandItem<TContext extends TWindowContext>(
	command: TAppCommand<TContext>,
	context: TContext
): TItem {
	return {
		id: command.id,
		kind: 'action',
		icon: command.icon,
		label: command.label,
		hint: command.menu != null ? menuShortcut(command.menu) : undefined,
		keywords: command.keywords,
		isSearchOnly: command.isSearchOnly,
		description: command.description,
		run: () => runAppCommand(command, context)
	};
}

/** Runs an action, through the app menu's own path when it is a menu item */
function runAppCommand<TContext extends TWindowContext>(
	command: TAppCommand<TContext>,
	context: TContext
): void {
	if (command.run != null) {
		command.run(context);
	} else if (command.menu != null) {
		context.window.run(command.menu);
	}
}

/** A menu item's shortcut as macOS writes it, such as ⇧⌘G, from the shortcuts Rust gives the app menu */
function menuShortcut(command: AppMenu): string | undefined {
	const shortcut = MENU_SHORTCUTS.find((s) => s.command === command);
	return shortcut != null ? keysLabel(modKeys(shortcut.code, shortcut.shift)) : undefined;
}
