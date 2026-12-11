import { MENU_SHORTCUTS, type AppMenu } from '@/environment';
import { keysLabel, modKeys, type TShortcutGroup, type TShortcutRow } from '@/lib';
import { PAGE_KEYS, type TPageKey } from './page-menu/page-keys';

/*
 * The shell's keys: the app menu's, whose shortcuts Rust gives its items (`app/menu.rs`), and those without a menu
 * item. `ShellCx` reads them from keydown, matched on the physical key so they work the same on every keyboard layout,
 * and Settings › Shortcuts lists them from here with the page's and the editor's.
 */

/** A menu command, or a shortcut that has no menu item */
export type TShellCommand = AppMenu | 'back' | 'forward' | { tab: number };

/** What each app menu item does, as Settings names it; Rust's menu has the macOS menu's words */
const MENU_NAMES: Record<AppMenu, string> = {
	new_page: 'New page',
	new_tab: 'New tab',
	search: 'Search',
	save_version: 'Save version',
	close_tab: 'Close tab',
	reopen_closed_tab: 'Reopen closed tab',
	toggle_sidebar: 'Show or hide the sidebar',
	show_changes: 'Versions',
	toggle_page_panel: 'Page info',
	toggle_text_mode: 'Edit as Markdown or YAML',
	next_tab: 'Next tab',
	previous_tab: 'Previous tab',
	open_settings: 'Kioku settings',
	close_workspace: 'Close workspace',
	find: 'Find in page',
	show_shortcuts: 'Keyboard shortcuts'
};

/** ⌘[ and ⌘] like Notion, and ⌃Tab and ⌃⇧Tab like browsers, beside the menu's ⇧⌘[ and ⇧⌘] */
const OTHER_KEYS: {
	command: 'back' | 'forward' | AppMenu;
	code: string;
	shift: boolean;
	ctrl: boolean;
}[] = [
	{ command: 'back', code: 'BracketLeft', shift: false, ctrl: false },
	{ command: 'forward', code: 'BracketRight', shift: false, ctrl: false },
	{ command: 'next_tab', code: 'Tab', shift: false, ctrl: true },
	{ command: 'previous_tab', code: 'Tab', shift: true, ctrl: true }
];

/** The app menu command `e` presses, `null` for another key */
export function menuCommandOf(e: KeyboardEvent): AppMenu | null {
	if (!e.metaKey || e.altKey || e.ctrlKey) {
		return null;
	}
	const shortcut = MENU_SHORTCUTS.find((s) => s.code === e.code && s.shift === e.shiftKey);
	return shortcut?.command ?? null;
}

/** A shortcut without a menu item that `e` presses, such as ⌘[ or ⌘1 to ⌘9 for a tab by its place */
export function otherCommandOf(e: KeyboardEvent): TShellCommand | null {
	if (e.altKey) {
		return null;
	}
	const found = OTHER_KEYS.find(
		(key) =>
			key.code === e.code &&
			key.shift === e.shiftKey &&
			(key.ctrl ? e.ctrlKey && !e.metaKey : e.metaKey && !e.ctrlKey)
	);
	if (found != null) {
		return found.command;
	}
	const digit = /^Digit([1-9])$/.exec(e.code)?.[1];
	return digit != null && e.metaKey && !e.ctrlKey && !e.shiftKey ? { tab: Number(digit) } : null;
}

/** The app's and the page's shortcuts as Settings lists them, each with every way to press it */
export function shellShortcuts(): TShortcutGroup[] {
	const general = new Map<string, string[]>();
	const add = (label: string, keys: string): void => {
		general.set(label, [...(general.get(label) ?? []), keys]);
	};
	for (const shortcut of MENU_SHORTCUTS) {
		add(MENU_NAMES[shortcut.command], keysLabel(modKeys(shortcut.code, shortcut.shift)));
	}
	for (const key of OTHER_KEYS) {
		const name =
			key.command === 'back'
				? 'Back'
				: key.command === 'forward'
					? 'Forward'
					: MENU_NAMES[key.command];
		const keys = key.ctrl
			? keysLabel(`${key.shift ? 'Shift-' : ''}Ctrl-${key.code}`)
			: keysLabel(modKeys(key.code, key.shift));
		add(name, keys);
	}
	add('Go to tab 1 to 9', `${keysLabel(modKeys('Digit1'))}–9`);
	// ⌘P searches too, as Notion's does
	add(MENU_NAMES.search, PAGE_KEYS.search.label);
	const pages = (Object.keys(PAGE_KEYS) as TPageKey[])
		.filter((key) => key !== 'search')
		.map((key): TShortcutRow => ({ label: PAGE_KEYS[key].name, keys: [PAGE_KEYS[key].label] }));
	return [
		{ title: 'General', rows: [...general].map(([label, keys]) => ({ label, keys })) },
		{ title: 'Pages', rows: pages }
	];
}
