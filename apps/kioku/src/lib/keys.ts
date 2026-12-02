/*
 * Shortcuts as people read them. Each surface keeps its keys in one table that both its key handling and its hints
 * read, in ProseMirror's notation such as `Shift-Mod-p`; these write them as macOS menus do, ⇧⌘P, and Settings lists
 * the tables' rows.
 */

/** A shortcut as Settings lists it: what it does, and its keys as macOS writes them */
export interface TShortcutRow {
	label: string;
	/** Each way to press it, such as ⌘K and ⌘P for Search */
	keys: string[];
	/** Markdown typed at the start of a line that does the same, such as `#` for Heading 1 */
	typed?: string;
}

/** Shortcuts under one heading in Settings, such as Text */
export interface TShortcutGroup {
	title: string;
	rows: TShortcutRow[];
}

/** Keys in ProseMirror's notation, such as `Shift-Mod-ArrowUp`, as macOS menus write them: modifiers first, ⇧⌘↑ */
export function keysLabel(keys: string): string {
	// A `-` key ends the notation with an empty part, as in `Mod--`
	const parts = keys.endsWith('--') ? [...keys.slice(0, -2).split('-'), '-'] : keys.split('-');
	const key = parts.pop() ?? '';
	const modifiers = new Set(parts.map((part) => MODIFIERS[part] ?? part));
	const shown = MODIFIER_ORDER.filter((modifier) => modifiers.has(modifier)).join('');
	return `${shown}${KEY_NAMES[key] ?? (key.length === 1 ? key.toUpperCase() : key)}`;
}

/** ⌘, with ⇧ when `shift` is set, and the key at `code`, as `KeyboardEvent.code` names it, in ProseMirror's notation */
export function modKeys(code: string, shift = false): string {
	const key = CODE_KEYS[code] ?? code.replace(/^Key|^Digit/, '').toLowerCase();
	return `${shift ? 'Shift-' : ''}Mod-${key}`;
}

// macOS writes modifiers in this order: ⌃⌥⇧⌘
const MODIFIER_ORDER = ['⌃', '⌥', '⇧', '⌘'];

const MODIFIERS: Record<string, string> = {
	Ctrl: '⌃',
	Control: '⌃',
	Alt: '⌥',
	Shift: '⇧',
	Mod: '⌘',
	Cmd: '⌘',
	Meta: '⌘'
};

// Keys with a name of their own, as macOS menus show them
const KEY_NAMES: Record<string, string> = {
	ArrowUp: '↑',
	ArrowDown: '↓',
	ArrowLeft: '←',
	ArrowRight: '→',
	Enter: '↵',
	Backspace: '⌫',
	Delete: '⌦',
	Escape: 'Esc',
	Tab: '⇥',
	Space: 'Space'
};

// The key each code names that isn't a letter or digit: `Comma` is `,`
const CODE_KEYS: Record<string, string> = {
	Backslash: '\\',
	BracketLeft: '[',
	BracketRight: ']',
	Comma: ',',
	Period: '.',
	Slash: '/',
	Semicolon: ';',
	Quote: "'",
	Minus: '-',
	Equal: '=',
	Backquote: '`'
};
