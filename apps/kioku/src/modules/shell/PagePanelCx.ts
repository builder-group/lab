import { createState } from 'feature-state';
import { deviceRecord, isBoolean, isFiniteNumber, isObject } from '@/environment';
import type { TPagePanelView } from '../page';
import type { WorkspaceCx } from '../workspace';
import type { TPanelPane } from './side-placement';

/** The page panels of the workspace's page panes, the tab's and the peek's: which are open, on what and where */
export class PagePanelCx {
	/**
	 * Whether each pane's panel is open, and the view and width they share, the person's preference rather than a
	 * page's; kept per device. Whether each shows is `isShown`'s.
	 */
	readonly $state = createState<TPagePanel>(readPagePanel());
	/** Counts requests to show a page's history in its panel, and for which page, see `showHistory` */
	readonly $historyFocus = createState<THistoryFocus>(NO_HISTORY_FOCUS);

	private readonly workspace: WorkspaceCx;

	constructor(workspace: WorkspaceCx) {
		this.workspace = workspace;
	}

	/**
	 * Opens or closes the page panel of `pane`, by default the one with the keys, on the view it showed last: each
	 * header's Page info is its own pane's. One that doesn't show opens, as `show` does.
	 */
	toggle(pane: TPanelPane = this.frontPane()): void {
		if (this.isShown(pane)) {
			this.hide(pane);
		} else {
			this.show(this.$state.get().view, pane);
		}
	}

	/**
	 * Shows the page panel of `pane`, by default the one with the keys, on Info or Contents. The tab's takes its place
	 * back from a side peek, which closes, see `isShown`.
	 */
	show(view: TPagePanelView, pane: TPanelPane = this.frontPane()): void {
		if (!this.hasPanelIn(pane)) {
			return;
		}
		if (pane === 'tab' && this.workspace.$peek.get()?.mode === 'side_peek') {
			this.workspace.peek(null);
		}
		this.change({ open: { ...this.$state.get().open, [pane]: true }, view });
	}

	/** Closes the page panel of `pane`, by default the one with the keys */
	hide(pane: TPanelPane = this.frontPane()): void {
		this.forgetHistory();
		this.change({ open: { ...this.$state.get().open, [pane]: false } });
	}

	/**
	 * Whether the page panel of `pane` shows: while it is open, the peek's only while a peek is, and the tab's not while
	 * a side peek is, which takes its place, as Notion's page has one column on its right, so the tab's page is never
	 * squeezed between the two. The tab's stays open meanwhile and shows again as the peek closes.
	 */
	isShown(pane: TPanelPane): boolean {
		const isOpen = this.$state.get().open[pane];
		const peek = this.workspace.$peek.get();
		return isOpen && (pane === 'tab' ? peek?.mode !== 'side_peek' : peek != null);
	}

	/** While the panel's edge is dragged; `saveWidth` keeps the width once it is let go */
	resize(width: number): void {
		this.$state.set({ ...this.$state.get(), width: clampPanelWidth(width) });
	}

	saveWidth(): void {
		this.change({});
	}

	/**
	 * A page's or database's history, from "Edited …" in a top bar and Version history in its menu: the panel on Info
	 * with its History in view and the newest row selected, in the pane showing `path`, the peek's, else the tab's, as
	 * `show` shows it. Asked for a page neither shows, the peek closes and the tab's panel opens.
	 */
	showHistory(path: string): void {
		const peek = this.workspace.$peek.get();
		if (peek?.path === path) {
			this.show('info', 'peek');
		} else {
			if (peek != null && this.workspace.tabs.$path.get() !== path) {
				this.workspace.peek(null);
			}
			this.show('info', 'tab');
		}
		this.$historyFocus.set(({ count }) => ({ path, count: count + 1 }));
	}

	/** The pane with the keys, whose page panel a shortcut or the palette asks for */
	frontPane(): TPanelPane {
		return this.isPeekInFront() ? 'peek' : 'tab';
	}

	/** Whether `pane` shows a page to have a panel for: a peek's page, or the tab's page or database */
	private hasPanelIn(pane: TPanelPane): boolean {
		return pane === 'peek'
			? this.workspace.$peek.get() != null
			: hasPagePanel(this.workspace, this.workspace.tabs.$path.get());
	}

	/** Lets a request to show a page's history go, as what shows changes */
	forgetHistory(): void {
		this.$historyFocus.set(NO_HISTORY_FOCUS);
	}

	/** Whether the peek has the keys or covers the page as a center peek, so page shortcuts act on its page */
	private isPeekInFront(): boolean {
		const peek = this.workspace.$peek.get();
		if (peek == null) {
			return false;
		}
		return peek.mode === 'center_peek' || document.activeElement?.closest('[data-peek]') != null;
	}

	private change(change: Partial<TPagePanel>): void {
		const next = { ...this.$state.get(), ...change };
		PAGE_PANEL.write(next);
		this.$state.set(next);
	}
}

/** Whether `path` has a page panel: a page or a database, not a folder */
function hasPagePanel(workspace: WorkspaceCx, path: string | null): boolean {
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
