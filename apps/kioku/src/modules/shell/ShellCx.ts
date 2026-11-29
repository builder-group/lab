import { createState } from 'feature-state';
import { isNative, onAppMenu, type AppMenu } from '@/environment';
import type { WorkspaceCx } from '../workspace';
import { NotionApiImportCx } from './NotionApiImportCx';

export const SIDEBAR_WIDTH = { min: 224, max: 330, initial: 240 } as const;

/** The sidebar's tabs, like Notion's: Home with the pages, and Versions with source control */
export type TSidebarTab = 'home' | 'versions';

const OPEN_KEY = 'kioku:sidebar-open';
const WIDTH_KEY = 'kioku:sidebar-width';
// With versions only when the person saves, edits older than this are mentioned in the footer and top bar.
// Automatic versions need no warning while things are fine.
const VERSION_OVERDUE_MS = 10 * 60_000;

/**
 * The window frame around a workspace: sidebar, tabs, command palette, and the shortcuts and menu items that
 * drive them
 */
export class ShellCx {
	readonly $isSidebarOpen = createState(localStorage.getItem(OPEN_KEY) !== 'false');
	readonly $sidebarWidth = createState(readWidth());
	/** While the sidebar's edge is dragged, so the frame follows it without easing */
	readonly $isSidebarResizing = createState(false);
	readonly $sidebarTab = createState<TSidebarTab>('home');
	/** Versions scoped to the current tab's page, its history, like VS Code's Timeline */
	readonly $isPageHistory = createState(false);
	readonly $isPaletteOpen = createState(false);
	readonly $isConnectOpen = createState(false);
	readonly $isBackupOpen = createState(false);
	readonly $isImportOpen = createState(false);
	/** The page or database "Move to…" is choosing a place for */
	readonly $movingPath = createState<string | null>(null);
	/** The component gallery, in development builds only */
	readonly $isDesignOpen = createState(false);
	/** Since when some of your edits haven't been in a version, `null` while every edit is in one */
	readonly $unversionedSince = createState<number | null>(null);

	/** An import through Notion's API, which runs on while its dialog is closed */
	readonly notionApi: NotionApiImportCx;

	private readonly workspace: WorkspaceCx;

	constructor(workspace: WorkspaceCx) {
		this.workspace = workspace;
		this.notionApi = new NotionApiImportCx(workspace);
	}

	mount(): () => void {
		const onKeyDown = (e: KeyboardEvent): void => {
			// Such as ⌘[ outdenting a list item in the editor
			if (e.defaultPrevented) {
				return;
			}
			const menuCommand = menuCommandOf(e);
			const command = menuCommand ?? otherCommandOf(e);
			// In the app, the menu's accelerators own its items' shortcuts and arrive through `onAppMenu`, so a key
			// never runs a command twice
			if (command == null || (isNative && menuCommand != null)) {
				return;
			}
			e.preventDefault();
			this.run(command);
		};
		window.addEventListener('keydown', onKeyDown);
		const unlistenMenu = onAppMenu((command) => this.run(command));
		const trackYours = (yours: readonly unknown[]): void => {
			if (!yours.length) {
				this.$unversionedSince.set(null);
			} else if (this.$unversionedSince.get() == null) {
				this.$unversionedSince.set(Date.now());
			}
		};
		trackYours(this.workspace.versions.$yours.get());
		const unlistenYours = this.workspace.versions.$yours.listen(({ value }) => trackYours(value));
		// A page's history is a way into its reviews: once the tab no longer shows one, by closing it, going back,
		// opening a page or switching tabs, Versions shows the whole workspace again. The tab stays as the person left it.
		let wasReview = this.workspace.$openReview.get() != null;
		const unlistenReview = this.workspace.$openReview.listen(({ value }) => {
			const isReview = value != null;
			if (wasReview && !isReview) {
				this.$isPageHistory.set(false);
			}
			wasReview = isReview;
		});
		return () => {
			window.removeEventListener('keydown', onKeyDown);
			unlistenMenu();
			unlistenYours();
			unlistenReview();
		};
	}

	/** Whether some of your edits have waited for a version long enough to mention, at `now` */
	isVersionOverdue(now: number): boolean {
		if (this.workspace.versions.$settings.get().isAutomatic) {
			return false;
		}
		const since = this.$unversionedSince.get();
		return since != null && now - since >= VERSION_OVERDUE_MS;
	}

	run(command: TShellCommand): void {
		const { tabs } = this.workspace;
		switch (command) {
			case 'toggle_sidebar':
				this.toggleSidebar();
				break;
			case 'show_changes':
				this.showTab('versions');
				break;
			case 'search':
				this.$isPaletteOpen.set((isOpen) => !isOpen);
				break;
			case 'open_today':
				void this.workspace.openToday();
				break;
			case 'new_page':
				void this.workspace.createPage('');
				break;
			case 'save_version':
				void this.workspace.versions.save();
				break;
			case 'new_tab':
				tabs.openEmpty();
				break;
			case 'close_tab':
				tabs.close(tabs.$current.get().id);
				break;
			case 'reopen_closed_tab':
				tabs.reopenClosed();
				break;
			case 'next_tab':
				tabs.selectNext(1);
				break;
			case 'previous_tab':
				tabs.selectNext(-1);
				break;
			case 'back':
				tabs.back();
				break;
			case 'forward':
				tabs.forward();
				break;
			default:
				// ⌘1 to ⌘8 select a tab by its place, ⌘9 the last
				tabs.selectAt(command.tab === 9 ? -1 : command.tab - 1);
		}
	}

	toggleSidebar(): void {
		const next = !this.$isSidebarOpen.get();
		localStorage.setItem(OPEN_KEY, String(next));
		this.$isSidebarOpen.set(next);
	}

	resizeSidebar(width: number): void {
		this.$isSidebarResizing.set(true);
		this.$sidebarWidth.set(clampWidth(width));
	}

	saveSidebarWidth(): void {
		this.$isSidebarResizing.set(false);
		localStorage.setItem(WIDTH_KEY, String(this.$sidebarWidth.get()));
	}

	/**
	 * Shows Home or Versions in the sidebar, opening it when it is closed. Versions shows the whole workspace. Not
	 * kept across restarts, so the app opens on the pages.
	 */
	showTab(tab: TSidebarTab): void {
		if (!this.$isSidebarOpen.get()) {
			this.toggleSidebar();
		}
		this.$isPageHistory.set(false);
		this.$sidebarTab.set(tab);
	}

	/** Shows Versions scoped to the current tab's page */
	showPageHistory(): void {
		this.showTab('versions');
		this.$isPageHistory.set(true);
	}
}

/** A menu command, or a shortcut that has no menu item */
type TShellCommand = AppMenu | 'back' | 'forward' | { tab: number };

/** Shortcuts of the app menu's items, by command. See src-tauri/src/app/menu.rs */
const MENU_SHORTCUTS: Partial<Record<AppMenu, TShortcut>> = {
	search: { code: 'KeyK' },
	open_today: { code: 'KeyJ' },
	new_page: { code: 'KeyN' },
	save_version: { code: 'KeyS' },
	toggle_sidebar: { code: 'Backslash' },
	show_changes: { code: 'KeyG', shift: true },
	new_tab: { code: 'KeyT' },
	close_tab: { code: 'KeyW' },
	reopen_closed_tab: { code: 'KeyT', shift: true },
	next_tab: { code: 'BracketRight', shift: true },
	previous_tab: { code: 'BracketLeft', shift: true }
};

interface TShortcut {
	code: string;
	shift?: boolean;
}

// Matched on the physical key, so shortcuts work the same on every keyboard layout
function menuCommandOf(e: KeyboardEvent): AppMenu | null {
	if (!e.metaKey || e.altKey || e.ctrlKey) {
		return null;
	}
	const commands = Object.keys(MENU_SHORTCUTS) as AppMenu[];
	const command = commands.find((c) => {
		const shortcut = MENU_SHORTCUTS[c];
		return shortcut?.code === e.code && (shortcut.shift ?? false) === e.shiftKey;
	});
	return command ?? null;
}

/** ⌃Tab and ⌃⇧Tab like browsers, ⌘1 to ⌘9, and ⌘[ and ⌘] like Notion */
function otherCommandOf(e: KeyboardEvent): TShellCommand | null {
	if (e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'Tab') {
		return e.shiftKey ? 'previous_tab' : 'next_tab';
	}
	if (!e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) {
		return null;
	}
	const digit = /^Digit([1-9])$/.exec(e.code)?.[1];
	if (digit != null) {
		return { tab: Number(digit) };
	}
	return e.code === 'BracketLeft' ? 'back' : e.code === 'BracketRight' ? 'forward' : null;
}

function readWidth(): number {
	const stored = Number(localStorage.getItem(WIDTH_KEY));
	return Number.isFinite(stored) && stored > 0 ? clampWidth(stored) : SIDEBAR_WIDTH.initial;
}

function clampWidth(width: number): number {
	return Math.round(Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, width)));
}
