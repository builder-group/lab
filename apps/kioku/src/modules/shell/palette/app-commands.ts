import {
	BotIcon,
	copyText,
	FileCodeIcon,
	FileInputIcon,
	FilePlusIcon,
	FolderClosedIcon,
	FolderOpenIcon,
	HistoryIcon,
	Link2Icon,
	MonitorIcon,
	MoonIcon,
	PanelLeftIcon,
	PLACE_ICONS,
	SaveIcon,
	SettingsIcon,
	SquarePlusIcon,
	SunMediumIcon,
	Table2Icon,
	Trash2Icon,
	tryOrTell,
	type TIcon,
	type TTheme
} from '@/components';
import { commands as host, isNative, MENU_SHORTCUTS, type AppMenu } from '@/environment';
import { keysLabel, modKeys } from '@/lib';
import { LAYOUTS } from '../../database';
import type { WorkspaceCx } from '../../workspace';
import type { ShellCx } from '../ShellCx';
import type { TPanelPane } from '../side-placement';

/**
 * The commands ⌘K runs, in one list, like Notion's and VS Code's. One that is also an app menu item runs through
 * `ShellCx.run`, as its shortcut does, and shows the shortcut the menu gives it, so the two never drift apart.
 */
export const APP_COMMANDS: TAppCommand[] = [
	{ id: 'new', icon: FilePlusIcon, label: 'New page', menu: 'new_page' },
	{
		id: 'new-database',
		icon: Table2Icon,
		label: 'New database',
		// Found by its layouts' names, as a person looking for a board would type
		keywords: LAYOUTS.map((layout) => layout.type),
		run: ({ workspace }) =>
			void tryOrTell("Couldn't make the database", () => workspace.maker.createDatabase(''))
	},
	{ id: 'new-tab', icon: SquarePlusIcon, label: 'New tab', menu: 'new_tab', isSearchOnly: true },

	{ id: 'save', icon: SaveIcon, label: 'Save version', menu: 'save_version', keywords: ['commit'] },
	{
		id: 'versions',
		icon: HistoryIcon,
		label: 'Versions',
		menu: 'show_changes',
		keywords: ['source control', 'changes', 'history', 'review'],
		// Versions opens with Changes expanded from ⌘K too, as ⇧⌘G does
		run: ({ shell }) => shell.showChanges()
	},
	{ id: 'sidebar', icon: PanelLeftIcon, label: 'Toggle sidebar', menu: 'toggle_sidebar' },
	{
		id: 'page-info',
		icon: PLACE_ICONS.page_panel,
		label: 'Show page info',
		menu: 'toggle_page_panel',
		keywords: ['page panel', 'properties', 'backlinks', 'linked from', 'history', 'words'],
		isSearchOnly: true,
		isAvailable: ({ inFront }) => inFront != null,
		run: ({ shell, pane }) => shell.showPagePanel('info', pane)
	},
	{
		id: 'page-contents',
		icon: PLACE_ICONS.page_panel,
		label: 'Show contents',
		keywords: ['page panel', 'outline', 'headings', 'table of contents'],
		isSearchOnly: true,
		isAvailable: ({ inFront }) => inFront === 'page',
		run: ({ shell, pane }) => shell.showPagePanel('contents', pane)
	},
	{
		id: 'page-panel-hide',
		icon: PLACE_ICONS.page_panel,
		label: 'Hide page panel',
		menu: 'toggle_page_panel',
		isSearchOnly: true,
		isAvailable: ({ inFront, isPanelShown }) => inFront != null && isPanelShown,
		run: ({ shell, pane }) => shell.hidePagePanel(pane)
	},
	{
		id: 'markdown',
		icon: FileCodeIcon,
		label: 'Edit as Markdown',
		menu: 'toggle_markdown_mode',
		keywords: ['markdown mode', 'source', 'raw', 'text'],
		isSearchOnly: true,
		isAvailable: ({ openPage }) => openPage != null
	},
	{
		id: 'copy-path',
		icon: Link2Icon,
		label: 'Copy path',
		isSearchOnly: true,
		isAvailable: ({ openPage }) => openPage != null,
		run: ({ workspace, openPage }) => void copyText(`${workspace.root}/${openPage ?? ''}`, 'path')
	},
	{
		id: 'reveal',
		icon: FolderOpenIcon,
		label: 'Reveal in Finder',
		isSearchOnly: true,
		isAvailable: ({ openPage }) => openPage != null && isNative,
		run: ({ workspace, openPage }) => void host.revealInFinder(workspace.root, openPage ?? '')
	},
	{
		id: 'connect',
		icon: BotIcon,
		label: 'Connect an agent',
		keywords: ['mcp', 'claude'],
		run: ({ shell }) => shell.$isConnectOpen.set(true)
	},
	{
		id: 'settings',
		icon: SettingsIcon,
		label: 'Open Kioku settings',
		menu: 'open_settings',
		keywords: ['settings', 'preferences', 'theme', 'shortcuts', 'about', 'version'],
		description:
			"Kioku's own settings, the same in every workspace on this Mac: preferences such as the theme, the keyboard shortcuts and About"
	},
	{
		id: 'trash',
		icon: Trash2Icon,
		label: 'Trash',
		keywords: ['deleted', 'restore', 'bin'],
		run: ({ shell }) => shell.openTrash()
	},
	{
		id: 'import-notion',
		icon: FileInputIcon,
		label: 'Import from Notion…',
		run: ({ shell }) => shell.$isImportOpen.set(true)
	},
	{
		id: 'close-workspace',
		icon: FolderClosedIcon,
		label: 'Close workspace',
		menu: 'close_workspace',
		// Rare, releasing the folder, so it shows only when asked for
		keywords: ['release folder', 'leave workspace'],
		isSearchOnly: true
	},
	...(
		[
			{ theme: 'light', label: 'Light appearance', icon: SunMediumIcon },
			{ theme: 'dark', label: 'Dark appearance', icon: MoonIcon },
			{ theme: 'system', label: 'System appearance', icon: MonitorIcon }
		] as const
	).map(({ theme, label, icon }): TAppCommand => ({
		id: `theme-${theme}`,
		icon,
		label,
		keywords: ['theme', 'dark mode', 'light mode', 'appearance'],
		isSearchOnly: true,
		run: ({ setTheme }) => setTheme(theme)
	}))
];

/** A command ⌘K runs */
export interface TAppCommand {
	id: string;
	icon: TIcon;
	label: string;
	/** The app menu item it is, which gives it its shortcut and runs it unless `run` is given */
	menu?: AppMenu;
	/** Other words it is found by, such as "changes" for Versions */
	keywords?: string[];
	/** What it opens, for one whose name doesn't say, shown in ⌘K's preview */
	description?: string;
	/** Shown only for a matching query, not in the list before typing */
	isSearchOnly?: boolean;
	isAvailable?: (context: TCommandContext) => boolean;
	run?: (context: TCommandContext) => void;
}

/** What the commands act on and depend on, as the palette sees it when it opens */
export interface TCommandContext {
	shell: ShellCx;
	workspace: WorkspaceCx;
	setTheme: (theme: TTheme) => void;
	/** The page the current tab shows, `null` for a database, a review or an empty tab */
	openPage: string | null;
	/** The pane that had the keys, whose page panel the panel's commands open and close */
	pane: TPanelPane;
	/** What that pane's page panel is for: the peek's page, or the tab's page or database; `null` for anything else */
	inFront: 'page' | 'database' | null;
	/** Whether that pane's page panel shows */
	isPanelShown: boolean;
}

/** Runs a command, through the app menu's own path when it is a menu item */
export function runAppCommand(command: TAppCommand, context: TCommandContext): void {
	if (command.run != null) {
		command.run(context);
	} else if (command.menu != null) {
		context.shell.window.run(command.menu);
	}
}

/** A menu item's shortcut as macOS writes it, such as ⇧⌘G, from the shortcuts Rust gives the app menu */
export function menuShortcut(command: AppMenu): string | undefined {
	const shortcut = MENU_SHORTCUTS.find((s) => s.command === command);
	return shortcut != null ? keysLabel(modKeys(shortcut.code, shortcut.shift)) : undefined;
}
