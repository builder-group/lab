import { createState } from 'feature-state';
import { toasts } from '@/components';
import {
	deviceRecord,
	isBoolean,
	isFiniteNumber,
	isListOf,
	isNative,
	isNullOr,
	isObject,
	isString,
	onAppMenu,
	type ImportSummary
} from '@/environment';
import { LINK_KEY_EVENT } from '../editor';
import { toggleMarkdownMode, type TPagePanelView } from '../page';
import {
	KeyHold,
	pageAncestors,
	type TSettingsSection,
	type TTabMode,
	type WorkspaceCx
} from '../workspace';
import { AgentActivityCx } from './agents/AgentActivityCx';
import { importedCounts } from './import/import-notion';
import { NotionApiImportCx } from './import/NotionApiImportCx';
import { pageKeyOf, type TPageKey } from './page-menu/page-keys';
import { SetupCx } from './setup/SetupCx';
import { menuCommandOf, otherCommandOf, type TShellCommand } from './shortcuts';
import { offersPanel, type TSidePlacement } from './side-placement';

export const SIDEBAR_WIDTH = { min: 224, max: 330, initial: 240 } as const;

const SIDEBAR_OPEN = deviceRecord({
	name: 'sidebar-open',
	version: 1,
	is: isBoolean,
	fallback: true
});
const SAVED_SIDEBAR_WIDTH = deviceRecord<number>({
	name: 'sidebar-width',
	version: 1,
	is: isFiniteNumber,
	fallback: SIDEBAR_WIDTH.initial
});
const CHANGES_OPEN = deviceRecord({
	name: 'changes-open',
	version: 1,
	is: isBoolean,
	fallback: true
});
const HISTORY_OPEN = deviceRecord({
	name: 'history-open',
	version: 1,
	is: isBoolean,
	fallback: true
});
const PAGES_OPEN = deviceRecord({ name: 'pages-open', version: 1, is: isBoolean, fallback: true });
const FAVORITES_OPEN = deviceRecord({
	name: 'favorites-open',
	version: 1,
	is: isBoolean,
	fallback: true
});
const CHANGES_HEIGHT = deviceRecord<number | null>({
	name: 'changes-height',
	version: 1,
	is: isNullOr((value): value is number => isFiniteNumber(value) && value > 0),
	fallback: null
});
// The sidebar's expanded rows, per workspace, the most recently opened last
const SIDEBAR_EXPANDED = deviceRecord<string[]>({
	name: 'sidebar-expanded',
	version: 1,
	is: isListOf(isString),
	fallback: []
});

/**
 * The window frame around a workspace: sidebar, tabs, command palette, and the shortcuts and menu items that
 * drive them
 */
export class ShellCx {
	readonly $isSidebarOpen = createState(SIDEBAR_OPEN.read());
	readonly $sidebarWidth = createState(clampWidth(SAVED_SIDEBAR_WIDTH.read()));
	/** While the sidebar's edge is dragged, so the frame follows it without easing */
	readonly $isSidebarResizing = createState(false);
	/** Whether the Versions sidebar's Changes section is expanded, kept per device */
	readonly $isChangesOpen = createState(CHANGES_OPEN.read());
	/** Whether the Versions sidebar's History section is expanded, kept per device */
	readonly $isHistoryOpen = createState(HISTORY_OPEN.read());
	/** Whether Home's Pages and Favorites sections show their rows, folded from their headings and kept per device */
	readonly $isPagesOpen = createState(PAGES_OPEN.read());
	readonly $isFavoritesOpen = createState(FAVORITES_OPEN.read());
	/**
	 * The most the Versions sidebar's Changes takes above History while both are expanded, dragged on the edge between
	 * them and kept per device; `null` for about half the sidebar
	 */
	readonly $changesHeight = createState<number | null>(CHANGES_HEIGHT.read());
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
	/**
	 * The page panel: open or closed, on which view and how wide, one state for every page and database, kept per
	 * device. It shows in the page in front: the peek's while one that offers it is open, else the tab's.
	 */
	readonly $pagePanel = createState<TPagePanel>(readPagePanel());
	/**
	 * Where the side peek sits, which the peek sets as the window's width changes: docked, it is a page pane that offers
	 * the page panel; floating, it offers none, see `offersPanel`
	 */
	readonly $peekPlacement = createState<TSidePlacement>('docked');
	/** Counts requests to show a page's history in its panel, and for which page, see `openPageHistory` */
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
		this.$expanded = createState(SIDEBAR_EXPANDED.at(workspace.info.path).read());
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
		CHANGES_OPEN.write(isOpen);
		this.$isChangesOpen.set(isOpen);
	}

	/** Expands or collapses the Versions sidebar's History, kept on this device */
	setPagesOpen(isOpen: boolean): void {
		PAGES_OPEN.write(isOpen);
		this.$isPagesOpen.set(isOpen);
	}

	setFavoritesOpen(isOpen: boolean): void {
		FAVORITES_OPEN.write(isOpen);
		this.$isFavoritesOpen.set(isOpen);
	}

	setHistoryOpen(isOpen: boolean): void {
		HISTORY_OPEN.write(isOpen);
		this.$isHistoryOpen.set(isOpen);
	}

	/** While the edge between Changes and History is dragged; `isDone` keeps the height once it is let go */
	resizeChanges(height: number, isDone: boolean): void {
		this.$changesHeight.set(Math.round(height));
		if (isDone) {
			CHANGES_HEIGHT.write(Math.round(height));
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
				void this.workspace.maker.createPage('');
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
		const path = this.isPeekInFront() && peek != null ? peek.path : this.workspace.tabs.$path.get();
		if (path == null || !this.isPageTab()) {
			return false;
		}
		if (key === 'parent') {
			const ancestors = pageAncestors(path, this.workspace.tree);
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
			const scope = this.isPeekInFront() ? '[data-peek] ' : '';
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
		SIDEBAR_OPEN.write(next);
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
		SIDEBAR_EXPANDED.at(this.workspace.info.path).write(next);
	}

	saveSidebarWidth(): void {
		this.$isSidebarResizing.set(false);
		SAVED_SIDEBAR_WIDTH.write(this.$sidebarWidth.get());
	}

	/**
	 * Opens or closes the page panel on the view it showed last, see `$pagePanel`, asked from the tab's pane or the
	 * peek's, by default the one with the keys. It shows for the page in front, the peek's while a peek offers it: where
	 * a pane has no room for the panel beside its page, it floats over the page. A peek that offers none, one that
	 * floats, gives way when the tab's page asks for its panel, as a request for that page's history closes it.
	 */
	togglePagePanel(from: TPanelPane = this.panelPane()): void {
		const room = this.makeRoomForPanel(from);
		if (room !== 'none') {
			this.setPagePanel({ isOpen: room === 'made' || !this.$pagePanel.get().isOpen });
		}
	}

	/** Opens the page panel on Info or Contents, from the pane with the keys, as `togglePagePanel` does */
	showPagePanel(view: TPagePanelView): void {
		if (this.makeRoomForPanel(this.panelPane()) !== 'none') {
			this.setPagePanel({ isOpen: true, view });
		}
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
	 * A page's or database's history, from "Edited …" in a top bar and Version history in its menu: the panel on Info
	 * with its History in view and the newest row selected. The panel shows the page in front, so asking for the tab's
	 * page while the peek shows another closes the peek, and asking from a peek that offers no panel opens its page in
	 * full, as its ↗ does.
	 */
	openPageHistory(path: string): void {
		const peek = this.workspace.$peek.get();
		if (peek != null && (peek.path !== path || !this.peekOffersPanel())) {
			this.workspace.peek(null);
			if (peek.path === path && this.workspace.tabs.$path.get() !== path) {
				this.workspace.tabs.open(path);
			}
		}
		this.setPagePanel({ isOpen: true, view: 'info' });
		this.$historyFocus.set(({ count }) => ({ path, count: count + 1 }));
	}

	/**
	 * Where the panel can show for a request from `from`: in the pane in front as it is, `shown`; in the tab's, once a
	 * peek that offers none has given way to it, `made`; or nowhere, `none`, such as from a floating peek or a folder
	 */
	private makeRoomForPanel(from: TPanelPane): 'shown' | 'made' | 'none' {
		const tabHasPanel = hasPagePanel(this.workspace, this.workspace.tabs.$path.get());
		if (this.workspace.$peek.get() == null) {
			return tabHasPanel ? 'shown' : 'none';
		}
		if (this.peekOffersPanel()) {
			return 'shown';
		}
		if (from === 'peek' || !tabHasPanel) {
			return 'none';
		}
		this.workspace.peek(null);
		return 'made';
	}

	/** Whether the peek showing is a page pane that offers the panel, see `offersPanel`; the center peek floats */
	private peekOffersPanel(): boolean {
		const peek = this.workspace.$peek.get();
		return (
			peek != null &&
			offersPanel(peek.mode === 'side_peek' ? this.$peekPlacement.get() : 'floating')
		);
	}

	/** The pane with the keys, whose page panel a shortcut or the palette asks for */
	private panelPane(): TPanelPane {
		return this.isPeekInFront() ? 'peek' : 'tab';
	}

	/** Whether the peek has the keys or covers the page as a center peek, so page shortcuts act on its page */
	private isPeekInFront(): boolean {
		const peek = this.workspace.$peek.get();
		if (peek == null) {
			return false;
		}
		return peek.mode === 'center_peek' || document.activeElement?.closest('[data-peek]') != null;
	}

	/** Whether the current tab shows a page, the only kind of tab with Markdown mode and page shortcuts */
	isPageTab(): boolean {
		return this.workspace.isPage(this.workspace.tabs.$path.get());
	}

	private setPagePanel(change: Partial<TPagePanel>): void {
		const next = { ...this.$pagePanel.get(), ...change };
		if (!next.isOpen) {
			this.$historyFocus.set(NO_HISTORY_FOCUS);
		}
		PAGE_PANEL.write(next);
		this.$pagePanel.set(next);
	}
}

/** Whether `path` has a page panel: a page or a database, not a folder */
export function hasPagePanel(workspace: WorkspaceCx, path: string | null): boolean {
	return (
		path != null && (workspace.isPage(path) || workspace.tree.entry(path)?.kind === 'database')
	);
}

/** A request to show a page's history in the panel, counted so each one scrolls and selects anew */
export interface THistoryFocus {
	path: string | null;
	count: number;
}

const NO_HISTORY_FOCUS: THistoryFocus = { path: null, count: 0 };

/** The page panes a request for the panel comes from: the tab's and the peek's */
export type TPanelPane = 'tab' | 'peek';

/** Whether the page panel is open, on which view and how wide, kept per device */
export interface TPagePanel {
	isOpen: boolean;
	view: TPagePanelView;
	width: number;
}

export const PAGE_PANEL_WIDTH = { min: 280, max: 440, initial: 320 } as const;

const PAGE_PANEL = deviceRecord<TPagePanel>({
	name: 'page-panel',
	version: 1,
	is: (value): value is TPagePanel =>
		isObject(value) &&
		isBoolean(value['isOpen']) &&
		(value['view'] === 'info' || value['view'] === 'contents') &&
		isFiniteNumber(value['width']),
	fallback: { isOpen: false, view: 'info', width: PAGE_PANEL_WIDTH.initial }
});

function readPagePanel(): TPagePanel {
	const panel = PAGE_PANEL.read();
	return { ...panel, width: clampPanelWidth(panel.width) };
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

// Rows kept expanded per workspace; the oldest are forgotten first
const EXPANDED_LIMIT = 500;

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
