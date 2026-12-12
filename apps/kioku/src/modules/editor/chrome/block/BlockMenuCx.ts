import { createState } from 'feature-state';
import type { TBlockRange } from '../../ops/blocks';
import type { BlockRegistry } from '../../spec/registry';
import { belowHeader, type TBox } from '../placement';
import type { TAttached } from './attached';
import { boxAround, ViewLayout, type TRect } from './block-layout';
import type { BlockSelection } from './BlockSelection';
import type { TBlockContext } from './context';

/**
 * Whether the block menu shows, for which blocks, where, and what its search holds. `BlockMenu` draws it from
 * `$menu` and runs its rows through `BlockActions`. While it shows, the editor's keys go to its search.
 */
export class BlockMenuCx {
	readonly $menu = createState<TBlockMenu | null>(null);

	private readonly attached: TAttached;
	private readonly registry: BlockRegistry;
	private readonly selection: BlockSelection;

	constructor(context: TBlockContext) {
		({ attached: this.attached, registry: this.registry, selection: this.selection } = context);
	}

	/**
	 * Opens the menu of `range` from `from`, the button pressed or where the handle would be, selecting the blocks unless
	 * they are one of several selected runs
	 */
	open(
		range: TBlockRange,
		from: Element | TRect,
		options: { isMoving?: boolean; panel?: string | null } = {}
	): void {
		const { isMoving = false, panel = null } = options;
		// The page never scrolls for the menu, its blocks' selection neither: it opens where there is room, beside what
		// opened it, and its actions scroll inside it
		if (this.selection.runsFor(range).length === 1) {
			this.selection.select(range, false);
		}
		const opener = from instanceof Element ? from : null;
		const anchor = from instanceof Element ? from.getBoundingClientRect() : from;
		const view = this.attached.view;
		const blocks = view != null ? boxAround(new ViewLayout(view, this.registry), range) : null;
		this.$menu.set({
			range,
			opener,
			anchor,
			blocks: blocks ?? anchor,
			bounds: belowHeader(this.attached.frame),
			query: '',
			isMoving,
			panel
		});
	}

	close(): void {
		if (this.$menu.get() != null) {
			this.$menu.set(null);
			this.attached.view?.focus();
		}
	}

	setQuery(query: string): void {
		const menu = this.$menu.get();
		if (menu != null && menu.query !== query) {
			this.$menu.set({ ...menu, query });
		}
	}

	/**
	 * A key pressed in the editor while the menu shows goes to it, before its search has focus: Escape closes it and a
	 * character is typed into its search. `false` while the menu is closed.
	 */
	takeKey(event: KeyboardEvent): boolean {
		const menu = this.$menu.get();
		if (menu == null) {
			return false;
		}
		if (event.key === 'Escape') {
			this.close();
		} else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey) {
			this.setQuery(menu.query + event.key);
		}
		return true;
	}
}

export interface TBlockMenu {
	range: TBlockRange;
	/** The handle or ⋯ it opened from, which a press on closes again; `null` where the keys opened it and no handle shows */
	opener: Element | null;
	/** Where it opened from, the handle's place or the ⋯'s */
	anchor: TRect;
	/** The blocks it acts on, which it never covers */
	blocks: TRect;
	/**
	 * The content area below the page's title and properties, which the menu stays inside, so it never covers them,
	 * the sidebar or the top bar
	 */
	bounds: TBox;
	/** What its search holds, typed there or in the editor before the search had focus */
	query: string;
	/** Opens on Move to's page search, as ⌘⇧P does */
	isMoving?: boolean;
	/** Opens with the submenu of the block's own action of this id, as an app block's Set up opens Settings › */
	panel?: string | null;
}
