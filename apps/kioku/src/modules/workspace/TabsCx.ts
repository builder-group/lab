import { createComputed, createState } from 'feature-state';
import type { TOpenTarget } from './open-target';
import { isReviewPlace, parseReviewPlace, renameReviewPlace } from './review-place';

/**
 * The open tabs of a workspace, like Notion's: each shows a page, a database or a review, and has its own back and
 * forward history. The current tab's place is what the window shows, see `WorkspaceCx.$openPath`.
 */
export class TabsCx {
	readonly $tabs = createState<TTabs>(singleTab(null));
	readonly $current = createComputed(this.$tabs, currentTab);
	/** The current tab's page or database, `null` while it shows a review */
	readonly $path = createComputed(this.$current, (tab) =>
		tab.path == null || isReviewPlace(tab.path) ? null : tab.path
	);
	readonly $review = createComputed(this.$current, (tab) => parseReviewPlace(tab.path));

	// Tabs closed by the person, the latest last, for Reopen Closed Tab
	private closed: TClosedTab[] = [];
	private readonly storageKey: string;

	constructor(storageKey: string) {
		this.storageKey = storageKey;
	}

	/**
	 * Restores the tabs saved for this workspace, leaving out pages that no longer exist. With none left, one tab
	 * shows `fallback`.
	 */
	load(isPage: (path: string) => boolean, fallback: string | null): void {
		const exists = keepReviews(isPage);
		const saved = parseTabs(readStorage(this.storageKey));
		const list = (saved?.list ?? []).flatMap((tab) =>
			tab.path != null && !exists(tab.path) ? [] : [pruneHistory(tab, exists)]
		);
		if (saved == null || !list.length) {
			this.$tabs.set(singleTab(fallback));
			return;
		}
		const currentId = list.some((tab) => tab.id === saved.currentId)
			? saved.currentId
			: (list[0]?.id ?? '');
		this.$tabs.set({ list, currentId });
	}

	mount(): () => void {
		const save = (tabs: TTabs): void => {
			try {
				localStorage.setItem(this.storageKey, JSON.stringify(tabs));
			} catch {
				// Storage can be full or blocked; the tabs then last until the window closes
			}
		};
		save(this.$tabs.get());
		return this.$tabs.listen(({ value }) => save(value));
	}

	/**
	 * Shows `path` in the current tab, in a new tab, or in a new tab behind the current one. `path` can also be a
	 * review's place, see `reviewPlace`. From a review, a page another tab shows selects that tab, like VS Code's
	 * editors, so leaving a review never stacks a second tab of the same page.
	 */
	open(path: string, target: TOpenTarget = 'current-tab'): void {
		if (target === 'current-tab') {
			const { list } = this.$tabs.get();
			const current = currentTab(this.$tabs.get());
			const isInReview = current.path != null && isReviewPlace(current.path);
			const showing = isInReview ? list.find((tab) => tab.path === path) : undefined;
			if (showing != null) {
				this.select(showing.id);
				return;
			}
			this.navigate(path);
			return;
		}
		const tab = newTab(path);
		this.update(({ list, currentId }) => ({
			list: [...list, tab],
			currentId: target === 'new-tab' ? tab.id : currentId
		}));
	}

	/**
	 * Shows a review's place in the review tab, like VS Code's diff editor: the current tab when it shows a review or
	 * nothing, else another tab showing a review, else a new tab after the current one, which goes back to it when it
	 * closes. A page tab never turns into a review.
	 */
	openReview(place: string): void {
		const { list, currentId } = this.$tabs.get();
		const current = currentTab(this.$tabs.get());
		const isReviewTab = (tab: TTab): boolean => tab.path != null && isReviewPlace(tab.path);
		const reviewTab =
			isReviewTab(current) || current.path == null ? current : list.find(isReviewTab);
		if (reviewTab != null) {
			this.select(reviewTab.id);
			this.navigate(place);
			return;
		}
		const tab: TTab = { ...newTab(place), opener: currentId };
		const index = list.findIndex((t) => t.id === currentId);
		this.update((tabs) => ({ list: insertAt(tabs.list, index + 1, tab), currentId: tab.id }));
	}

	/** Closes the current tab when it shows a review, back to the tab that opened it */
	closeReview(): void {
		const current = currentTab(this.$tabs.get());
		if (current.path != null && isReviewPlace(current.path)) {
			this.close(current.id);
		}
	}

	/** Opens an empty tab after the others and shows it, like ⌘T in Notion */
	openEmpty(): void {
		const tab = newTab(null);
		this.update(({ list }) => ({ list: [...list, tab], currentId: tab.id }));
	}

	select(id: string): void {
		this.update((tabs) => (tabs.list.some((t) => t.id === id) ? { ...tabs, currentId: id } : tabs));
	}

	/** Selects a tab by its place, counting from 0. `-1` is the last tab. */
	selectAt(index: number): void {
		const { list } = this.$tabs.get();
		const tab = index < 0 ? list.at(-1) : list[index];
		if (tab != null) {
			this.select(tab.id);
		}
	}

	/** Selects the next tab, or the previous one with `-1`, going round at the ends */
	selectNext(step: 1 | -1): void {
		const { list, currentId } = this.$tabs.get();
		const index = list.findIndex((t) => t.id === currentId);
		this.selectAt((index + step + list.length) % list.length);
	}

	close(id: string): void {
		this.closeWhere((tab) => tab.id === id);
	}

	closeOthers(id: string): void {
		this.select(id);
		this.closeWhere((tab) => tab.id !== id);
	}

	closeToRight(id: string): void {
		const index = this.$tabs.get().list.findIndex((t) => t.id === id);
		if (index < 0) {
			return;
		}
		this.closeWhere((_tab, i) => i > index, { keepId: id });
	}

	/** Opens the tab closed last where it was, replacing a lone empty tab such as the one closing the last leaves */
	reopenClosed(): void {
		const closed = this.closed.pop();
		if (closed == null) {
			return;
		}
		this.update(({ list }) => {
			const isLoneEmpty = list.length === 1 && list[0]?.path == null;
			const rest = isLoneEmpty ? [] : list;
			return { list: insertAt(rest, closed.index, closed.tab), currentId: closed.tab.id };
		});
	}

	/** A copy of the tab with its history, after it */
	duplicate(id: string): void {
		const { list } = this.$tabs.get();
		const index = list.findIndex((t) => t.id === id);
		const tab = list[index];
		if (tab == null) {
			return;
		}
		const copy = { ...tab, id: crypto.randomUUID() };
		this.$tabs.set({ list: insertAt(list, index + 1, copy), currentId: copy.id });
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

	back(): void {
		this.updateCurrent((tab) => {
			const previous = tab.back.at(-1);
			if (previous == null) {
				return tab;
			}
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
		const renamePath = (path: string): string =>
			path === from ? to : path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
		const rename = (place: string): string =>
			isReviewPlace(place) ? renameReviewPlace(place, renamePath) : renamePath(place);
		const renameTab = (tab: TTab): TTab => ({
			...tab,
			path: tab.path == null ? null : rename(tab.path),
			back: tab.back.map(rename),
			forward: tab.forward.map(rename)
		});
		this.closed = this.closed.map((closed) => ({ ...closed, tab: renameTab(closed.tab) }));
		this.update((tabs) => ({ ...tabs, list: tabs.list.map(renameTab) }));
	}

	/**
	 * Closes tabs whose page no longer exists, such as one deleted here, by an agent or by a pull, and forgets it
	 * in every history. These aren't offered by Reopen Closed Tab. Reviews stay, since what they show can be a
	 * deleted page.
	 */
	keepExisting(isPage: (path: string) => boolean): void {
		const exists = keepReviews(isPage);
		this.closed = this.closed.filter(
			(closed) => closed.tab.path == null || exists(closed.tab.path)
		);
		this.update((tabs) => {
			const list = tabs.list.map((tab) => pruneHistory(tab, exists));
			return list.every((tab, i) => tab === tabs.list[i]) ? tabs : { ...tabs, list };
		});
		this.closeWhere((tab) => tab.path != null && !exists(tab.path), { canReopen: false });
	}

	private navigate(path: string): void {
		this.updateCurrent((tab) =>
			tab.path === path
				? tab
				: {
						...tab,
						path,
						back: tab.path == null ? tab.back : [...tab.back, tab.path].slice(-HISTORY_LIMIT),
						forward: []
					}
		);
	}

	/**
	 * Closes the tabs `shouldClose` picks. When the current one goes, the tab that opened it is current, else the
	 * tab now in its place, else the one before it, or `keepId`. Closing every tab leaves one empty tab.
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
			// Reopened last first, so the rightmost goes on the stack last
			this.closed = [...this.closed, ...closing].slice(-CLOSED_LIMIT);
		}
		const rest = list.filter((tab, index) => !shouldClose(tab, index));
		if (!rest.length) {
			this.$tabs.set(singleTab(null));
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
		this.$tabs.set({ list: rest, currentId: nextId });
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
			this.$tabs.set(next);
		}
	}
}

export interface TTab {
	id: string;
	/** The page or database the tab shows, or a review's place, `null` for an empty tab */
	path: string | null;
	/** Paths shown before in this tab, the latest last */
	back: string[];
	/** Paths left with Back, the nearest first */
	forward: string[];
	/** The tab that opened this review tab, current again when it closes */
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

const HISTORY_LIMIT = 50;
const CLOSED_LIMIT = 20;

function keepReviews(isPage: (path: string) => boolean): (place: string) => boolean {
	return (place) => isReviewPlace(place) || isPage(place);
}

function newTab(path: string | null): TTab {
	return { id: crypto.randomUUID(), path, back: [], forward: [] };
}

function singleTab(path: string | null): TTabs {
	const tab = newTab(path);
	return { list: [tab], currentId: tab.id };
}

// There is always a current tab: a missing id falls back to the first
function currentTab(tabs: TTabs): TTab {
	return tabs.list.find((tab) => tab.id === tabs.currentId) ?? tabs.list[0] ?? newTab(null);
}

function insertAt<T>(list: T[], index: number, item: T): T[] {
	const at = Math.max(0, Math.min(index, list.length));
	return [...list.slice(0, at), item, ...list.slice(at)];
}

function pruneHistory(tab: TTab, exists: (path: string) => boolean): TTab {
	const back = tab.back.filter(exists);
	const forward = tab.forward.filter(exists);
	return back.length === tab.back.length && forward.length === tab.forward.length
		? tab
		: { ...tab, back, forward };
}

function readStorage(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

/** Saved tabs, or `null` when the text isn't tabs as `TabsCx` writes them */
export function parseTabs(text: string | null): TTabs | null {
	if (text == null) {
		return null;
	}
	try {
		const parsed: unknown = JSON.parse(text);
		if (!isRecord(parsed) || !Array.isArray(parsed['list'])) {
			return null;
		}
		const list = parsed['list'].filter(isTab);
		const currentId = parsed['currentId'];
		return typeof currentId === 'string' ? { list, currentId } : null;
	} catch {
		return null;
	}
}

function isTab(value: unknown): value is TTab {
	return (
		isRecord(value) &&
		typeof value['id'] === 'string' &&
		(value['path'] === null || typeof value['path'] === 'string') &&
		isStringList(value['back']) &&
		isStringList(value['forward'])
	);
}

function isStringList(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value != null;
}
