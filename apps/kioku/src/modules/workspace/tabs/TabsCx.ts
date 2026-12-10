import { createComputed, createState } from 'feature-state';
import {
	deviceRecord,
	isListOf,
	isNullOr,
	isObject,
	isString,
	type TDeviceRecord
} from '@/environment';
import { movedPath } from '../PathFollower';
import type { TOpenTarget } from './open-target';
import { movedPeek, type TPeekTarget } from './peek';
import {
	isReviewPlace,
	parseReviewPlace,
	renameReviewPlace,
	reviewPlace,
	type TReviewTarget
} from './review-place';
import {
	isModePlace,
	modeOf,
	parseSettingsPart,
	parseSettingsPlace,
	settingsPlace,
	VERSIONS_PLACE,
	type TSettingsSection,
	type TTabMode
} from './tab-mode';

/**
 * The open tabs of a workspace, like Notion's: each shows a page, a database, a review or Settings, and has its own
 * back and forward history. The current tab's place is what the window shows, see `WorkspaceCx.$openPath`.
 *
 * Every tab has a mode, Pages, Versions or Settings, and the sidebar shows the current tab's. Versions and Settings
 * have one tab each, which their sidebar reuses and which isn't kept across a restart. See
 * docs/decisions/tabs-and-modes.md.
 */
export class TabsCx {
	readonly $tabs = createState<TTabs>(singleTab(null));
	readonly $current = createComputed(this.$tabs, currentTab);
	/** The current tab's mode, which the sidebar shows */
	readonly $mode = createComputed(this.$current, (tab) => modeOf(tab.path));
	/** The current tab's page, database or folder, `null` in an empty tab and in Versions and Settings */
	readonly $path = createComputed(this.$current, (tab) =>
		tab.path == null || isModePlace(tab.path) ? null : tab.path
	);
	readonly $review = createComputed(this.$current, (tab) => parseReviewPlace(tab.path));
	/** The section the current tab shows while it is Settings */
	readonly $settingsSection = createComputed(this.$current, (tab) => parseSettingsPlace(tab.path));
	/** The part of that section it shows, such as a category of Components */
	readonly $settingsPart = createComputed(this.$current, (tab) => parseSettingsPart(tab.path));
	/**
	 * The setting a link landed on, such as ⌘K's or an embed's Change in Settings, which Settings brings into view and
	 * highlights
	 */
	readonly $settingsFocus = createState<{ id: string; at: number } | null>(null);

	// Tabs closed by the person, the latest last, for Reopen Closed Tab
	private closed: TClosedTab[] = [];
	private readonly saved: TDeviceRecord<TTabs | null>;
	// The Pages tab current last, which leaving a mode goes back to
	private lastPagesId: string | null = null;
	// What each mode's tab showed last, so the mode opens on it again
	private lastPlace: Partial<Record<TTabMode, string>> = {};
	// How far each tab's pages were scrolled, by tab and path, in memory, so Back and Forward return to the place
	private readonly scrolls = new Map<string, number>();
	// The peeks the tabs' pages were left with, in memory, so each comes back with its page
	private peeks: TKeptPeek[] = [];
	// The tab and place Back or Forward went to last, until the view takes its scroll offset
	private returnedTo: { id: string; path: string } | null = null;

	/** `workspace` names the workspace whose tabs this device keeps */
	constructor(workspace: string) {
		this.saved = SAVED_TABS.at(workspace);
	}

	/**
	 * Restores the tabs saved for this workspace, leaving out pages that no longer exist. With none left, one tab
	 * shows `fallback`. Versions and Settings start afresh, so a restart opens on the pages.
	 */
	load(isPage: (path: string) => boolean, fallback: string | null): void {
		const exists = (place: string): boolean => !isModePlace(place) && isPage(place);
		const saved = this.saved.read();
		const list = (saved?.list ?? []).flatMap((tab) =>
			tab.path != null && !exists(tab.path) ? [] : [pruneHistory(withoutOpener(tab), exists)]
		);
		if (saved == null || !list.length) {
			this.commit(singleTab(fallback));
			return;
		}
		const currentId = list.some((tab) => tab.id === saved.currentId)
			? saved.currentId
			: (list[0]?.id ?? '');
		this.commit({ list, currentId });
	}

	mount(): () => void {
		const save = (tabs: TTabs): void => this.saved.write(this.toSave(tabs));
		save(this.$tabs.get());
		return this.$tabs.listen(({ value }) => save(value));
	}

	/**
	 * Shows `path` in the current tab, in a new tab, or in a new tab behind the current one. A place of Versions or
	 * Settings shows in that mode's tab, see `show`. From those tabs, a page opens in the Pages tab current last, or
	 * selects a tab already showing it, like VS Code's editors, so leaving a review never stacks a second tab of the
	 * same page.
	 */
	open(path: string, target: TOpenTarget = 'current-tab'): void {
		if (isModePlace(path)) {
			this.show(path);
			return;
		}
		if (target === 'current-tab') {
			const current = currentTab(this.$tabs.get());
			if (modeOf(current.path) === 'pages') {
				this.navigate(path);
				return;
			}
			const showing = this.$tabs.get().list.find((tab) => tab.path === path);
			const pagesTab = showing ?? this.pagesTab();
			if (pagesTab == null) {
				this.open(path, 'new-tab');
				return;
			}
			this.select(pagesTab.id);
			this.navigate(path);
			return;
		}
		const tab = newTab(path);
		this.update(({ list, currentId }) => ({
			list: [...list, tab],
			currentId: target === 'new-tab' ? tab.id : currentId
		}));
	}

	/** Shows a review in the Versions tab, like VS Code's diff editor, see `show` */
	openReview(review: TReviewTarget): void {
		this.show(reviewPlace(review));
	}

	/**
	 * Shows `section` in the Settings tab, see `show`: on `part` of it when given, such as a category of Components,
	 * with the row of setting `focus` in view and highlighted for a moment
	 */
	openSettings(section: TSettingsSection, at?: { focus?: string; part?: string }): void {
		this.show(settingsPlace(section, at?.part));
		if (at?.focus != null) {
			this.$settingsFocus.set({ id: at.focus, at: Date.now() });
		}
	}

	/**
	 * Shows a mode: Pages goes back to the pages, see `showPages`, and Versions and Settings select their tab, or open it on
	 * what it showed last. Choosing another mode leaves the current one, so its tab closes, as going to Pages does.
	 */
	openMode(mode: TTabMode): void {
		if (mode === 'pages') {
			this.showPages();
			return;
		}
		const left = currentTab(this.$tabs.get());
		const tab = this.$tabs.get().list.find((t) => modeOf(t.path) === mode);
		if (tab != null) {
			this.select(tab.id);
		} else {
			const fallback = mode === 'versions' ? VERSIONS_PLACE : settingsPlace('workspace');
			this.show(this.lastPlace[mode] ?? fallback);
		}
		const leftMode = modeOf(left.path);
		if (leftMode !== 'pages' && leftMode !== mode) {
			this.closeWhere((t) => t.id === left.id);
		}
	}

	/**
	 * Leaves Versions or Settings for the pages: the mode's tab closes and the Pages tab current last shows, or an empty
	 * tab in its place when no Pages tab is left
	 */
	showPages(): void {
		const current = currentTab(this.$tabs.get());
		if (modeOf(current.path) === 'pages') {
			return;
		}
		const pagesTab = this.pagesTab();
		if (pagesTab != null) {
			this.closeWhere((tab) => tab.id === current.id, { keepId: pagesTab.id });
			return;
		}
		const empty = newTab(null);
		this.remember([{ tab: current, index: this.indexOf(current.id) }]);
		this.update(({ list }) => ({
			list: list.map((tab) => (tab.id === current.id ? empty : tab)),
			currentId: empty.id
		}));
	}

	/**
	 * Shows Versions without a review, once the change the review showed is discarded, kept or in a version, so the
	 * mode stays open for the next one
	 */
	clearReview(): void {
		this.updateCurrent((tab) =>
			tab.path != null && isReviewPlace(tab.path) ? { ...tab, path: VERSIONS_PLACE } : tab
		);
	}

	/** Opens an empty tab after the others and shows it, like ⌘T in Notion */
	openEmpty(): void {
		const tab = newTab(null);
		this.update(({ list }) => ({ list: [...list, tab], currentId: tab.id }));
	}

	select(id: string): void {
		this.update((tabs) => (tabs.list.some((t) => t.id === id) ? { ...tabs, currentId: id } : tabs));
	}

	/** Selects a tab by its place, counting from 0. `-1` is the last tab. The window's strip walks them, see `WindowCx`. */
	selectAt(index: number): void {
		const { list } = this.$tabs.get();
		const tab = index < 0 ? list.at(-1) : list[index];
		if (tab != null) {
			this.select(tab.id);
		}
	}

	close(id: string): void {
		this.closeWhere((tab) => tab.id === id);
	}

	closeOthers(id: string): void {
		this.select(id);
		this.closeWhere((tab) => tab.id !== id);
	}

	closeToRight(id: string): void {
		const index = this.indexOf(id);
		if (index < 0) {
			return;
		}
		this.closeWhere((_tab, i) => i > index, { keepId: id });
	}

	/**
	 * Opens the tab closed last where it was, replacing a lone empty tab such as the one closing the last leaves. A
	 * Versions or Settings tab comes back as that mode's one tab.
	 */
	reopenClosed(): void {
		const closed = this.closed.pop();
		if (closed == null) {
			return;
		}
		if (closed.tab.path != null && isModePlace(closed.tab.path)) {
			this.show(closed.tab.path);
			return;
		}
		this.update(({ list }) => {
			const isLoneEmpty = list.length === 1 && list[0]?.path == null;
			const rest = isLoneEmpty ? [] : list;
			return { list: insertAt(rest, closed.index, closed.tab), currentId: closed.tab.id };
		});
	}

	/** A copy of the tab with its history, after it. Versions and Settings have one tab each, so theirs isn't copied. */
	duplicate(id: string): void {
		const { list } = this.$tabs.get();
		const index = this.indexOf(id);
		const tab = list[index];
		if (tab == null || isModePlace(tab.path)) {
			return;
		}
		const copy = { ...tab, id: crypto.randomUUID() };
		this.commit({ list: insertAt(list, index + 1, copy), currentId: copy.id });
	}

	/** Moves a tab to `index` among the tabs, for reordering by dragging */
	move(id: string, index: number): void {
		this.update((tabs) => {
			const tab = tabs.list.find((t) => t.id === id);
			if (tab == null) {
				return tabs;
			}
			return {
				...tabs,
				list: insertAt(
					tabs.list.filter((t) => t !== tab),
					index,
					tab
				)
			};
		});
	}

	/** Keeps how far the current tab's place is scrolled, for Back and Forward to return to, see `takeReturnScroll` */
	keepScroll(top: number): void {
		const tab = this.$current.get();
		if (tab.path != null) {
			this.scrolls.set(scrollKey(tab.id, tab.path), top);
			if (this.scrolls.size > SCROLLS_LIMIT) {
				this.scrolls.delete(this.scrolls.keys().next().value ?? '');
			}
		}
	}

	/**
	 * How far the current place was scrolled when it was left, once, when Back or Forward just went there, as Notion's
	 * do; `null` otherwise, such as for a page opened from a link, which starts at its top
	 */
	takeReturnScroll(): number | null {
		const tab = this.$current.get();
		const returned = this.returnedTo;
		this.returnedTo = null;
		if (returned == null || returned.id !== tab.id || returned.path !== tab.path) {
			return null;
		}
		return this.scrolls.get(scrollKey(tab.id, returned.path)) ?? null;
	}

	/** Keeps the peek the current place shows, `null` once the person closed it, see `keptPeek` */
	keepPeek(peek: TPeekTarget | null): void {
		const { id, path } = this.$current.get();
		if (path != null) {
			this.forgetPeek(id, path);
			this.peeks = peek == null ? this.peeks : [...this.peeks, { id, path, peek }];
		}
	}

	/**
	 * The peek the current place was left with, which belongs to it as it does in Notion's address: Back, Forward and
	 * coming back to the tab bring it back. A page opened anew, such as from a link, has none.
	 */
	keptPeek(): TPeekTarget | null {
		const { id, path } = this.$current.get();
		return this.peeks.find((kept) => kept.id === id && kept.path === path)?.peek ?? null;
	}

	back(): void {
		this.updateCurrent((tab) => {
			const previous = tab.back.at(-1);
			if (previous == null) {
				return tab;
			}
			this.returnedTo = { id: tab.id, path: previous };
			return {
				...tab,
				path: previous,
				back: tab.back.slice(0, -1),
				forward: tab.path == null ? tab.forward : [tab.path, ...tab.forward]
			};
		});
	}

	forward(): void {
		this.updateCurrent((tab) => {
			const next = tab.forward[0];
			if (next == null) {
				return tab;
			}
			this.returnedTo = { id: tab.id, path: next };
			return {
				...tab,
				path: next,
				back: tab.path == null ? tab.back : [...tab.back, tab.path],
				forward: tab.forward.slice(1)
			};
		});
	}

	/** Follows a renamed page or folder in every tab, its history and the closed tabs */
	followRename(from: string, to: string): void {
		const renamePath = (path: string): string => movedPath(path, [{ from, to }]);
		const rename = (place: string): string =>
			isReviewPlace(place) ? renameReviewPlace(place, renamePath) : renamePath(place);
		const renameTab = (tab: TTab): TTab => ({
			...tab,
			path: tab.path == null ? null : rename(tab.path),
			back: tab.back.map(rename),
			forward: tab.forward.map(rename)
		});
		this.peeks = this.peeks.map(({ id, path, peek }) => ({
			id,
			path: rename(path),
			peek: movedPeek(peek, { from, to })
		}));
		this.closed = this.closed.map((closed) => ({ ...closed, tab: renameTab(closed.tab) }));
		this.update((tabs) => ({ ...tabs, list: tabs.list.map(renameTab) }));
	}

	/**
	 * Follows pages that no longer exist, such as one moved to Trash here, deleted by an agent or by a pull, as
	 * Notion's tabs do: a tab on one shows its parent, `parentOf`, such as a row's database, else goes back in its
	 * history, else closes, so a tab never turns empty while there are others. Every history forgets them, and the
	 * tabs closed aren't offered by Reopen Closed Tab. Versions and Settings stay, since a review can show a deleted
	 * page.
	 */
	keepExisting(isPage: (path: string) => boolean, parentOf: (path: string) => string | null): void {
		const exists = (place: string): boolean => isModePlace(place) || isPage(place);
		this.closed = this.closed.filter(
			(closed) => closed.tab.path == null || exists(closed.tab.path)
		);
		this.update((tabs) => {
			const list = tabs.list.map((tab) => leaveGone(pruneHistory(tab, exists), exists, parentOf));
			return list.every((tab, i) => tab === tabs.list[i]) ? tabs : { ...tabs, list };
		});
		this.closeWhere((tab) => tab.path != null && !exists(tab.path), { canReopen: false });
	}

	/**
	 * Shows a place of Versions or Settings in that mode's tab, or in a new tab after the current one, which is current
	 * again when it closes
	 */
	private show(place: string): void {
		const mode = modeOf(place);
		const { list, currentId } = this.$tabs.get();
		const tab = list.find((t) => modeOf(t.path) === mode);
		if (tab != null) {
			this.select(tab.id);
			this.navigate(place);
			return;
		}
		const created: TTab = { ...newTab(place), opener: currentId };
		const index = this.indexOf(currentId);
		this.update((tabs) => ({
			list: insertAt(tabs.list, index + 1, created),
			currentId: created.id
		}));
	}

	/** The Pages tab current last, else the last Pages tab, `null` without one */
	private pagesTab(): TTab | null {
		const pages = this.$tabs.get().list.filter((tab) => modeOf(tab.path) === 'pages');
		return pages.find((tab) => tab.id === this.lastPagesId) ?? pages.at(-1) ?? null;
	}

	private indexOf(id: string): number {
		return this.$tabs.get().list.findIndex((tab) => tab.id === id);
	}

	/** The tabs as kept across a restart: without Versions and Settings, current on the Pages tab current last */
	private toSave(tabs: TTabs): TTabs {
		const list = tabs.list.filter((tab) => !isModePlace(tab.path)).map(withoutOpener);
		const isCurrentKept = list.some((tab) => tab.id === tabs.currentId);
		return { list, currentId: isCurrentKept ? tabs.currentId : (this.pagesTab()?.id ?? '') };
	}

	private navigate(path: string): void {
		this.updateCurrent((tab) => {
			if (tab.path === path) {
				return tab;
			}
			this.forgetPeek(tab.id, path);
			return {
				...tab,
				path,
				back: tab.path == null ? tab.back : [...tab.back, tab.path].slice(-HISTORY_LIMIT),
				forward: []
			};
		});
	}

	private forgetPeek(id: string, path: string): void {
		this.peeks = this.peeks.filter((kept) => kept.id !== id || kept.path !== path);
	}

	/**
	 * Closes the tabs `shouldClose` picks. When the current one goes, `keepId` is current, else the tab that opened
	 * it, else the tab now in its place, else the one before it, as Notion's and VS Code's tabs do. Closing every tab
	 * leaves one empty tab.
	 */
	private closeWhere(
		shouldClose: (tab: TTab, index: number) => boolean,
		options: { keepId?: string; canReopen?: boolean } = {}
	): void {
		const { keepId, canReopen = true } = options;
		const { list, currentId } = this.$tabs.get();
		const closing = list.flatMap((tab, index) => (shouldClose(tab, index) ? [{ tab, index }] : []));
		if (!closing.length) {
			return;
		}
		if (canReopen) {
			this.remember(closing);
		}
		const rest = list.filter((tab, index) => !shouldClose(tab, index));
		if (!rest.length) {
			this.commit(singleTab(null));
			return;
		}
		const isCurrentKept = rest.some((tab) => tab.id === currentId);
		const currentIndex = list.findIndex((tab) => tab.id === currentId);
		const after = list.slice(currentIndex + 1).find((tab) => rest.includes(tab));
		const before = list
			.slice(0, currentIndex)
			.reverse()
			.find((tab) => rest.includes(tab));
		const opener = rest.find((tab) => tab.id === list[currentIndex]?.opener);
		const nextId = isCurrentKept
			? currentId
			: (keepId ?? opener?.id ?? after?.id ?? before?.id ?? rest[0]?.id ?? '');
		this.commit({ list: rest, currentId: nextId });
	}

	// Reopened last first, so the rightmost goes on the stack last
	private remember(closing: TClosedTab[]): void {
		this.closed = [...this.closed, ...closing].slice(-CLOSED_LIMIT);
	}

	private updateCurrent(change: (tab: TTab) => TTab): void {
		this.update((tabs) => {
			const current = currentTab(tabs);
			const next = change(current);
			return next === current
				? tabs
				: { ...tabs, list: tabs.list.map((tab) => (tab === current ? next : tab)) };
		});
	}

	private update(change: (tabs: TTabs) => TTabs): void {
		const tabs = this.$tabs.get();
		const next = change(tabs);
		if (next !== tabs) {
			this.commit(next);
		}
	}

	/** Sets the tabs, remembering the Pages tab current last and what each mode's tab shows */
	private commit(tabs: TTabs): void {
		const current = currentTab(tabs);
		const mode = modeOf(current.path);
		if (mode === 'pages') {
			this.lastPagesId = current.id;
		} else if (current.path != null) {
			this.lastPlace[mode] = current.path;
		}
		this.$tabs.set(tabs);
	}
}

export interface TTab {
	id: string;
	/** The page or database the tab shows, or a place of Versions or Settings, `null` for an empty tab, see `modeOf` */
	path: string | null;
	/** Paths shown before in this tab, the latest last */
	back: string[];
	/** Paths left with Back, the nearest first */
	forward: string[];
	/** The tab that opened this Versions or Settings tab, current again when it closes */
	opener?: string;
}

export interface TTabs {
	list: TTab[];
	currentId: string;
}

interface TClosedTab {
	tab: TTab;
	index: number;
}

/** A peek the place `path` was left with in the tab `id` */
interface TKeptPeek {
	id: string;
	path: string;
	peek: TPeekTarget;
}

const HISTORY_LIMIT = 50;
const CLOSED_LIMIT = 20;

function newTab(path: string | null): TTab {
	return { id: crypto.randomUUID(), path, back: [], forward: [] };
}

// Scroll offsets kept in memory, the latest ones
const SCROLLS_LIMIT = 500;

function scrollKey(id: string, path: string): string {
	return `${id}\n${path}`;
}

function singleTab(path: string | null): TTabs {
	const tab = newTab(path);
	return { list: [tab], currentId: tab.id };
}

// There is always a current tab: a missing id falls back to the first
function currentTab(tabs: TTabs): TTab {
	return tabs.list.find((tab) => tab.id === tabs.currentId) ?? tabs.list[0] ?? newTab(null);
}

function withoutOpener(tab: TTab): TTab {
	const { opener: _opener, ...rest } = tab;
	return rest;
}

function insertAt<T>(list: T[], index: number, item: T): T[] {
	const at = Math.max(0, Math.min(index, list.length));
	return [...list.slice(0, at), item, ...list.slice(at)];
}

/** A tab on a page that is gone, on its parent instead, else back in its history; as it is when it has neither */
function leaveGone(
	tab: TTab,
	exists: (path: string) => boolean,
	parentOf: (path: string) => string | null
): TTab {
	if (tab.path == null || exists(tab.path)) {
		return tab;
	}
	const parent = parentOf(tab.path);
	if (parent != null && exists(parent)) {
		return { ...tab, path: parent };
	}
	const previous = tab.back.at(-1);
	return previous == null ? tab : { ...tab, path: previous, back: tab.back.slice(0, -1) };
}

function pruneHistory(tab: TTab, exists: (path: string) => boolean): TTab {
	const back = tab.back.filter(exists);
	const forward = tab.forward.filter(exists);
	return back.length === tab.back.length && forward.length === tab.forward.length
		? tab
		: { ...tab, back, forward };
}

// The tabs of a workspace, kept on this device per workspace
const SAVED_TABS = deviceRecord<TTabs | null>({
	name: 'tabs',
	version: 1,
	is: isNullOr(isSavedTabs),
	fallback: null
});

/** Whether `value` is tabs as `TabsCx` saves them */
export function isSavedTabs(value: unknown): value is TTabs {
	return isObject(value) && isString(value['currentId']) && isListOf(isTab)(value['list']);
}

function isTab(value: unknown): value is TTab {
	return (
		isObject(value) &&
		isString(value['id']) &&
		isNullOr(isString)(value['path']) &&
		isListOf(isString)(value['back']) &&
		isListOf(isString)(value['forward'])
	);
}
