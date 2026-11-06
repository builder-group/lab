import { createComputed, createState } from 'feature-state';
import { PartDragCx } from './PartDragCx';
import { applyAppearance, readAppearance, type TAppearance } from './appearance';

/** What fills the space right of the sidebar: the parts list table, or one canvas */
export type TShellView = { type: 'parts-list' } | { type: 'canvas'; canvasId: string };

export type TSidebarTab = 'parts' | 'catalog';

/**
 * What the right slot holds, one thing at a time. `selection` opens by itself while something is selected, unless the
 * person opened another panel. The slot closes when empty and the canvas takes the space.
 */
export type TRightPanel =
	| { kind: 'selection' }
	/** The checks list. `instanceKey` is the check to open, from a pin or a row. */
	| { kind: 'checks'; instanceKey: string | null }
	/** `articleId` is a formula or rule ID, or null for the Guide's front page */
	| { kind: 'guide'; articleId: string | null }
	/** A part's peek beside the parts list */
	| { kind: 'peek'; partId: string }
	/** The loads and their switches, while simulating */
	| { kind: 'simulate' }
	/** How to connect an agent */
	| { kind: 'agent' };

export const RIGHT_PANEL_WIDTH: Record<TRightPanel['kind'], number> = {
	selection: 272,
	checks: 296,
	guide: 456,
	peek: 440,
	simulate: 272,
	agent: 296
};

/**
 * Owns the window's layout: which view is showing, the sidebar and the right slot. Panels change these through its
 * methods, and read them from its `$` states. It knows nothing about parts or checks, so every panel can come and go.
 */
export type TContextItem = 'separator' | { label: string; keys?: string; isDisabled?: boolean; onPick: () => void };

export interface TContextMenu {
	x: number;
	y: number;
	items: TContextItem[];
}

export class ShellCx {
	readonly $view = createState<TShellView | null>(null);
	readonly $sidebarTab = createState<TSidebarTab>('parts');
	readonly $isSidebarOpen = createState(true);
	/** Cmd+\ hides every panel at once, and brings back the ones that were open */
	readonly $arePanelsHidden = createState(false);

	/** What the person opened. `$rightPanel` is what actually shows. */
	private readonly $openedPanel = createState<TRightPanel | null>(null);
	/** The canvas reports whether anything is selected, which opens the selection panel */
	readonly $hasSelection = createState(false);
	readonly $rightPanel = createComputed(
		[this.$openedPanel, this.$hasSelection, this.$view, this.$arePanelsHidden],
		([opened, hasSelection, view, arePanelsHidden]): TRightPanel | null => {
			if (arePanelsHidden) {
				return null;
			}
			if (opened != null) {
				return opened;
			}
			return hasSelection && view?.type === 'canvas' ? { kind: 'selection' } : null;
		}
	);

	/** The menu open at the pointer, whatever opened it */
	readonly $contextMenu = createState<TContextMenu | null>(null);
	/** The search-everything field */
	readonly $isPaletteOpen = createState(false);

	/** Goes up each time Cmd+K asks for the Catalog's search. The Catalog focuses its field when it changes. */
	readonly $catalogSearchRequest = createState(0);

	readonly $isSimulating = createState(false);
	/** Set by whatever knows the agent connection. Nothing connected shows a hollow dot. */
	readonly $isAgentConnected = createState(false);
	readonly $appearance = createState<TAppearance>(readAppearance());

	readonly drag = new PartDragCx();

	mount(): () => void {
		const scheme = window.matchMedia('(prefers-color-scheme: dark)');
		const apply = (): void => {
			applyAppearance(this.$appearance.value, scheme.matches);
		};
		apply();
		scheme.addEventListener('change', apply);
		const stopAppearance = this.$appearance.listen(apply);
		return () => {
			scheme.removeEventListener('change', apply);
			stopAppearance();
		};
	}

	openContextMenu(menu: TContextMenu): void {
		this.$contextMenu.set(menu);
	}

	closeContextMenu(): void {
		this.$contextMenu.set(null);
	}

	// MARK: - View

	showPartsList(): void {
		this.$view.set({ type: 'parts-list' });
	}

	showCanvas(canvasId: string): void {
		this.$view.set({ type: 'canvas', canvasId });
	}

	// MARK: - Sidebar

	showSidebarTab(tab: TSidebarTab): void {
		this.$sidebarTab.set(tab);
		this.$isSidebarOpen.set(true);
		this.$arePanelsHidden.set(false);
	}

	toggleSidebar(): void {
		this.$isSidebarOpen.set(!this.$isSidebarOpen.value);
	}

	requestCatalogSearch(): void {
		this.showSidebarTab('catalog');
		this.$catalogSearchRequest.set(this.$catalogSearchRequest.value + 1);
	}

	togglePanels(): void {
		this.$arePanelsHidden.set(!this.$arePanelsHidden.value);
	}

	// MARK: - Right slot

	openRight(panel: TRightPanel): void {
		this.$openedPanel.set(panel);
		this.$arePanelsHidden.set(false);
	}

	/** Back to following the selection */
	closeRight(): void {
		this.$openedPanel.set(null);
	}

	toggleRight(panel: TRightPanel): void {
		if (this.$openedPanel.value?.kind === panel.kind) {
			this.closeRight();
		} else {
			this.openRight(panel);
		}
	}

	// MARK: - Simulate

	toggleSimulate(): void {
		const isSimulating = !this.$isSimulating.value;
		this.$isSimulating.set(isSimulating);
		if (isSimulating) {
			this.openRight({ kind: 'simulate' });
		} else if (this.$openedPanel.value?.kind === 'simulate') {
			this.closeRight();
		}
	}
}
