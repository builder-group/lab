import { createState } from 'feature-state';
import { isNative, MENU_SHORTCUTS, onAppMenu, type AppMenu } from '@/environment';
import { LINK_KEY_EVENT } from '../editor';
import { toggleMarkdownMode, type TPagePanelView } from '../page';
import { openLatestEdit } from '../source-control';
import type { TSettingsSection, TTabMode, WorkspaceCx } from '../workspace';
import { AgentActivityCx } from './AgentActivityCx';
import { NotionApiImportCx } from './NotionApiImportCx';
import { SetupCx } from './SetupCx';

export const SIDEBAR_WIDTH = { min: 224, max: 330, initial: 240 } as const;

const OPEN_KEY = 'kioku:sidebar-open';
const WIDTH_KEY = 'kioku:sidebar-width';
const CHANGES_OPEN_KEY = 'kioku:changes-open';

/**
 * The window frame around a workspace: sidebar, tabs, command palette, and the shortcuts and menu items that
 * drive them
 */
export class ShellCx {
	readonly $isSidebarOpen = createState(localStorage.getItem(OPEN_KEY) !== 'false');
	readonly $sidebarWidth = createState(readWidth());
	/** While the sidebar's edge is dragged, so the frame follows it without easing */
	readonly $isSidebarResizing = createState(false);
	/** Whether the Versions sidebar's Changes section is expanded, kept per device */
	readonly $isChangesOpen = createState(readStored(CHANGES_OPEN_KEY) !== 'false');
	readonly $isPaletteOpen = createState(false);
	readonly $isConnectOpen = createState(false);
	readonly $isImportOpen = createState(false);
	/** The setting ⌘K landed on, which Settings brings into view and highlights */
	readonly $settingsFocus = createState<{ id: string; at: number } | null>(null);
	/** Trash, the popover beside the sidebar's foot, opened from the workspace menu and ⌘K */
	readonly $isTrashOpen = createState(false);
	/** The page or database "Move to…" is choosing a place for */
	readonly $movingPath = createState<string | null>(null);
	/** The component gallery, in development builds only */
	readonly $isDesignOpen = createState(false);
	/** The page panel on the right of a page tab */
	readonly $pagePanel = createState<TPagePanel>(readPagePanel());
	/** Whether the window has room for the page panel beside the side peek, which `Workbench` measures */
	readonly $hasRoomBesidePeek = createState(true);
	/** Counts requests to show the open page's history in its panel, see `openPageHistory` */
	readonly $historyFocus = createState(0);
	/**
	 * The sidebar's expanded rows by key, `f:` and the path in Favorites and the path under Pages, kept per workspace
	 * on this device, so a reload opens them again
	 */
	readonly $expanded: ReturnType<typeof createState<string[]>>;

	/** An import through Notion's API, which runs on while its dialog is closed */
	readonly notionApi: NotionApiImportCx;
	/** Agents' bursts of writes, for the sidebar's background-work line */
	readonly agentActivity: AgentActivityCx;
	/** The "Finish setting up" card's steps and whether it was put away */
	readonly setup: SetupCx;

	private readonly workspace: WorkspaceCx;

	constructor(workspace: WorkspaceCx) {
		this.workspace = workspace;
		this.$expanded = createState(readExpanded(expandedKey(workspace)));
		this.notionApi = new NotionApiImportCx(workspace);
		this.agentActivity = new AgentActivityCx(workspace.versions);
		this.setup = new SetupCx(workspace);
	}

	mount(): () => void {
		const onKeyDown = (e: KeyboardEvent): void => {
			// Such as ⌘[ outdenting a list item in the editor
			if (e.defaultPrevented) {
				return;
			}
			if (this.undoData(e)) {
				e.preventDefault();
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
		// A request to show a page's history is for the panel showing then, not for one that shows later
		const forgetHistoryFocus = (): void => this.$historyFocus.set(0);
		const unlistenPath = this.workspace.tabs.$path.listen(forgetHistoryFocus);
		const unlistenPeek = this.workspace.$peek.listen(forgetHistoryFocus);
		const unmountActivity = this.agentActivity.mount();
		const unmountImport = this.notionApi.mount();
		const unmountSetup = this.setup.mount();
		return () => {
			window.removeEventListener('keydown', onKeyDown);
			unlistenMenu();
			unlistenPath();
			unlistenPeek();
			unmountActivity();
			unmountImport();
			unmountSetup();
		};
	}

	/**
	 * ⌘Z and ⌘⇧Z on data, as in Notion: a cell, a card's move, a property or a view, while no text field has the
	 * keys, since the page editor and fields keep their own undo. Answers whether the key was taken.
	 */
	private undoData(e: KeyboardEvent): boolean {
		if (!e.metaKey || e.altKey || e.ctrlKey || e.code !== 'KeyZ' || isTextField(e.target)) {
			return false;
		}
		const { history } = this.workspace;
		if (e.shiftKey ? !history.canRedo : !history.canUndo) {
			return false;
		}
		void (e.shiftKey ? history.redo() : history.undo());
		return true;
	}

	/**
	 * Shows a mode in the sidebar and its tab, opening the sidebar when it is closed: Home goes back to the pages and
	 * closes the mode's tab, Versions and Settings open theirs on what they showed last, see `TabsCx.openMode`
	 */
	showMode(mode: TTabMode): void {
		this.openSidebar();
		this.workspace.tabs.openMode(mode);
	}

	/** Shows Versions with its Changes expanded, as ⇧⌘G and a line about changes do */
	showChanges(): void {
		this.showMode('versions');
		this.setChangesOpen(true);
	}

	/** Expands or collapses the Versions sidebar's Changes, kept on this device */
	setChangesOpen(isOpen: boolean): void {
		writeStored(CHANGES_OPEN_KEY, String(isOpen));
		this.$isChangesOpen.set(isOpen);
	}

	/**
	 * Opens Settings at `section`, such as Sync from the workspace menu's Back up, with the row of setting `focus` in view
	 * and highlighted for a moment, as ⌘K does for a setting it found
	 */
	openSettings(section: TSettingsSection, focus?: string): void {
		this.openSidebar();
		this.workspace.tabs.openSettings(section);
		if (focus != null) {
			this.$settingsFocus.set({ id: focus, at: Date.now() });
		}
	}

	run(command: TShellCommand): void {
		const { tabs } = this.workspace;
		switch (command) {
			case 'toggle_sidebar':
				this.toggleSidebar();
				break;
			case 'show_changes':
				this.showChanges();
				break;
			case 'toggle_page_panel':
				this.togglePagePanel();
				break;
			case 'toggle_markdown_mode':
				if (this.isPageTab()) {
					toggleMarkdownMode();
				}
				break;
			case 'search':
				// ⌘K with text selected in a page links it instead, as in Notion
				if (this.$isPaletteOpen.get() || !isClaimedByFocus(LINK_KEY_EVENT)) {
					this.$isPaletteOpen.set((isOpen) => !isOpen);
				}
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
			case 'open_settings':
				this.showMode('settings');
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

	openSidebar(): void {
		if (!this.$isSidebarOpen.get()) {
			this.toggleSidebar();
		}
	}

	toggleSidebar(): void {
		const next = !this.$isSidebarOpen.get();
		localStorage.setItem(OPEN_KEY, String(next));
		this.$isSidebarOpen.set(next);
	}

	/** Opens Trash beside the sidebar's foot, which shows in every mode */
	openTrash(): void {
		this.openSidebar();
		this.$isTrashOpen.set(true);
	}

	resizeSidebar(width: number): void {
		this.$isSidebarResizing.set(true);
		this.$sidebarWidth.set(clampWidth(width));
	}

	/** Expands or collapses a row of the sidebar, see `$expanded` */
	setExpanded(key: string, isExpanded: boolean): void {
		const current = this.$expanded.get();
		if (current.includes(key) === isExpanded) {
			return;
		}
		const list = current.filter((k) => k !== key);
		// The most recently opened last, so the oldest go first once the list is full
		const next = isExpanded ? [...list, key].slice(-EXPANDED_LIMIT) : list;
		this.$expanded.set(next);
		try {
			localStorage.setItem(expandedKey(this.workspace), JSON.stringify(next));
		} catch {
			// Not kept when storage is unavailable
		}
	}

	saveSidebarWidth(): void {
		this.$isSidebarResizing.set(false);
		localStorage.setItem(WIDTH_KEY, String(this.$sidebarWidth.get()));
	}

	/**
	 * Opens or closes the page panel, on the view it showed last. It opens beside the side peek where the window has
	 * room for both; where it hasn't, or over a center peek, the peek closes, so opening the panel always shows it.
	 */
	togglePagePanel(): void {
		if (!this.isPageTab()) {
			return;
		}
		if (this.isPanelBehindPeek()) {
			this.workspace.peek(null);
			this.setPagePanel({ isOpen: true });
			return;
		}
		this.setPagePanel({ isOpen: !this.$pagePanel.get().isOpen });
	}

	/** Opens the page panel on Info or Contents */
	showPagePanel(view: TPagePanelView): void {
		if (this.isPanelBehindPeek()) {
			this.workspace.peek(null);
		}
		this.setPagePanel({ isOpen: true, view });
	}

	/** Whether the peek open now leaves no room for the page panel: a center peek, or a side peek in a narrow window */
	private isPanelBehindPeek(): boolean {
		const peek = this.workspace.$peek.get();
		return peek != null && (peek.mode !== 'side_peek' || !this.$hasRoomBesidePeek.get());
	}

	hidePagePanel(): void {
		this.setPagePanel({ isOpen: false });
	}

	/** While the panel's edge is dragged; `savePagePanelWidth` keeps the width once it is let go */
	resizePagePanel(width: number): void {
		this.$pagePanel.set({ ...this.$pagePanel.get(), width: clampPanelWidth(width) });
	}

	savePagePanelWidth(): void {
		this.setPagePanel({});
	}

	/**
	 * A page's history, from "Edited …" in the top bar and Version history in the page's menu: the page panel on Info
	 * with its History in view and the newest row selected. A database has no panel, so its newest edit opens in the
	 * Versions tab.
	 */
	openPageHistory(path: string): void {
		if (!path.endsWith('.md')) {
			void openLatestEdit(this.workspace, path);
			return;
		}
		this.showPagePanel('info');
		this.$historyFocus.set((count) => count + 1);
	}

	/** Whether the current tab shows a page, the only kind of tab with a page panel */
	isPageTab(): boolean {
		return this.workspace.tabs.$path.get()?.endsWith('.md') === true;
	}

	private setPagePanel(change: Partial<TPagePanel>): void {
		const next = { ...this.$pagePanel.get(), ...change };
		if (!next.isOpen) {
			this.$historyFocus.set(0);
		}
		try {
			localStorage.setItem(PAGE_PANEL_KEY, JSON.stringify(next));
		} catch {
			// Storage can be full or blocked; the panel then stays as it is until the window closes
		}
		this.$pagePanel.set(next);
	}
}

/** Whether the page panel is open, on which view and how wide, kept per device */
export interface TPagePanel {
	isOpen: boolean;
	view: TPagePanelView;
	width: number;
}

export const PAGE_PANEL_WIDTH = { min: 280, max: 440, initial: 320 } as const;

const PAGE_PANEL_KEY = 'kioku:page-panel';

function readPagePanel(): TPagePanel {
	const fallback: TPagePanel = { isOpen: false, view: 'info', width: PAGE_PANEL_WIDTH.initial };
	try {
		const stored: unknown = JSON.parse(localStorage.getItem(PAGE_PANEL_KEY) ?? 'null');
		if (stored == null || typeof stored !== 'object') {
			return fallback;
		}
		const { isOpen, view, width } = stored as Partial<Record<keyof TPagePanel, unknown>>;
		return {
			isOpen: isOpen === true,
			view: view === 'contents' ? 'contents' : 'info',
			width: typeof width === 'number' ? clampPanelWidth(width) : fallback.width
		};
	} catch {
		return fallback;
	}
}

function clampPanelWidth(width: number): number {
	return Math.round(Math.min(PAGE_PANEL_WIDTH.max, Math.max(PAGE_PANEL_WIDTH.min, width)));
}

/** Whether the focused element takes a shortcut's command itself, cancelling the event `type` sent to it */
function isClaimedByFocus(type: string): boolean {
	const event = new CustomEvent(type, { cancelable: true });
	document.activeElement?.dispatchEvent(event);
	return event.defaultPrevented;
}

/** A menu command, or a shortcut that has no menu item */
type TShellCommand = AppMenu | 'back' | 'forward' | { tab: number };

// The app menu's shortcuts as Rust gives its items them (`app/menu.rs`), matched on the physical key, so they work
// the same on every keyboard layout
function menuCommandOf(e: KeyboardEvent): AppMenu | null {
	if (!e.metaKey || e.altKey || e.ctrlKey) {
		return null;
	}
	const shortcut = MENU_SHORTCUTS.find((s) => s.code === e.code && s.shift === e.shiftKey);
	return shortcut?.command ?? null;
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

function expandedKey(workspace: WorkspaceCx): string {
	return `kioku:sidebar-expanded:${workspace.info.path}`;
}

function readExpanded(key: string): string[] {
	try {
		const list: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
		return Array.isArray(list)
			? list.filter((item): item is string => typeof item === 'string')
			: [];
	} catch {
		return [];
	}
}

// Rows kept expanded per workspace; the oldest are forgotten first
const EXPANDED_LIMIT = 500;

function readStored(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeStored(key: string, value: string): void {
	try {
		localStorage.setItem(key, value);
	} catch {
		// Storage can be full or blocked; the value then lasts until the window closes
	}
}

function readWidth(): number {
	const stored = Number(localStorage.getItem(WIDTH_KEY));
	return Number.isFinite(stored) && stored > 0 ? clampWidth(stored) : SIDEBAR_WIDTH.initial;
}

function clampWidth(width: number): number {
	return Math.round(Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, width)));
}

const NOT_TEXT = new Set(['checkbox', 'radio', 'button', 'submit', 'range', 'color']);

// Where typing goes, which keeps its own undo: a field, the page editor or Markdown mode
function isTextField(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) {
		return false;
	}
	return (
		(target instanceof HTMLInputElement && !NOT_TEXT.has(target.type)) ||
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement ||
		target.isContentEditable
	);
}
