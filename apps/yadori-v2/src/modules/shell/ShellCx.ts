import { createComputed, createState } from 'feature-state';
import { PartDragCx } from './PartDragCx';
import { applyAppearance, readAppearance, type TAppearance } from './appearance';
import { clampRightWidth, clampSidebarWidth, readPanelWidths, RIGHT_WIDTH, SIDEBAR_WIDTH, storePanelWidths } from './panel-widths';
import { UNFOLD, type TUnfold } from './unfolding';

/** What fills the space right of the sidebar: the parts list table, or one canvas */
export type TShellView = { type: 'parts-list' } | { type: 'canvas'; canvasId: string };

export type TSidebarTab = 'parts' | 'catalog';

/**
 * What the right column holds, one thing at a time. Beside a canvas it is always there, at one width, so nothing on the
 * canvas moves when a panel opens: `selection` shows what's selected, or the project when nothing is. Beside the parts
 * list it opens only for what the person asked for, and the table takes the space otherwise.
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

const SELECTION_PANEL: TRightPanel = { kind: 'selection' };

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

/** Somewhere a person types, where keys belong to the text */
export function isTextField(element: Element | null): boolean {
	if (element instanceof HTMLInputElement) {
		return !['checkbox', 'radio', 'button', 'range', 'color', 'file'].includes(element.type);
	}
	return element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement || (element instanceof HTMLElement && element.isContentEditable);
}

export class ShellCx {
	readonly $view = createState<TShellView | null>(null);
	readonly $sidebarTab = createState<TSidebarTab>('parts');
	readonly $appearance = createState<TAppearance>(readAppearance());
	/** A project being started has an empty window, so the sidebar comes with its first part */
	readonly $isSidebarOpen = createState(this.$appearance.value.adding !== 'panel');
	/** Cmd+\ hides every panel at once, and brings back the ones that were open */
	readonly $arePanelsHidden = createState(false);
	/** How far this project has unfolded */
	readonly $unfolded = createState<TUnfold>(UNFOLD.empty);
	/** What's showing, as far as it unfolds. With a tray and a Catalog tab there's nothing to unfold. */
	readonly $stage = createComputed([this.$unfolded, this.$appearance], ([unfolded, appearance]): TUnfold => (appearance.adding === 'panel' ? unfolded : UNFOLD.powered));

	readonly $sidebarWidth = createState(readPanelWidths().sidebar);
	readonly $rightWidth = createState(readPanelWidths().right);

	/** What the person opened. `$rightPanel` is what actually shows. */
	private readonly $openedPanel = createState<TRightPanel | null>(null);
	/** The check open in the list, for coming back to it */
	readonly $openCheck = createState<string | null>(null);
	/** Where the Guide was opened from, to go back to */
	readonly $guideReturn = createState<TRightPanel | null>(null);
	readonly $rightPanel = createComputed([this.$openedPanel, this.$view, this.$arePanelsHidden, this.$stage], ([opened, view, arePanelsHidden, stage]): TRightPanel | null => {
		if (arePanelsHidden) {
			return null;
		}
		return opened ?? (view?.type === 'canvas' && stage > UNFOLD.empty ? SELECTION_PANEL : null);
	});

	/** The menu open at the pointer, whatever opened it */
	readonly $contextMenu = createState<TContextMenu | null>(null);
	/** The search-everything field */
	readonly $isPaletteOpen = createState(false);

	/** Goes up each time Cmd+K asks for the Catalog's search. The Catalog focuses its field when it changes. */
	readonly $catalogSearchRequest = createState(0);
	/** Goes up each time the Catalog should show what's drawn with, from the tray's `+` */
	readonly $catalogMaterialsRequest = createState(0);

	readonly $isSimulating = createState(false);
	/** Set by whatever knows the agent connection. Nothing connected shows a hollow dot. */
	readonly $isAgentConnected = createState(false);

	readonly drag = new PartDragCx();

	mount(): () => void {
		const scheme = window.matchMedia('(prefers-color-scheme: dark)');
		const apply = (): void => {
			applyAppearance(this.$appearance.value, scheme.matches);
		};
		apply();
		scheme.addEventListener('change', apply);
		const stopAppearance = this.$appearance.listen(apply);
		// Esc in a field leaves the field. Whatever the field does with it first, such as clearing a search, is its own.
		const onEscape = (event: KeyboardEvent): void => {
			const field = event.target;
			if (event.key !== 'Escape' || !(field instanceof HTMLElement) || !isTextField(field)) {
				return;
			}
			window.setTimeout(() => {
				if (document.activeElement === field) {
					field.blur();
					this.focusWork();
				}
			});
		};
		window.addEventListener('keydown', onEscape, true);
		return () => {
			scheme.removeEventListener('change', apply);
			stopAppearance();
			window.removeEventListener('keydown', onEscape, true);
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

	showCatalogMaterials(): void {
		this.showSidebarTab('catalog');
		this.$catalogMaterialsRequest.set(this.$catalogMaterialsRequest.value + 1);
	}

	togglePanels(): void {
		this.$arePanelsHidden.set(!this.$arePanelsHidden.value);
	}

	/** Unfolds as far as this project has reached, and never back */
	unfoldTo(unfolded: TUnfold): void {
		const reached = Math.max(this.$unfolded.value, unfolded) as TUnfold;
		if (reached === this.$unfolded.value) {
			return;
		}
		if (this.$unfolded.value === UNFOLD.empty) {
			this.$isSidebarOpen.set(true);
		}
		this.$unfolded.set(reached);
	}

	/** Another project is in hand. One with something in it arrives whole, at once, with nothing sliding in. */
	restartUnfolding(unfolded: TUnfold): void {
		this.$unfolded.set(unfolded);
		this.$isSidebarOpen.set(unfolded !== UNFOLD.empty || this.$appearance.value.adding !== 'panel');
		this.withoutSliding();
	}

	/** Every control now, for someone who knows what they want */
	unfoldAll(): void {
		this.withoutSliding();
		this.unfoldTo(UNFOLD.powered);
	}

	private withoutSliding(): void {
		const root = document.documentElement;
		root.dataset['resizing'] = 'true';
		requestAnimationFrame(() => {
			delete root.dataset['resizing'];
		});
	}

	setSidebarWidth(width: number): void {
		this.$sidebarWidth.set(clampSidebarWidth(width));
		this.storeWidths();
	}

	setRightWidth(width: number): void {
		this.$rightWidth.set(clampRightWidth(width));
		this.storeWidths();
	}

	resetSidebarWidth(): void {
		this.setSidebarWidth(SIDEBAR_WIDTH.initial);
	}

	resetRightWidth(): void {
		this.setRightWidth(RIGHT_WIDTH.initial);
	}

	private storeWidths(): void {
		storePanelWidths({ sidebar: this.$sidebarWidth.value, right: this.$rightWidth.value });
	}

	// MARK: - Right slot

	openRight(panel: TRightPanel): void {
		const opened = this.$openedPanel.value;
		if (panel.kind === 'guide') {
			// Reading on within the Guide keeps the way back
			if (opened?.kind !== 'guide') {
				this.$guideReturn.set(opened?.kind === 'checks' ? { kind: 'checks', instanceKey: this.$openCheck.value } : null);
			}
		} else {
			this.$guideReturn.set(null);
		}
		this.$openedPanel.set(panel);
		this.$arePanelsHidden.set(false);
	}

	/** Back to following the selection, or to the simulation's switches while one runs */
	closeRight(): void {
		const opened = this.$openedPanel.value;
		this.$guideReturn.set(null);
		if (opened?.kind === 'simulate') {
			this.$isSimulating.set(false);
			this.$openedPanel.set(null);
		} else {
			this.$openedPanel.set(this.$isSimulating.value ? { kind: 'simulate' } : null);
		}
	}

	/** From the Guide to the check it was opened from */
	returnFromGuide(): void {
		const back = this.$guideReturn.value;
		if (back != null) {
			this.$guideReturn.set(null);
			this.$openedPanel.set(back);
		} else {
			this.closeRight();
		}
	}

	/** Esc: closes what the person opened in the right column. False when there was nothing to close. */
	closeTopPanel(): boolean {
		const opened = this.$openedPanel.value;
		if (opened == null || this.$arePanelsHidden.value) {
			return false;
		}
		if (opened.kind === 'guide') {
			this.returnFromGuide();
		} else {
			this.closeRight();
		}
		return true;
	}

	/** Back to the work: the canvas, or the table, so the shortcuts are its again */
	focusWork(): void {
		document.querySelector<HTMLElement>('[data-work-surface]')?.focus({ preventScroll: true });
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
			this.$openedPanel.set(null);
		}
	}
}
