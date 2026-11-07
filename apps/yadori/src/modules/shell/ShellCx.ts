import { createComputed, createState } from 'feature-state';
import { PartDragCx } from './PartDragCx';
import { clampRightWidth, clampSidebarWidth, readPanelWidths, RIGHT_WIDTH, SIDEBAR_WIDTH, storePanelWidths } from './panel-widths';
import { UNFOLD, type TUnfold } from './unfolding';

/** What fills the space right of the sidebar: the parts list table, or one canvas */
export type TShellView = { type: 'parts-list' } | { type: 'canvas'; canvasId: string };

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
	readonly $isSidebarOpen = createState(true);
	/** Cmd+\ hides every panel at once, and brings back the ones that were open */
	readonly $arePanelsHidden = createState(false);
	/** How far this project has unfolded */
	readonly $unfolded = createState<TUnfold>(UNFOLD.empty);

	readonly $sidebarWidth = createState(readPanelWidths().sidebar);
	readonly $rightWidth = createState(readPanelWidths().right);

	/** What the person opened. `$rightPanel` is what actually shows. */
	private readonly $openedPanel = createState<TRightPanel | null>(null);
	/** Someone asked for more of the checks than errors and warnings */
	readonly $isChecksRestAsked = createState(false);
	/** The check open in the list, for coming back to it */
	readonly $openCheck = createState<string | null>(null);
	/** Where the Guide was opened from, to go back to */
	readonly $guideReturn = createState<TRightPanel | null>(null);
	readonly $rightPanel = createComputed([this.$openedPanel, this.$view, this.$arePanelsHidden, this.$unfolded], ([opened, view, arePanelsHidden, unfolded]): TRightPanel | null => {
		if (arePanelsHidden) {
			return null;
		}
		return opened ?? (view?.type === 'canvas' && unfolded > UNFOLD.empty ? SELECTION_PANEL : null);
	});

	/** On a project being started the right column has nothing to say, and keeps its place so nothing moves when it does */
	readonly $isRightHoldingPlace = createComputed([this.$rightPanel, this.$view, this.$arePanelsHidden, this.$unfolded], ([panel, view, arePanelsHidden, unfolded]) => panel == null && view?.type === 'canvas' && !arePanelsHidden && unfolded === UNFOLD.empty);

	/** The menu open at the pointer, whatever opened it */
	readonly $contextMenu = createState<TContextMenu | null>(null);
	/** The search-everything field */
	readonly $isPaletteOpen = createState(false);

	readonly $isSimulating = createState(false);
	/** Set by whatever knows the agent connection. Nothing connected shows a hollow dot. */
	readonly $isAgentConnected = createState(false);

	readonly drag = new PartDragCx();

	mount(): () => void {
		// Light or dark follows the system, as a Mac app's does
		const scheme = window.matchMedia('(prefers-color-scheme: dark)');
		const apply = (): void => {
			document.documentElement.dataset['scheme'] = scheme.matches ? 'dark' : 'light';
		};
		apply();
		scheme.addEventListener('change', apply);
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

	showSidebar(): void {
		this.$isSidebarOpen.set(true);
		this.$arePanelsHidden.set(false);
	}

	toggleSidebar(): void {
		this.$isSidebarOpen.set(!this.$isSidebarOpen.value);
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
			this.arriveInOrder();
		}
		this.$unfolded.set(reached);
	}

	/** For as long as what comes with the first part takes to arrive */
	private arriveInOrder(): void {
		const root = document.documentElement;
		root.dataset['unfolding'] = 'true';
		window.setTimeout(() => {
			delete root.dataset['unfolding'];
		}, 900);
	}

	/** Another project is in hand. One with something in it arrives whole, at once, with nothing sliding in. */
	restartUnfolding(unfolded: TUnfold): void {
		this.$unfolded.set(unfolded);
		this.$isSidebarOpen.set(true);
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
			// Reading on in the Guide isn't leaving the list
		} else {
			this.$guideReturn.set(null);
			if (panel.kind !== 'checks') {
				this.$isChecksRestAsked.set(false);
			}
		}
		this.$openedPanel.set(panel);
		this.$arePanelsHidden.set(false);
	}

	/** Back to following the selection, or to the simulation's switches while one runs */
	closeRight(): void {
		const opened = this.$openedPanel.value;
		this.$guideReturn.set(null);
		// Back to errors and warnings next time it's opened
		if (opened?.kind === 'checks') {
			this.$isChecksRestAsked.set(false);
		}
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
