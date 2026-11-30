import {
	Bot,
	FileCode,
	FileInput,
	FilePlus,
	FolderOpen,
	History,
	Info,
	Link2,
	Monitor,
	Moon,
	Palette,
	PanelLeft,
	Save,
	Settings,
	SquarePlus,
	Sun,
	SunMedium,
	TableOfContents,
	Trash2,
	type LucideIcon
} from 'lucide-react';
import { copyText, PagePanelIcon, type TTheme } from '@/components';
import { commands as host, isNative, MENU_SHORTCUTS, type AppMenu } from '@/environment';
import type { WorkspaceCx } from '../workspace';
import type { ShellCx } from './ShellCx';

/**
 * The commands ⌘K runs, in one list, like Notion's and VS Code's. One that is also an app menu item runs through
 * `ShellCx.run`, as its shortcut does, and shows the shortcut the menu gives it, so the two never drift apart.
 */
export const APP_COMMANDS: TAppCommand[] = [
	{
		id: 'today',
		icon: Sun,
		label: 'Open today’s page',
		menu: 'open_today',
		keywords: ['daily', 'journal'],
		isAvailable: ({ hasDaily }) => hasDaily
	},
	{ id: 'new', icon: FilePlus, label: 'New page', menu: 'new_page' },
	{ id: 'new-tab', icon: SquarePlus, label: 'New tab', menu: 'new_tab', isSearchOnly: true },
	{ id: 'save', icon: Save, label: 'Save version', menu: 'save_version', keywords: ['commit'] },
	{
		id: 'versions',
		icon: History,
		label: 'Versions',
		menu: 'show_changes',
		keywords: ['source control', 'changes', 'history', 'review'],
		// Versions opens on Changes from ⌘K too, as ⇧⌘G does
		run: ({ shell }) => shell.showTab('versions', 'changes')
	},
	{ id: 'sidebar', icon: PanelLeft, label: 'Toggle sidebar', menu: 'toggle_sidebar' },
	{
		id: 'page-info',
		icon: Info,
		label: 'Show page info',
		menu: 'toggle_page_panel',
		keywords: ['page panel', 'properties', 'backlinks', 'linked from', 'history', 'words'],
		isSearchOnly: true,
		isAvailable: ({ openPage }) => openPage != null,
		run: ({ shell }) => shell.showPagePanel('info')
	},
	{
		id: 'page-contents',
		icon: TableOfContents,
		label: 'Show contents',
		keywords: ['page panel', 'outline', 'headings', 'table of contents'],
		isSearchOnly: true,
		isAvailable: ({ openPage }) => openPage != null,
		run: ({ shell }) => shell.showPagePanel('contents')
	},
	{
		id: 'page-panel-hide',
		icon: PagePanelIcon,
		label: 'Hide page panel',
		menu: 'toggle_page_panel',
		isSearchOnly: true,
		isAvailable: ({ openPage, isPanelOpen }) => openPage != null && isPanelOpen,
		run: ({ shell }) => shell.hidePagePanel()
	},
	{
		id: 'markdown',
		icon: FileCode,
		label: 'Edit as Markdown',
		menu: 'toggle_markdown_mode',
		keywords: ['markdown mode', 'source', 'raw', 'text'],
		isSearchOnly: true,
		isAvailable: ({ openPage }) => openPage != null
	},
	{
		id: 'copy-path',
		icon: Link2,
		label: 'Copy path',
		isSearchOnly: true,
		isAvailable: ({ openPage }) => openPage != null,
		run: ({ workspace, openPage }) => copyText(`${workspace.root}/${openPage ?? ''}`, 'path')
	},
	{
		id: 'reveal',
		icon: FolderOpen,
		label: 'Reveal in Finder',
		isSearchOnly: true,
		isAvailable: ({ openPage }) => openPage != null && isNative,
		run: ({ workspace, openPage }) => void host.revealInFinder(workspace.root, openPage ?? '')
	},
	{
		id: 'connect',
		icon: Bot,
		label: 'Connect an agent',
		keywords: ['mcp', 'claude'],
		run: ({ shell }) => shell.$isConnectOpen.set(true)
	},
	{
		id: 'settings',
		icon: Settings,
		label: 'Settings',
		menu: 'open_settings',
		keywords: ['preferences', 'theme', 'workspace name', 'about', 'version']
	},
	{
		id: 'trash',
		icon: Trash2,
		label: 'Trash',
		keywords: ['deleted', 'restore', 'bin'],
		run: ({ shell }) => shell.openTrash()
	},
	{
		id: 'import-notion',
		icon: FileInput,
		label: 'Import from Notion…',
		run: ({ shell }) => shell.$isImportOpen.set(true)
	},
	...(
		[
			{ theme: 'light', label: 'Light appearance', icon: SunMedium },
			{ theme: 'dark', label: 'Dark appearance', icon: Moon },
			{ theme: 'system', label: 'System appearance', icon: Monitor }
		] as const
	).map(({ theme, label, icon }): TAppCommand => ({
		id: `theme-${theme}`,
		icon,
		label,
		keywords: ['theme', 'dark mode', 'light mode', 'appearance'],
		isSearchOnly: true,
		run: ({ setTheme }) => setTheme(theme)
	})),
	// The component gallery, for comparing with Capy's /design page in a development build
	{
		id: 'design',
		icon: Palette,
		label: 'Design system',
		isSearchOnly: true,
		isAvailable: () => import.meta.env.DEV,
		run: ({ shell }) => shell.$isDesignOpen.set(true)
	}
];

/** A command ⌘K runs */
export interface TAppCommand {
	id: string;
	icon: LucideIcon;
	label: string;
	/** The app menu item it is, which gives it its shortcut and runs it unless `run` is given */
	menu?: AppMenu;
	/** Other words it is found by, such as "changes" for Versions */
	keywords?: string[];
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
	isPanelOpen: boolean;
	/** Whether a template repeats daily, so today's page can open */
	hasDaily: boolean;
}

/** Runs a command, through the app menu's own path when it is a menu item */
export function runAppCommand(command: TAppCommand, context: TCommandContext): void {
	if (command.run != null) {
		command.run(context);
	} else if (command.menu != null) {
		context.shell.run(command.menu);
	}
}

/** A menu item's shortcut as macOS writes it, such as ⇧⌘G, from the shortcuts Rust gives the app menu */
export function menuShortcut(command: AppMenu): string | undefined {
	const shortcut = MENU_SHORTCUTS.find((s) => s.command === command);
	if (shortcut == null) {
		return undefined;
	}
	const key = KEY_NAMES[shortcut.code] ?? shortcut.code.replace(/^Key|^Digit/, '');
	return `${shortcut.shift ? '⇧' : ''}⌘${key}`;
}

// The key each code names, as macOS menus show it: ⌘, for `Comma`
const KEY_NAMES: Record<string, string> = {
	Backslash: '\\',
	BracketLeft: '[',
	BracketRight: ']',
	Comma: ',',
	Period: '.',
	Slash: '/',
	Semicolon: ';',
	Quote: "'",
	Minus: '-',
	Equal: '=',
	Backquote: '`'
};
