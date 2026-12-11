import { createState } from 'feature-state';
import { toasts } from '@/components';
import {
	deviceRecord,
	isFiniteNumber,
	isListOf,
	isNative,
	isNullOr,
	isString,
	setMenuState,
	type ImportSummary
} from '@/environment';
import { blurActive, isTypingTarget } from '@/lib';
import { $textPlaces, textPlace, toggleTextMode } from '../page';
import { toggleShownReviewMode } from '../source-control';
import {
	pageAncestors,
	type TSettingsSection,
	type TTabMode,
	type TTabs,
	type TVersionMade,
	type WorkspaceCx
} from '../workspace';
import { AgentActivityCx } from './agents/AgentActivityCx';
import { importedCounts } from './import/import-notion';
import { NotionApiImportCx } from './import/NotionApiImportCx';
import { pageKeyOf, type TPageKey } from './page-menu/page-keys';
import { PagePanelCx } from './PagePanelCx';
import { settingsEntry } from './settings/settings-entries';
import { isKiokuSection } from './settings/settings-sections';
import { SetupCx } from './setup/SetupCx';
import type { TShellCommand } from './shortcuts';
import { sectionFold } from './sidebar/section-fold';
import type { WindowCx } from './window/WindowCx';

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
 * The window frame around a workspace: sidebar, tabs, and the shortcuts and menu items that drive them. The window's
 * own places, Home and Kioku settings, and ⌘K are `WindowCx`'s.
 */
export class ShellCx {
	/** Which sections of the sidebar are open: Versions' Changes and History, and Pages' Favorites and Pages */
	readonly sections = {
		changes: sectionFold('changes-open'),
		history: sectionFold('history-open'),
		favorites: sectionFold('favorites-open'),
		pages: sectionFold('pages-open')
	};
	/**
	 * The most the Versions sidebar's Changes takes above History while both are expanded, dragged on the edge between
	 * them and kept per device; `null` for about half the sidebar
	 */
	readonly $changesHeight = createState<number | null>(CHANGES_HEIGHT.read());
	readonly $isConnectOpen = createState(false);
	/** Whether Discard all's confirm shows, asked for from ⌘K */
	readonly $isDiscardOpen = createState(false);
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
	 * The sidebar's expanded rows by key, `f:` and the path in Favorites and the path under Pages, kept per workspace
	 * on this device, so a reload opens them again
	 */
	readonly $expanded: ReturnType<typeof createState<string[]>>;

	/** The page panels of the tab and the peek */
	readonly pagePanel: PagePanelCx;
	/** An import through Notion's API, which runs on while its dialog is closed */
	readonly notionApi: NotionApiImportCx;
	/** Agents' bursts of writes, for the sidebar's background-work line */
	readonly agentActivity: AgentActivityCx;
	/** The "Finish setting up" row's steps and whether it was put away */
	readonly setup: SetupCx;

	/** The window around the workspace: Home, Kioku settings and ⌘K */
	readonly window: WindowCx;
	private readonly workspace: WorkspaceCx;
	/** Closes the workspace for Home, the File menu's Close Workspace and ⌘K's */
	private readonly closeWorkspace: () => void;

	constructor(workspace: WorkspaceCx, window: WindowCx, closeWorkspace: () => void) {
		this.workspace = workspace;
		this.window = window;
		this.closeWorkspace = closeWorkspace;
		this.$expanded = createState(SIDEBAR_EXPANDED.at(workspace.info.path).read());
		this.pagePanel = new PagePanelCx(workspace);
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
			}
		};
		window.addEventListener('keydown', onKeyDown);
		// The menu's commands and their keys come through the window, which runs its own, ⌘K, ⌘, and the strip's, and
		// hands the rest to the workspace
		const unlistenMenu = this.window.attach({
			run: (command) => this.run(command),
			tabs: this.workspace.tabs
		});
		const unfollowMenu = isNative ? this.followMenu() : null;
		// A request to show a page's history is for the panel showing then, not for one that shows later
		const forgetHistory = (): void => this.pagePanel.forgetHistory();
		const unlistenPath = this.workspace.tabs.$path.listen(forgetHistory);
		const unlistenPeek = this.workspace.$peek.listen(forgetHistory);
		// Whatever moves the workspace's tabs, a tab selected, opened or closed, a page opened or a mode shown, shows them
		// in place of Home or Kioku settings; a page renamed elsewhere doesn't
		let shown = tabsShown(this.workspace.tabs.$tabs.get());
		const unlistenTabs = this.workspace.tabs.$tabs.listen(({ value }) => {
			const next = tabsShown(value);
			if (next !== shown) {
				shown = next;
				this.window.showWorkspace();
			}
		});
		const unmountActivity = this.agentActivity.mount();
		const unmountImport = this.notionApi.mount();
		const unmountSetup = this.setup.mount();
		return () => {
			window.removeEventListener('keydown', onKeyDown);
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
		this.window.sidebar.open();
		this.workspace.tabs.openMode(mode);
	}

	/** Shows Versions with its Changes expanded, as ⇧⌘G and a line about changes do */
	showChanges(): void {
		this.showMode('versions');
		this.sections.changes.set(true);
	}

	/** While the edge between Changes and History is dragged; `isDone` keeps the height once it is let go */
	resizeChanges(height: number, isDone: boolean): void {
		this.$changesHeight.set(Math.round(height));
		if (isDone) {
			CHANGES_HEIGHT.write(Math.round(height));
		}
	}

	/**
	 * Opens the workspace's settings at `section`, such as Versions and backup from the workspace menu's Back up, with
	 * the row of setting `focus` in view and highlighted for a moment, as ⌘K does for a setting it found
	 */
	openSettings(section: TSettingsSection, at?: { focus?: string }): void {
		this.window.sidebar.open();
		this.workspace.tabs.openSettings(section, at);
	}

	/**
	 * Goes to the setting `id`, an entry of `SETTINGS_ENTRIES`, in the place of its scope: Kioku settings for the
	 * app's, Workspace settings, the sidebar's mode, for the workspace's, with its row in view and highlighted
	 */
	openSetting(id: string): void {
		const entry = settingsEntry(id);
		if (entry == null) {
			return;
		}
		if (isKiokuSection(entry.section)) {
			this.window.openSettings(entry.section, { focus: id });
		} else {
			this.openSettings(entry.section, { focus: id });
		}
	}

	run(command: TShellCommand): void {
		const { tabs } = this.workspace;
		switch (command) {
			case 'show_changes':
				this.showChanges();
				break;
			case 'toggle_page_panel':
				this.pagePanel.toggle();
				break;
			// Page or Markdown, in a page or database tab the text mode of what is in front and in a review the review's tabs
			case 'toggle_text_mode':
				if (this.isPageTab()) {
					toggleTextMode(this.tabTextPlace());
				} else if (!this.isDatabaseTab()) {
					toggleShownReviewMode();
				} else if (!this.workspace.tree.$isReadOnly.get()) {
					toggleTextMode(this.tabTextPlace());
				}
				break;
			// The window's own, which it runs before it hands a command here; asked for directly, it runs them still
			case 'search':
			case 'open_settings':
			case 'show_shortcuts':
			case 'toggle_sidebar':
			case 'close_tab':
			case 'next_tab':
			case 'previous_tab':
				this.window.run(command);
				break;
			case 'new_page':
				if (!this.workspace.tree.$isReadOnly.get()) {
					void this.workspace.maker.createPage('');
				}
				break;
			case 'save_version':
				void this.workspace.versions.save().then(tellSaved);
				break;
			case 'new_tab':
				tabs.openEmpty();
				break;
			// The page shown finds in its text, see `PageView`, which takes ⌘F before the menu does
			case 'find':
				break;
			case 'close_workspace':
				this.closeWorkspace();
				break;
			case 'reopen_closed_tab':
				tabs.reopenClosed();
				break;
			case 'back':
				tabs.back();
				break;
			case 'forward':
				tabs.forward();
				break;
			default:
				// ⌘1 to ⌘9 walk the window's strip
				this.window.run(command);
		}
	}

	/**
	 * Runs a page shortcut, see `PAGE_KEYS`, on the page that has the keys: the peek's while it has them, else the
	 * tab's. Answers whether the key was taken.
	 */
	private runPageKey(key: TPageKey): boolean {
		// ⌘P is the window's search, see `WindowCx`
		if (key === 'search') {
			return false;
		}
		const peek = this.workspace.$peek.get();
		const isPeekInFront = this.pagePanel.frontPane() === 'peek';
		const path = isPeekInFront && peek != null ? peek.path : this.workspace.tabs.$path.get();
		if (path == null || !this.isPageTab()) {
			return false;
		}
		if (key === 'parent') {
			const ancestors = pageAncestors(path, this.workspace.tree);
			const parent = [...ancestors].reverse().find((ancestor) => ancestor.target != null)?.target;
			if (parent != null) {
				// As the window's commands that leave a page do, see `WindowCx.run`
				blurActive();
				this.workspace.tabs.open(parent);
			}
			return true;
		}
		// Both change the page's files
		if (this.workspace.tree.$isReadOnly.get()) {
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
			const scope = this.pagePanel.frontPane() === 'peek' ? '[data-peek] ' : '';
			const title = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
				`${scope}[aria-label="Page title"]`
			);
			title?.focus();
			title?.select();
		});
		return true;
	}

	/** Whether the window shows a place above the workspace, Home or Kioku settings, rather than its tabs */
	isAway(): boolean {
		return this.window.$place.get() !== 'workspace';
	}

	/** Opens Trash beside the sidebar's foot, which shows in every mode, searching for `query` */
	openTrash(query = ''): void {
		this.window.sidebar.open();
		this.$trashQuery.set(query);
		this.$isTrashOpen.set(true);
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

	/**
	 * Tells the app menu what the window shows whenever that changes, so View's toggles say Show or Hide and Find is on
	 * where the tab's page can find, see `menu.rs`. The pane with the keys, whose panel Page Info shows or hides,
	 * follows focus.
	 */
	private followMenu(): () => void {
		let sent = '';
		const send = (): void => {
			const isHome = this.isAway();
			const tab = this.workspace.tabs.$current.get();
			const isPage = !isHome && tab.path != null && this.isPageTab();
			const isDatabase = !isHome && this.isDatabaseTab();
			const isTextMode = (isPage || isDatabase) && $textPlaces.get().has(this.tabTextPlace());
			const state = {
				isSidebarShown: this.window.sidebar.$isOpen.get(),
				isPagePanelShown: !isHome && this.pagePanel.isShown(this.pagePanel.frontPane()),
				isTextMode,
				isDatabase,
				canFind: isPage && !isTextMode
			};
			const next = JSON.stringify(state);
			if (next !== sent) {
				sent = next;
				setMenuState(state);
			}
		};
		send();
		const stops = [
			this.window.sidebar.$isOpen.listen(send),
			this.window.$place.listen(send),
			this.pagePanel.$state.listen(send),
			this.workspace.$peek.listen(send),
			this.workspace.tabs.$tabs.listen(send),
			$textPlaces.listen(send)
		];
		window.addEventListener('focusin', send);
		return () => {
			for (const stop of stops) {
				stop();
			}
			window.removeEventListener('focusin', send);
		};
	}

	/** Whether the current tab shows a page, the only kind of tab with page shortcuts */
	isPageTab(): boolean {
		return this.workspace.tree.isPage(this.workspace.tabs.$path.get());
	}

	private isDatabaseTab(): boolean {
		const path = this.workspace.tabs.$path.get();
		return path != null && this.workspace.tree.$databases.get().has(path);
	}

	// Where the page or database of the current tab has its text mode
	private tabTextPlace(): string {
		const tab = this.workspace.tabs.$current.get();
		return textPlace(tab.id, this.workspace.paths.pageKey(tab.path ?? ''));
	}
}

/** What the tabs show, as far as Home cares: which tab is current, on which place, among how many */
function tabsShown(tabs: TTabs): string {
	const current = tabs.list.find((tab) => tab.id === tabs.currentId);
	return `${tabs.currentId}\n${current?.path ?? ''}\n${tabs.list.length}`;
}

// Rows kept expanded per workspace; the oldest are forgotten first
const EXPANDED_LIMIT = 500;

/** ⌘S's sign that it saved, wherever it was pressed, since Changes, where the files go, is mostly not shown */
function tellSaved(made: TVersionMade): void {
	if (made === 'saved') {
		toasts.add({ title: 'Saved a version', type: 'success' });
	} else if (made === 'nothing') {
		toasts.add({ title: 'No changes since the last version' });
	}
}
