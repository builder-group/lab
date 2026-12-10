import { createState } from 'feature-state';
import { isNative, onAppMenu } from '@/environment';
import { blurActive } from '@/lib';
import { LINK_KEY_EVENT } from '../../editor';
import { KeyHold, type TabsCx } from '../../workspace';
import { pageKeyOf } from '../page-menu/page-keys';
import type { TKiokuSection } from '../settings/settings-sections';
import { menuCommandOf, otherCommandOf, type TShellCommand } from '../shortcuts';
import { SidebarFrameCx } from '../sidebar/SidebarFrameCx';

/**
 * One app window: what its tab strip holds and which of it shows, Home, the open workspace's current tab or the Kioku
 * settings tab, the sidebar's frame every screen shares, and ⌘K, which every screen has. It outlives the workspaces the
 * window opens, so Home, Kioku settings and ⌘K work with none open. The strip is the window's own track, the house and
 * Kioku settings beside it while open, at most one, then the workspace's tabs, `TabsCx`; this is the one place that
 * says which shows and what closing one shows next. See docs/decisions/home.md and docs/decisions/tabs-and-modes.md.
 */
export class WindowCx {
	/** What the window shows. Not kept, so the app opens on the workspace, or on Home without one. */
	readonly $place = createState<TWindowPlace>('home');
	/**
	 * The Kioku settings tab, `null` while it isn't open: the section it shows, and its part, such as a category of
	 * Components
	 */
	readonly $settings = createState<TKiokuSettingsTab | null>(null);
	/** The setting a link landed on in Kioku settings, which it brings into view and highlights for a moment */
	readonly $settingsFocus = createState<TSettingFocus | null>(null);
	readonly $isPaletteOpen = createState(false);
	/** Whether the sidebar shows and how wide, the same on every screen */
	readonly sidebar = new SidebarFrameCx();

	/** The open workspace's shell and tabs, see `attach` */
	private workspace: TAttachedWorkspace | null = null;
	private hasWorkspace = false;
	/** What showed before Kioku settings did, which closing it shows again */
	private settingsOpener: 'home' | 'workspace' = 'home';
	/** The section Kioku settings showed last, which it opens on again */
	private lastSettings: TKiokuSettingsTab = { section: 'general', part: null };
	/** Keys typed after ⌘K opened search, before its field shows to take them */
	private paletteKeys: KeyHold | null = null;
	private paletteTyped = '';

	/** Tells the window a workspace opened or closed: one that opens shows, and without one Home shows */
	setWorkspaceOpen(isOpen: boolean): void {
		this.hasWorkspace = isOpen;
		if (isOpen) {
			this.$place.set('workspace');
		} else if (this.$place.get() === 'workspace') {
			this.$place.set('home');
		}
	}

	/** Shows Home, the house's; the workspace and Kioku settings stay open as they are, as any tab beside it does */
	showHome(): void {
		this.$place.set('home');
	}

	/** Shows the open workspace's current tab, from Home or Kioku settings; nothing without one */
	showWorkspace(): void {
		if (this.hasWorkspace) {
			this.$place.set('workspace');
		}
	}

	/** Shows the workspace's tab `id`, as a click on it in the strip does, also while Home or Kioku settings shows */
	showTab(id: string): void {
		this.workspace?.tabs.select(id);
		this.showWorkspace();
	}

	/**
	 * Opens the Kioku settings tab beside the house, or brings it forward while it is open, on `section` or the
	 * one it showed last. `focus` names a setting to bring into view and highlight, `part` a part of the section, such as
	 * a category of Components.
	 */
	openSettings(section?: TKiokuSection, at?: { focus?: string; part?: string }): void {
		const shown = section != null ? { section, part: at?.part ?? null } : null;
		this.showSettings(shown ?? this.$settings.get() ?? this.lastSettings);
		this.$settingsFocus.set(at?.focus != null ? { id: at.focus, at: Date.now() } : null);
	}

	/** Closes the Kioku settings tab; while it shows, what showed before it shows again */
	closeSettings(): void {
		if (this.$settings.get() == null) {
			return;
		}
		this.$settings.set(null);
		if (this.$place.get() === 'settings') {
			this.$place.set(
				this.settingsOpener === 'workspace' && this.hasWorkspace ? 'workspace' : 'home'
			);
		}
	}

	/**
	 * Hands the commands that aren't the window's to the open workspace's shell, while it is mounted, and its tabs, which
	 * the strip's keys walk with Kioku settings; answers how to stop
	 */
	attach(workspace: TAttachedWorkspace): () => void {
		this.workspace = workspace;
		return () => {
			if (this.workspace === workspace) {
				this.workspace = null;
			}
		};
	}

	/**
	 * Runs a menu command or a shortcut, from the menu, the keys or ⌘K. The window's own run on every screen, with a
	 * workspace or without: ⌘K, ⌘, and Keyboard Shortcuts, the sidebar, and the strip's, closing the tab shown and
	 * moving between tabs, Kioku settings among them. Home and Kioku settings have no page history, so back and forward
	 * do nothing there, and Home is no tab to close. The rest is the workspace's. Answers whether anything ran it.
	 */
	run(command: TShellCommand): boolean {
		const place = this.$place.get();
		if (leavesPlace(command)) {
			// A field keeps what was typed as it is left, which one that goes with its page would never hear
			blurActive();
		}
		switch (command) {
			case 'search':
				this.toggleSearch();
				return true;
			case 'open_settings':
				this.openSettings();
				return true;
			case 'show_shortcuts':
				this.openSettings('shortcuts');
				return true;
			case 'toggle_sidebar':
				this.sidebar.toggle();
				return true;
			case 'close_tab':
				if (place === 'settings') {
					this.closeSettings();
				} else if (place === 'workspace' && this.workspace != null) {
					const { tabs } = this.workspace;
					tabs.close(tabs.$current.get().id);
				}
				return true;
			case 'next_tab':
			case 'previous_tab':
				this.showNext(command === 'next_tab' ? 1 : -1);
				return true;
			case 'back':
			case 'forward':
				if (place !== 'workspace') {
					return true;
				}
				break;
			default:
				if (typeof command === 'object') {
					// ⌘1 to ⌘8 by place, ⌘9 the last, as browsers do
					this.showAt(command.tab === 9 ? -1 : command.tab - 1);
					return true;
				}
		}
		if (this.workspace == null) {
			return false;
		}
		this.workspace.run(command);
		return true;
	}

	/** Shows Kioku settings on `shown`, remembering what showed before it */
	private showSettings(shown: TKiokuSettingsTab): void {
		const place = this.$place.get();
		if (place !== 'settings') {
			this.settingsOpener = place === 'workspace' ? 'workspace' : 'home';
		}
		this.lastSettings = shown;
		this.$settings.set(shown);
		this.$place.set('settings');
	}

	/** The strip's tabs in order: Kioku settings while it is open, beside the house, then the workspace's */
	private stripTabs(): TStripTab[] {
		const tabs = this.workspace?.tabs.$tabs.get().list ?? [];
		return [
			...(this.$settings.get() != null ? [{ kind: 'settings' } as const] : []),
			...tabs.map((tab): TStripTab => ({ kind: 'workspace', id: tab.id }))
		];
	}

	/**
	 * Shows the workspace's tab at `index`, counting from 0, `-1` the last, for ⌘1 to ⌘9, which count the workspace's
	 * tabs alone: Kioku settings has ⌘, of its own, as the house has no digit either
	 */
	private showAt(index: number): void {
		const strip = this.stripTabs().filter((tab) => tab.kind === 'workspace');
		this.showStripTab(index < 0 ? strip.at(-1) : strip[index]);
	}

	private showStripTab(tab: TStripTab | undefined): void {
		if (tab?.kind === 'workspace') {
			this.showTab(tab.id);
		} else if (tab?.kind === 'settings') {
			this.openSettings();
		}
	}

	/**
	 * Shows the next tab of the strip, or the previous one with `-1`, going round at the ends; from Home the first or
	 * last
	 */
	private showNext(step: 1 | -1): void {
		const strip = this.stripTabs();
		if (!strip.length) {
			return;
		}
		const place = this.$place.get();
		const currentId = this.workspace?.tabs.$tabs.get().currentId;
		const index =
			place === 'settings'
				? 0
				: place === 'workspace'
					? strip.findIndex((tab) => tab.kind === 'workspace' && tab.id === currentId)
					: -1;
		this.showStripTab(
			index < 0
				? strip.at(step === 1 ? 0 : -1)
				: strip[(index + step + strip.length) % strip.length]
		);
	}

	/** Opens ⌘K, or closes it while it shows, as its shortcut does */
	toggleSearch(): void {
		// ⌘K with text selected in a page links it instead, as in Notion
		if (!this.$isPaletteOpen.get() && isClaimedByFocus(LINK_KEY_EVENT)) {
			return;
		}
		const isOpening = !this.$isPaletteOpen.get();
		// Typed on at once, as a person does, the keys wait for the field instead of reaching the page
		this.paletteKeys?.release();
		this.paletteKeys = isOpening ? new KeyHold() : null;
		this.paletteTyped = '';
		this.$isPaletteOpen.set(isOpening);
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

	mount(): () => void {
		// After what has the keys, such as ⌘[ outdenting a list item in the editor, and the workspace's own keys. In the
		// app the menu's accelerators own their items' shortcuts and arrive through `onAppMenu`, so a key never runs a
		// command twice. ⌘P searches too, as Notion's does.
		const onKeyDown = (e: KeyboardEvent): void => {
			if (e.defaultPrevented) {
				return;
			}
			const menuCommand = menuCommandOf(e);
			const command = pageKeyOf(e) === 'search' ? 'search' : (menuCommand ?? otherCommandOf(e));
			if (command == null || (isNative && menuCommand != null)) {
				return;
			}
			if (this.run(command)) {
				e.preventDefault();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		const unlistenMenu = onAppMenu((command) => this.run(command));
		const unmountSidebar = this.sidebar.mount();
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
			unlistenMenu();
			unlistenPalette();
			unmountSidebar();
		};
	}
}

/** Whether a command shows another page or screen than the one it was asked on */
function leavesPlace(command: TShellCommand): boolean {
	return typeof command === 'object' || LEAVING_COMMANDS.has(command);
}

const LEAVING_COMMANDS: ReadonlySet<TShellCommand> = new Set([
	'back',
	'close_tab',
	'close_workspace',
	'forward',
	'new_page',
	'new_tab',
	'next_tab',
	'open_settings',
	'previous_tab',
	'reopen_closed_tab',
	'show_changes',
	'show_shortcuts'
]);

/** What the window shows: Home, the open workspace's current tab, or the Kioku settings tab */
export type TWindowPlace = 'workspace' | 'home' | 'settings';

/** What the Kioku settings tab shows: a section, and a part of it, such as a category of Components */
export interface TKiokuSettingsTab {
	section: TKiokuSection;
	part: string | null;
}

/**
 * The open workspace as the window drives it: its shell, which runs the commands that aren't the window's, and its tabs
 */
export interface TAttachedWorkspace {
	run: (command: TShellCommand) => void;
	tabs: TabsCx;
}

type TStripTab = { kind: 'workspace'; id: string } | { kind: 'settings' };

/** A setting a link landed on, and when, so each landing highlights anew */
export interface TSettingFocus {
	id: string;
	at: number;
}

/** Whether the focused element takes a shortcut's command itself, canceling the event `type` sent to it */
function isClaimedByFocus(type: string): boolean {
	const event = new CustomEvent(type, { cancelable: true });
	document.activeElement?.dispatchEvent(event);
	return event.defaultPrevented;
}
