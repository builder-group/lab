import { createState } from 'feature-state';
import { isNative, onAppMenu } from '@/environment';
import { isTypingTarget } from '@/lib';
import { LINK_KEY_EVENT } from '../../editor';
import { KeyHold } from '../../workspace';
import { pageKeyOf } from '../page-menu/page-keys';
import type { TKiokuSection } from '../settings/settings-sections';
import { menuCommandOf, otherCommandOf, type TShellCommand } from '../shortcuts';

/**
 * One app window: which place it shows, the open workspace, Home above the workspaces or Kioku settings, the app's
 * own, and ⌘K, which every place has. It outlives the workspaces the window opens, so Kioku settings and ⌘K work with
 * none open. Home and Kioku settings show over the workspace, which stays as it is underneath, and back goes to where
 * the person came from. See docs/decisions/home.md and docs/decisions/personal-state-stays-on-the-device.md.
 */
export class WindowCx {
	/** What the window shows. Not kept, so the app opens on the workspace, or on Home without one. */
	readonly $place = createState<TWindowPlace>('home');
	/** The section Kioku settings shows, and its part, such as a category of Components */
	readonly $kiokuSettings = createState<{ section: TKiokuSection; part: string | null }>({
		section: 'preferences',
		part: null
	});
	/** The setting a link landed on in Kioku settings, which it brings into view and highlights for a moment */
	readonly $settingsFocus = createState<TSettingFocus | null>(null);
	/** Where Kioku settings' back goes: the place it was opened from */
	readonly $settingsBack = createState<'workspace' | 'home'>('home');
	readonly $isPaletteOpen = createState(false);

	private hasWorkspace = false;
	/** The open workspace's shell, which runs the commands that aren't the window's, see `attach` */
	private workspaceRun: ((command: TShellCommand) => void) | null = null;
	/** Keys typed after ⌘K opened search, before its field shows to take them */
	private paletteKeys: KeyHold | null = null;
	private paletteTyped = '';

	/**
	 * Tells the window a workspace opened or closed: one that opens shows, and without one Home and Kioku settings are
	 * the places left, with back from Kioku settings going Home
	 */
	setWorkspaceOpen(isOpen: boolean): void {
		this.hasWorkspace = isOpen;
		if (isOpen) {
			this.$place.set('workspace');
			return;
		}
		this.$settingsBack.set('home');
		if (this.$place.get() === 'workspace') {
			this.$place.set('home');
		}
	}

	/** Shows Home over the workspace, which stays as it is underneath */
	showHome(): void {
		this.$place.set('home');
	}

	/** Goes to the open workspace's current tab, from Home or Kioku settings; nothing without one */
	showWorkspace(): void {
		if (this.hasWorkspace) {
			this.$place.set('workspace');
		}
	}

	/**
	 * Shows Kioku settings, on `section` or the one it showed last, and back then goes to the place it came from. `focus`
	 * names a setting to bring into view and highlight, `part` a part of the section, such as a category of Components.
	 */
	openSettings(section?: TKiokuSection, at?: { focus?: string; part?: string }): void {
		const place = this.$place.get();
		if (place !== 'settings') {
			this.$settingsBack.set(place === 'workspace' ? 'workspace' : 'home');
			this.$place.set('settings');
		}
		if (section != null) {
			this.$kiokuSettings.set({ section, part: at?.part ?? null });
		}
		this.$settingsFocus.set(at?.focus != null ? { id: at.focus, at: Date.now() } : null);
	}

	/** Back from Home to the workspace, or from Kioku settings to where it was opened from. Answers whether it moved. */
	back(): boolean {
		const place = this.$place.get();
		if (place === 'settings') {
			this.$place.set(
				this.$settingsBack.get() === 'workspace' && this.hasWorkspace ? 'workspace' : 'home'
			);
			return true;
		}
		if (place === 'home' && this.hasWorkspace) {
			this.$place.set('workspace');
			return true;
		}
		return false;
	}

	/**
	 * Hands the commands that aren't the window's to the open workspace's shell, while it is mounted; answers how to stop
	 */
	attach(run: (command: TShellCommand) => void): () => void {
		this.workspaceRun = run;
		return () => {
			if (this.workspaceRun === run) {
				this.workspaceRun = null;
			}
		};
	}

	/**
	 * Runs a menu command or a shortcut, from the menu, the keys or ⌘K: the window's own, ⌘K, ⌘, and Keyboard Shortcuts,
	 * in every place, and while Home or Kioku settings shows, back to where the person came from, ⌘W closing Kioku
	 * settings as it closes a Mac app's Settings window, and no forward, which they have nowhere to go. The rest is the
	 * workspace's. Answers whether anything ran it.
	 */
	run(command: TShellCommand): boolean {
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
			default:
		}
		const place = this.$place.get();
		if (place !== 'workspace') {
			if (command === 'back' || (command === 'close_tab' && place === 'settings')) {
				this.back();
				return true;
			}
			if (command === 'forward') {
				return true;
			}
		}
		if (this.workspaceRun == null) {
			return false;
		}
		this.workspaceRun(command);
		return true;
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
		// Escape and ⌘[ leave Home and Kioku settings before the hidden workspace's own keys, such as a floating bar's
		// Escape, which would leave it changed underneath
		const onLeaveKey = (e: KeyboardEvent): void => {
			if (this.$place.get() === 'workspace') {
				return;
			}
			const isEscape = e.key === 'Escape' && !hasEscapeOfItsOwn(e.target);
			if ((isEscape || otherCommandOf(e) === 'back') && this.back()) {
				e.preventDefault();
				e.stopPropagation();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		window.addEventListener('keydown', onLeaveKey, { capture: true });
		const unlistenMenu = onAppMenu((command) => this.run(command));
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
			window.removeEventListener('keydown', onLeaveKey, { capture: true });
			unlistenMenu();
			unlistenPalette();
		};
	}
}

/** The places a window shows: a workspace, Home above the workspaces, or Kioku settings */
export type TWindowPlace = 'workspace' | 'home' | 'settings';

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

/** Whether `target` closes or clears with Escape itself: a menu, a dialog, a list or a text field */
function hasEscapeOfItsOwn(target: EventTarget | null): boolean {
	return (
		isTypingTarget(target) ||
		(target instanceof Element &&
			target.closest('[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]') !=
				null)
	);
}
