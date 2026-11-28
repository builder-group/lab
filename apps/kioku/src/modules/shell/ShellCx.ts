import { createState } from 'feature-state';
import { isNative, onAppMenu, type TAppMenuCommand } from '@/environment';
import type { WorkspaceCx } from '../workspace';

export const SIDEBAR_WIDTH = { min: 224, max: 330, initial: 240 } as const;
/** The Changes and History panel: at least 320px, and at most all but 320px of the window's panel */
export const PANEL_WIDTH = { min: 320, initial: 400 } as const;

const OPEN_KEY = 'kioku:sidebar-open';
const WIDTH_KEY = 'kioku:sidebar-width';
const PANEL_WIDTH_KEY = 'kioku:right-panel-width';

/** The window frame around a workspace: sidebar, command palette, and the shortcuts and menu items that drive them */
export class ShellCx {
	readonly $isSidebarOpen = createState(localStorage.getItem(OPEN_KEY) !== 'false');
	readonly $sidebarWidth = createState(readWidth());
	readonly $panelWidth = createState(readPanelWidth());
	readonly $isPaletteOpen = createState(false);
	readonly $isConnectOpen = createState(false);
	/** The component gallery, in development builds only */
	readonly $isDesignOpen = createState(false);

	private readonly workspace: WorkspaceCx;

	constructor(workspace: WorkspaceCx) {
		this.workspace = workspace;
	}

	mount(): () => void {
		const onKeyDown = (e: KeyboardEvent): void => {
			const command = shortcutCommand(e);
			if (command != null) {
				e.preventDefault();
				this.run(command);
			}
		};
		// In the app, the menu's accelerators own these shortcuts and arrive through `onAppMenu`, so a key never
		// runs a command twice
		if (!isNative) {
			window.addEventListener('keydown', onKeyDown);
		}
		const unlistenMenu = onAppMenu((command) => this.run(command));
		return () => {
			window.removeEventListener('keydown', onKeyDown);
			unlistenMenu();
		};
	}

	run(command: TAppMenuCommand): void {
		switch (command) {
			case 'toggle_sidebar':
				this.toggleSidebar();
				break;
			case 'search':
				this.$isPaletteOpen.set((isOpen) => !isOpen);
				break;
			case 'open_today':
				void this.workspace.openToday();
				break;
			case 'new_page':
				void this.workspace.createPage('');
				break;
			case 'save_version':
				void this.workspace.versions.save();
				break;
		}
	}

	toggleSidebar(): void {
		const next = !this.$isSidebarOpen.get();
		localStorage.setItem(OPEN_KEY, String(next));
		this.$isSidebarOpen.set(next);
	}

	resizeSidebar(width: number): void {
		this.$sidebarWidth.set(clampWidth(width));
	}

	saveSidebarWidth(): void {
		localStorage.setItem(WIDTH_KEY, String(this.$sidebarWidth.get()));
	}

	resizePanel(width: number): void {
		this.$panelWidth.set(Math.round(Math.max(PANEL_WIDTH.min, width)));
	}

	savePanelWidth(): void {
		localStorage.setItem(PANEL_WIDTH_KEY, String(this.$panelWidth.get()));
	}
}

// Matched on the physical key, so shortcuts work the same on every keyboard layout
function shortcutCommand(e: KeyboardEvent): TAppMenuCommand | null {
	if (!e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) {
		return null;
	}
	switch (e.code) {
		case 'KeyK':
			return 'search';
		case 'KeyJ':
			return 'open_today';
		case 'KeyN':
			return 'new_page';
		case 'KeyS':
			return 'save_version';
		case 'Backslash':
			return 'toggle_sidebar';
		default:
			return null;
	}
}

function readWidth(): number {
	const stored = Number(localStorage.getItem(WIDTH_KEY));
	return Number.isFinite(stored) && stored > 0 ? clampWidth(stored) : SIDEBAR_WIDTH.initial;
}

function readPanelWidth(): number {
	const stored = Number(localStorage.getItem(PANEL_WIDTH_KEY));
	return Number.isFinite(stored) && stored >= PANEL_WIDTH.min ? stored : PANEL_WIDTH.initial;
}

function clampWidth(width: number): number {
	return Math.round(Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, width)));
}
