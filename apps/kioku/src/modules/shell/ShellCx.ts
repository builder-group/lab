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
	setMenuState,
	type ImportSummary
} from '@/environment';
import { isTypingTarget } from '@/lib';
import { LINK_KEY_EVENT } from '../editor';
import { $markdownPlaces, markdownPlace, toggleMarkdownMode, type TPagePanelView } from '../page';
import { toggleShownReviewMode } from '../source-control';
import {
	KeyHold,
	pageAncestors,
	type TSettingsSection,
	type TTabMode,
	type TTabs,
	type WorkspaceCx
} from '../workspace';
import { AgentActivityCx } from './agents/AgentActivityCx';
import { importedCounts } from './import/import-notion';
import { NotionApiImportCx } from './import/NotionApiImportCx';
import { pageKeyOf, type TPageKey } from './page-menu/page-keys';
import { SetupCx } from './setup/SetupCx';
import { menuCommandOf, otherCommandOf, type TShellCommand } from './shortcuts';
import { sidebarGivesWay, type TPanelPane } from './side-placement';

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
	/** Whether the Pages mode's Pages and Favorites sections show their rows, folded from their headings and kept per device */
	readonly $isPagesOpen = createState(PAGES_OPEN.read());
	readonly $isFavoritesOpen = createState(FAVORITES_OPEN.read());
	/**
	 * The most the Versions sidebar's Changes takes above History while both are expanded, dragged on the edge between
	 * them and kept per device; `null` for about half the sidebar
	 */
	readonly $changesHeight = createState<number | null>(CHANGES_HEIGHT.read());
	/**
	 * Whether Home shows in place of the workspace, the place above workspaces, see `showHome`. Not kept, so the app opens
	 * on the pages.
	 */
	readonly $isHomeShown = createState(false);
	readonly $isPaletteOpen = createState(false);
	readonly $isConnectOpen = createState(false);
	readonly $isImportOpen = createState(false);
	/** Trash, the popover beside the sidebar's foot, opened from the workspace menu and ⌘K */
	readonly $isTrashOpen = createState(false);
	/** What Trash's search starts with as it opens, such as ⌘K's query from its "Search deleted pages" */
	readonly $trashQuery = createState('');
	/**
	 * The page ⌘⇧R renames: its sidebar row takes it and renames in place, or else its title gets the keys with its
	 * text selected, see `runPageKey`
	 */
	readonly $renamingPath = createState<string | null>(null);
	/**
	 * The page panel of each page pane, the tab's and the peek's: whether each is open, and the view and width they
	 * share, the person's preference rather than a page's; kept per device. Where each shows is `showsPanel`'s.
	 */
	readonly $pagePanel = createState<TPagePanel>(readPagePanel());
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
	/** The "Finish setting up" row's steps and whether it was put away */
	readonly setup: SetupCx;

	private readonly workspace: WorkspaceCx;
	/** Closes the workspace for Home, the File menu's Close Workspace and ⌘K's */
	private readonly closeWorkspace: () => void;
	/** What the side peek takes of the window, `null` while none shows, see `setPeekRoom` */
	private peekRoom: number | null = null;
	/** Whether the window or the side peek needs the sidebar's room, as `fitSidebar` last answered */
	private needsRoom = false;
	/** Whether the sidebar is collapsed for the room, rather than by the person, so it comes back once there is room */
	private isSidebarCollapsedForRoom = false;
	/** Keys typed after ⌘K opened search, before its field shows to take them */
	private paletteKeys: KeyHold | null = null;
	private paletteTyped = '';

	constructor(workspace: WorkspaceCx, closeWorkspace: () => void) {
		this.workspace = workspace;
		this.closeWorkspace = closeWorkspace;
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
		// Before the hidden workspace's own Escape, such as a floating bar's, which would leave it changed underneath
		const onHomeKeyDown = (e: KeyboardEvent): void => {
			if (this.leaveHome(e)) {
				e.preventDefault();
			}
		};
		window.addEventListener('keydown', onHomeKeyDown, { capture: true });
		// The sidebar gives way in a window too narrow for it, and comes back as the window widens
		const fit = (): void => this.fitSidebar();
		fit();
		window.addEventListener('resize', fit);
		const unlistenMenu = onAppMenu((command) => this.run(command));
		const unfollowMenu = isNative ? this.followMenu() : null;
		// A request to show a page's history is for the panel showing then, not for one that shows later
		const forgetHistoryFocus = (): void => this.$historyFocus.set(NO_HISTORY_FOCUS);
		const unlistenPath = this.workspace.tabs.$path.listen(forgetHistoryFocus);
		const unlistenPeek = this.workspace.$peek.listen(forgetHistoryFocus);
		// Whatever moves the tabs, a tab selected, opened or closed, a page opened or a mode shown, leaves Home for them; a
		// page renamed elsewhere doesn't
		let shown = tabsShown(this.workspace.tabs.$tabs.get());
		const unlistenTabs = this.workspace.tabs.$tabs.listen(({ value }) => {
			const next = tabsShown(value);
			if (next !== shown) {
				shown = next;
				this.hideHome();
			}
		});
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
			window.removeEventListener('keydown', onHomeKeyDown, { capture: true });
			window.removeEventListener('resize', fit);
			unlistenPalette();
			unlistenMenu();
			unfollowMenu?.();
			unlistenPath();
			unlistenPeek();
			unlistenTabs();
			unmountActivity();
			unmountImport();
			unmountSetup();
		};
	}

	/**
	 * Escape on Home goes back to the workspace, as ⌘[ and Back do, unless what has the keys takes Escape itself: a menu,
	 * a dialog such as ⌘K, a list or a text field. Answers whether the key was taken.
	 */
	private leaveHome(e: KeyboardEvent): boolean {
		if (e.key !== 'Escape' || !this.$isHomeShown.get() || hasEscapeOfItsOwn(e.target)) {
			return false;
		}
		this.hideHome();
		return true;
	}

	/**
	 * ⌘Z and ⌘⇧Z on data, as in Notion: a cell, a card's move, a property or a view, while no text field has the
	 * keys, since the page editor and fields keep their own undo. Answers whether the key was taken.
	 */
	private undoData(e: KeyboardEvent): boolean {
		if (!e.metaKey || e.altKey || e.ctrlKey || e.code !== 'KeyZ' || isTypingTarget(e.target)) {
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
	 * Shows a mode in the sidebar and its tab, opening the sidebar when it is closed: Pages goes back to the pages and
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
	 * and highlighted for a moment, as ⌘K does for a setting it found, or at `part` of the section, such as a category of
	 * Components
	 */
	openSettings(section: TSettingsSection, at?: { focus?: string; part?: string }): void {
		this.openSidebar();
		this.workspace.tabs.openSettings(section, at);
	}

	run(command: TShellCommand): void {
		const { tabs } = this.workspace;
		switch (command) {
			// On Home the sidebar is the workspace's, so showing it goes back to the pages with it
			case 'toggle_sidebar':
				if (this.$isHomeShown.get()) {
					this.hideHome();
					this.openSidebar();
				} else {
					this.toggleSidebar();
				}
				break;
			case 'show_changes':
				this.showChanges();
				break;
			case 'toggle_page_panel':
				this.togglePagePanel();
				break;
			// Page or Markdown, in a page tab the Markdown mode of the page in front and in a review the review's tabs
			case 'toggle_markdown_mode':
				if (this.isPageTab()) {
					const tab = tabs.$current.get();
					if (tab.path != null) {
						toggleMarkdownMode(markdownPlace(tab.id, this.workspace.paths.pageKey(tab.path)));
					}
				} else {
					toggleShownReviewMode();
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
			// The page shown finds in its text, see `PageView`, which takes ⌘F before the menu does
			case 'find':
				break;
			case 'show_shortcuts':
				this.openSettings('shortcuts');
				break;
			case 'close_workspace':
				this.closeWorkspace();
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
			// On Home, back is the workspace, and there is nothing to go forward to
			case 'back':
				if (this.$isHomeShown.get()) {
					this.hideHome();
				} else {
					tabs.back();
				}
				break;
			case 'forward':
				if (!this.$isHomeShown.get()) {
					tabs.forward();
				}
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
			this.workspace.$movingPath.set(path);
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

	/** Shows Home, the place above workspaces, over the workspace, which stays as it is underneath */
	showHome(): void {
		this.$isHomeShown.set(true);
	}

	/** Goes back from Home to the workspace's current tab */
	hideHome(): void {
		this.$isHomeShown.set(false);
	}

	openSidebar(): void {
		if (!this.$isSidebarOpen.get()) {
			this.toggleSidebar();
		}
	}

	/**
	 * Shows or hides the sidebar for the person, which is theirs from then on, also while the window or the side peek
	 * needs its room, until the window crosses that line again, see `fitSidebar`
	 */
	toggleSidebar(): void {
		const next = !this.$isSidebarOpen.get();
		this.isSidebarCollapsedForRoom = false;
		SIDEBAR_OPEN.write(next);
		this.$isSidebarOpen.set(next);
	}

	/** Tells the shell what the side peek takes of the window, `null` while none shows, for `fitSidebar` */
	setPeekRoom(peek: number | null): void {
		this.peekRoom = peek;
		this.fitSidebar();
	}

	/**
	 * Collapses the sidebar while the window is too narrow for it beside a readable page, or beside the page and the
	 * side peek, by `sidebarGivesWay`, as Notion's does, and brings it back once there is room again, only if it
	 * collapsed it. It acts only as the answer changes, when the window, the peek or a resize of the sidebar crosses the
	 * line, so the person's own choice in between stands: a sidebar they collapsed stays collapsed, and one they showed
	 * in a narrow window stays until the window narrows past the line anew. Kept off the device, so the sidebar opens as
	 * the person left it.
	 */
	private fitSidebar(): void {
		const needsRoom = sidebarGivesWay(window.innerWidth, {
			sidebar: this.$sidebarWidth.get(),
			peek: this.peekRoom
		});
		if (needsRoom === this.needsRoom) {
			return;
		}
		this.needsRoom = needsRoom;
		if (needsRoom && this.$isSidebarOpen.get()) {
			this.isSidebarCollapsedForRoom = true;
			this.$isSidebarOpen.set(false);
		} else if (!needsRoom && this.isSidebarCollapsedForRoom) {
			this.isSidebarCollapsedForRoom = false;
			this.$isSidebarOpen.set(true);
		}
	}

	/** Opens Trash beside the sidebar's foot, which shows in every mode, searching for `query` */
	openTrash(query = ''): void {
		this.openSidebar();
		this.$trashQuery.set(query);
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

	/** Ends a resize of the sidebar: its width is kept, and a sidebar now too wide for the window gives way */
	saveSidebarWidth(): void {
		this.$isSidebarResizing.set(false);
		SAVED_SIDEBAR_WIDTH.write(this.$sidebarWidth.get());
		this.fitSidebar();
	}

	/**
	 * Opens or closes the page panel of `pane`, by default the one with the keys, on the view it showed last: each
	 * header's Page info is its own pane's. One that doesn't show opens, as `showPagePanel` does.
	 */
	togglePagePanel(pane: TPanelPane = this.panelPane()): void {
		if (this.showsPanel(pane)) {
			this.hidePagePanel(pane);
		} else {
			this.showPagePanel(this.$pagePanel.get().view, pane);
		}
	}

	/**
	 * Shows the page panel of `pane`, by default the one with the keys, on Info or Contents. The tab's takes its place
	 * back from a side peek, which closes, see `showsPanel`.
	 */
	showPagePanel(view: TPagePanelView, pane: TPanelPane = this.panelPane()): void {
		if (!this.hasPanelIn(pane)) {
			return;
		}
		if (pane === 'tab' && this.workspace.$peek.get()?.mode === 'side_peek') {
			this.workspace.peek(null);
		}
		this.setPagePanel({ open: { ...this.$pagePanel.get().open, [pane]: true }, view });
	}

	/** Closes the page panel of `pane`, by default the one with the keys */
	hidePagePanel(pane: TPanelPane = this.panelPane()): void {
		this.$historyFocus.set(NO_HISTORY_FOCUS);
		this.setPagePanel({ open: { ...this.$pagePanel.get().open, [pane]: false } });
	}

	/**
	 * Whether the page panel of `pane` shows: while it is open, the peek's only while a peek is, and the tab's not while
	 * a side peek is, which takes its place, as Notion's page has one column on its right, so the tab's page is never
	 * squeezed between the two. The tab's stays open meanwhile and shows again as the peek closes.
	 */
	showsPanel(pane: TPanelPane): boolean {
		const isOpen = this.$pagePanel.get().open[pane];
		const peek = this.workspace.$peek.get();
		return isOpen && (pane === 'tab' ? peek?.mode !== 'side_peek' : peek != null);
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
	 * with its History in view and the newest row selected, in the pane showing `path`, the peek's, else the tab's, as
	 * `showPagePanel` shows it. Asked for a page neither shows, the peek closes and the tab's panel opens.
	 */
	openPageHistory(path: string): void {
		const peek = this.workspace.$peek.get();
		if (peek?.path === path) {
			this.showPagePanel('info', 'peek');
		} else {
			if (peek != null && this.workspace.tabs.$path.get() !== path) {
				this.workspace.peek(null);
			}
			this.showPagePanel('info', 'tab');
		}
		this.$historyFocus.set(({ count }) => ({ path, count: count + 1 }));
	}

	/** The pane with the keys, whose page panel a shortcut or the palette asks for */
	panelPane(): TPanelPane {
		return this.isPeekInFront() ? 'peek' : 'tab';
	}

	/** Whether `pane` shows a page to have a panel for: a peek's page, or the tab's page or database */
	private hasPanelIn(pane: TPanelPane): boolean {
		return pane === 'peek'
			? this.workspace.$peek.get() != null
			: hasPagePanel(this.workspace, this.workspace.tabs.$path.get());
	}

	/** Whether the peek has the keys or covers the page as a center peek, so page shortcuts act on its page */
	private isPeekInFront(): boolean {
		const peek = this.workspace.$peek.get();
		if (peek == null) {
			return false;
		}
		return peek.mode === 'center_peek' || document.activeElement?.closest('[data-peek]') != null;
	}

	/**
	 * Tells the app menu what the window shows whenever that changes, so View's toggles say Show or Hide and Find is on
	 * where the tab's page can find, see `menu.rs`. The pane with the keys, whose panel Page Info shows or hides,
	 * follows focus.
	 */
	private followMenu(): () => void {
		let sent = '';
		const send = (): void => {
			const isHome = this.$isHomeShown.get();
			const tab = this.workspace.tabs.$current.get();
			const isPage = !isHome && tab.path != null && this.isPageTab();
			const isMarkdownMode =
				isPage &&
				tab.path != null &&
				$markdownPlaces.get().has(markdownPlace(tab.id, this.workspace.paths.pageKey(tab.path)));
			const state = {
				isSidebarShown: !isHome && this.$isSidebarOpen.get(),
				isPagePanelShown: !isHome && this.showsPanel(this.panelPane()),
				isMarkdownMode,
				canFind: isPage && !isMarkdownMode
			};
			const next = JSON.stringify(state);
			if (next !== sent) {
				sent = next;
				setMenuState(state);
			}
		};
		send();
		const stops = [
			this.$isSidebarOpen.listen(send),
			this.$isHomeShown.listen(send),
			this.$pagePanel.listen(send),
			this.workspace.$peek.listen(send),
			this.workspace.tabs.$tabs.listen(send),
			$markdownPlaces.listen(send)
		];
		window.addEventListener('focusin', send);
		return () => {
			for (const stop of stops) {
				stop();
			}
			window.removeEventListener('focusin', send);
		};
	}

	/** Whether the current tab shows a page, the only kind of tab with Markdown mode and page shortcuts */
	isPageTab(): boolean {
		return this.workspace.tree.isPage(this.workspace.tabs.$path.get());
	}

	private setPagePanel(change: Partial<TPagePanel>): void {
		const next = { ...this.$pagePanel.get(), ...change };
		PAGE_PANEL.write(next);
		this.$pagePanel.set(next);
	}
}

/** What the tabs show, as far as Home cares: which tab is current, on which place, among how many */
function tabsShown(tabs: TTabs): string {
	const current = tabs.list.find((tab) => tab.id === tabs.currentId);
	return `${tabs.currentId}\n${current?.path ?? ''}\n${tabs.list.length}`;
}

/** Whether `path` has a page panel: a page or a database, not a folder */
export function hasPagePanel(workspace: WorkspaceCx, path: string | null): boolean {
	return (
		path != null && (workspace.tree.isPage(path) || workspace.tree.entry(path)?.kind === 'database')
	);
}

/** A request to show a page's history in the panel, counted so each one scrolls and selects anew */
export interface THistoryFocus {
	path: string | null;
	count: number;
}

const NO_HISTORY_FOCUS: THistoryFocus = { path: null, count: 0 };

/**
 * Whether each pane's page panel is open, and the view and width they share, kept per device: the peek's open state
 * too, so a peek opens with its panel as the person left it, as the tab's does, from one record and one writer
 */
export interface TPagePanel {
	open: Record<TPanelPane, boolean>;
	view: TPagePanelView;
	width: number;
}

export const PAGE_PANEL_WIDTH = { min: 280, max: 440, initial: 320 } as const;

const PAGE_PANEL = deviceRecord<TPagePanel>({
	name: 'page-panel',
	version: 2,
	is: (value): value is TPagePanel =>
		isObject(value) &&
		isObject(value['open']) &&
		isBoolean(value['open']['tab']) &&
		isBoolean(value['open']['peek']) &&
		(value['view'] === 'info' || value['view'] === 'contents') &&
		isFiniteNumber(value['width']),
	fallback: { open: { tab: false, peek: false }, view: 'info', width: PAGE_PANEL_WIDTH.initial }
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

/** Whether `target` closes or clears with Escape itself: a menu, a dialog, a list or a text field */
function hasEscapeOfItsOwn(target: EventTarget | null): boolean {
	return (
		isTypingTarget(target) ||
		(target instanceof Element &&
			target.closest('[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]') !=
				null)
	);
}
