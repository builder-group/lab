import { createState } from 'feature-state';
import { toasts } from '@/components';
import {
	isNative,
	MENU_SHORTCUTS,
	onAppMenu,
	type AppMenu,
	type ImportSummary
} from '@/environment';
import { LINK_KEY_EVENT } from '../editor';
import { toggleMarkdownMode, type TPagePanelView } from '../page';
import { openLatestEdit } from '../source-control';
import {
	KeyHold,
	pageAncestors,
	type TSettingsSection,
	type TTabMode,
	type WorkspaceCx
} from '../workspace';
import { AgentActivityCx } from './AgentActivityCx';
import { importedCounts } from './import-notion';
import { NotionApiImportCx } from './NotionApiImportCx';
import { pageKeyOf, type TPageKey } from './page-keys';
import { SetupCx } from './SetupCx';

export const SIDEBAR_WIDTH = { min: 224, max: 330, initial: 240 } as const;

const OPEN_KEY = 'kioku:sidebar-open';
const WIDTH_KEY = 'kioku:sidebar-width';
const CHANGES_OPEN_KEY = 'kioku:changes-open';
const HISTORY_OPEN_KEY = 'kioku:history-open';
const PAGES_OPEN_KEY = 'kioku:pages-open';
const FAVORITES_OPEN_KEY = 'kioku:favorites-open';
const CHANGES_HEIGHT_KEY = 'kioku:changes-height';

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
	/** Whether the Versions sidebar's History section is expanded, kept per device */
	readonly $isHistoryOpen = createState(readStored(HISTORY_OPEN_KEY) !== 'false');
	/** Whether Home's Pages and Favorites sections show their rows, folded from their headings and kept per device */
	readonly $isPagesOpen = createState(readStored(PAGES_OPEN_KEY) !== 'false');
	readonly $isFavoritesOpen = createState(readStored(FAVORITES_OPEN_KEY) !== 'false');
	/**
	 * The most the Versions sidebar's Changes takes above History while both are expanded, dragged on the edge between
	 * them and kept per device; `null` for about half the sidebar
	 */
	readonly $changesHeight = createState<number | null>(readHeight(CHANGES_HEIGHT_KEY));
	readonly $isPaletteOpen = createState(false);
	readonly $isConnectOpen = createState(false);
	readonly $isImportOpen = createState(false);
	/** The setting ⌘K landed on, which Settings brings into view and highlights */
	readonly $settingsFocus = createState<{ id: string; at: number } | null>(null);
	/** Trash, the popover beside the sidebar's foot, opened from the workspace menu and ⌘K */
	readonly $isTrashOpen = createState(false);
	/** The page or database "Move to…" is choosing a place for */
	readonly $movingPath = createState<string | null>(null);
	/**
	 * The page ⌘⇧R renames: its sidebar row takes it and renames in place, or else its title gets the keys with its
	 * text selected, see `runPageKey`
	 */
	readonly $renamingPath = createState<string | null>(null);
	/** The component gallery, in development builds only */
	readonly $isDesignOpen = createState(false);
	/** The page panel on the right of a page tab */
	readonly $pagePanel = createState<TPagePanel>(readPagePanel());
	/**
	 * The peeked page's own panel, inside the peek, open and on which view. It stays as the peek moves between rows and
	 * is kept while the app runs; its width is the page panel's.
	 */
	readonly $peekPanel = createState<Omit<TPagePanel, 'width'>>({ isOpen: false, view: 'info' });
	/** Whether the window has room for the page panel beside the side peek, which `Workbench` measures */
	readonly $hasRoomBesidePeek = createState(true);
	/** Counts requests to show a page's history in its panel, and which panel, see `openPageHistory` */
	readonly $historyFocus = createState<THistoryFocus>(NO_HISTORY_FOCUS);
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
	/** Keys typed after ⌘K opened search, before its field shows to take them */
	private paletteKeys: KeyHold | null = null;
	private paletteTyped = '';

	constructor(workspace: WorkspaceCx) {
		this.workspace = workspace;
		this.$expanded = createState(readExpanded(expandedKey(workspace)));
		this.notionApi = new NotionApiImportCx(workspace, (summary) => this.tellImported(summary));
		this.agentActivity = new AgentActivityCx(workspace.versions);
		this.setup = new SetupCx(workspace);
	}

	/**
	 * Says an import from Notion finished when its dialog, which says so itself, is closed, as it is once the import
	 * goes on in the background, with its report a click away
	 */
	private tellImported(summary: ImportSummary): void {
		if (this.$isImportOpen.get()) {
			return;
		}
		const id = toasts.add({
			title: 'Imported from Notion',
			description: importedCounts(summary),
			type: 'success',
			actionProps: {
				children: 'Open report',
				onClick: () => {
					toasts.close(id);
					this.workspace.tabs.open(summary.report);
				}
			}
		});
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
			const pageKey = pageKeyOf(e);
			if (pageKey != null && this.runPageKey(pageKey)) {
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
		const forgetHistoryFocus = (): void => this.$historyFocus.set(NO_HISTORY_FOCUS);
		const unlistenPath = this.workspace.tabs.$path.listen(forgetHistoryFocus);
		const unlistenPeek = this.workspace.$peek.listen(forgetHistoryFocus);
		const unmountActivity = this.agentActivity.mount();
		const unmountImport = this.notionApi.mount();
		const unmountSetup = this.setup.mount();
		// Keys held for search end with it, so the next opening, by ⌘K or a click, starts empty
		const unlistenPalette = this.$isPaletteOpen.listen(({ value }) => {
			if (!value) {
				this.paletteKeys?.release();
				this.paletteKeys = null;
				this.paletteTyped = '';
			}
		});
		return () => {
			window.removeEventListener('keydown', onKeyDown);
			unlistenPalette();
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

	/** Expands or collapses the Versions sidebar's History, kept on this device */
	setPagesOpen(isOpen: boolean): void {
		writeStored(PAGES_OPEN_KEY, String(isOpen));
		this.$isPagesOpen.set(isOpen);
	}

	setFavoritesOpen(isOpen: boolean): void {
		writeStored(FAVORITES_OPEN_KEY, String(isOpen));
		this.$isFavoritesOpen.set(isOpen);
	}

	setHistoryOpen(isOpen: boolean): void {
		writeStored(HISTORY_OPEN_KEY, String(isOpen));
		this.$isHistoryOpen.set(isOpen);
	}

	/** While the edge between Changes and History is dragged; `isDone` keeps the height once it is let go */
	resizeChanges(height: number, isDone: boolean): void {
		this.$changesHeight.set(Math.round(height));
		if (isDone) {
			writeStored(CHANGES_HEIGHT_KEY, String(Math.round(height)));
		}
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
					const isOpening = !this.$isPaletteOpen.get();
					// Typed on at once, as a person does, the keys wait for the field instead of reaching the page
					this.paletteKeys?.release();
					this.paletteKeys = isOpening ? new KeyHold() : null;
					this.paletteTyped = '';
					this.$isPaletteOpen.set(isOpening);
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

	/**
	 * The text typed since ⌘K opened search, for its field as it shows, which stops holding keys; the same text until
	 * the next ⌘K, since a render may ask twice. Enter isn't text there.
	 */
	takePaletteKeys(): string {
		if (this.paletteKeys != null) {
			this.paletteTyped = this.paletteKeys.release().replaceAll('\n', '');
			this.paletteKeys = null;
		}
		return this.paletteTyped;
	}

	/**
	 * Runs a page shortcut, see `PAGE_KEYS`, on the page that has the keys: the peek's while it has them, else the
	 * tab's. Answers whether the key was taken.
	 */
	private runPageKey(key: TPageKey): boolean {
		if (key === 'search') {
			this.run('search');
			return true;
		}
		const peek = this.workspace.$peek.get();
		const path =
			this.panelTarget() === 'peek' && peek != null ? peek.path : this.workspace.tabs.$path.get();
		if (path == null || !this.isPageTab()) {
			return false;
		}
		if (key === 'parent') {
			const ancestors = pageAncestors(path, this.workspace.$tree.get(), (p) =>
				this.workspace.exists(p)
			);
			const parent = [...ancestors].reverse().find((ancestor) => ancestor.target != null)?.target;
			if (parent != null) {
				this.workspace.tabs.open(parent);
			}
			return true;
		}
		if (key === 'moveTo') {
			this.$movingPath.set(path);
			return true;
		}
		this.$renamingPath.set(path);
		// No sidebar row showed to take it, such as with the sidebar closed: the title takes the keys instead
		requestAnimationFrame(() => {
			if (this.$renamingPath.get() !== path) {
				return;
			}
			this.$renamingPath.set(null);
			const scope = this.panelTarget() === 'peek' ? '[data-peek] ' : '';
			const title = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
				`${scope}[aria-label="Page title"]`
			);
			title?.focus();
			title?.select();
		});
		return true;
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
	 * Opens or closes a page panel on the view it showed last: the peeked page's, inside the peek, while the peek has
	 * the keys or is a center peek, otherwise the tab's page's. Neither closes the peek: where the window has no room
	 * for a panel beside its page, it opens over the page's right edge.
	 */
	togglePagePanel(target: TPanelTarget = this.panelTarget()): void {
		if (target === 'peek') {
			this.setPeekPanel({ isOpen: !this.$peekPanel.get().isOpen });
			return;
		}
		if (this.isPageTab()) {
			this.setPagePanel({ isOpen: !this.$pagePanel.get().isOpen });
		}
	}

	/** Opens a page panel on Info or Contents, the one `togglePagePanel` would */
	showPagePanel(view: TPagePanelView, target: TPanelTarget = this.panelTarget()): void {
		if (target === 'peek') {
			this.setPeekPanel({ isOpen: true, view });
		} else {
			this.setPagePanel({ isOpen: true, view });
		}
	}

	hidePagePanel(target: TPanelTarget = 'page'): void {
		if (target === 'peek') {
			this.setPeekPanel({ isOpen: false });
		} else {
			this.setPagePanel({ isOpen: false });
		}
	}

	/** While the panel's edge is dragged; `savePagePanelWidth` keeps the width once it is let go */
	resizePagePanel(width: number): void {
		this.$pagePanel.set({ ...this.$pagePanel.get(), width: clampPanelWidth(width) });
	}

	savePagePanelWidth(): void {
		this.setPagePanel({});
	}

	/**
	 * A page's history, from "Edited …" in a top bar and Version history in a page's menu: its panel on Info with its
	 * History in view and the newest row selected, the peek's for the peeked page. A database has no panel, so its
	 * newest edit opens in the Versions tab.
	 */
	openPageHistory(path: string): void {
		if (!path.endsWith('.md')) {
			void openLatestEdit(this.workspace, path);
			return;
		}
		const target: TPanelTarget = this.workspace.$peek.get()?.path === path ? 'peek' : 'page';
		this.showPagePanel('info', target);
		this.$historyFocus.set(({ count }) => ({ target, count: count + 1 }));
	}

	/** The peek while one is open and has the keys, or covers the page as a center peek; else the tab's page */
	private panelTarget(): TPanelTarget {
		const peek = this.workspace.$peek.get();
		if (peek == null) {
			return 'page';
		}
		const hasKeys = document.activeElement?.closest('[data-peek]') != null;
		return peek.mode === 'center_peek' || hasKeys ? 'peek' : 'page';
	}

	private setPeekPanel(change: Partial<Omit<TPagePanel, 'width'>>): void {
		const next = { ...this.$peekPanel.get(), ...change };
		if (!next.isOpen && this.$historyFocus.get().target === 'peek') {
			this.$historyFocus.set(NO_HISTORY_FOCUS);
		}
		this.$peekPanel.set(next);
	}

	/** Whether the current tab shows a page, the only kind of tab with a page panel */
	isPageTab(): boolean {
		return this.workspace.tabs.$path.get()?.endsWith('.md') === true;
	}

	private setPagePanel(change: Partial<TPagePanel>): void {
		const next = { ...this.$pagePanel.get(), ...change };
		if (!next.isOpen && this.$historyFocus.get().target === 'page') {
			this.$historyFocus.set(NO_HISTORY_FOCUS);
		}
		try {
			localStorage.setItem(PAGE_PANEL_KEY, JSON.stringify(next));
		} catch {
			// Storage can be full or blocked; the panel then stays as it is until the window closes
		}
		this.$pagePanel.set(next);
	}
}

/** The tab's page's panel, or the peeked page's inside the peek */
export type TPanelTarget = 'page' | 'peek';

/** A request to show a page's history in a panel, counted so each one scrolls and selects anew */
export interface THistoryFocus {
	target: TPanelTarget;
	count: number;
}

const NO_HISTORY_FOCUS: THistoryFocus = { target: 'page', count: 0 };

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

/** Whether the focused element takes a shortcut's command itself, canceling the event `type` sent to it */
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

function readHeight(key: string): number | null {
	const stored = Number(readStored(key));
	return Number.isFinite(stored) && stored > 0 ? stored : null;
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
