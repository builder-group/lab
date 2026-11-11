import type { CopiedParts, DiagramDoc, Point } from '@/modules/diagram';
import type { DiagramEditor } from './useDiagramEditor';

/** What commands can ask of the page around the canvas. */
export interface EditorUi {
	notify: (message: string) => void;
	zoomBy: (factor: number) => void;
	setZoom: (scale: number) => void;
	fitToView: (target?: DiagramDoc) => void;
	resetView: () => void;
	openDialog: (dialog: EditorDialog) => void;
	openDiagram: (id: string) => void;
	newDiagram: () => void;
	stopSimulating: () => void;
	pasteParts: (parts: CopiedParts) => void;
	pasteImage: (dataUrl: string) => void;
	isSimulating: boolean;
	isSelectMode: boolean;
	setSelectMode: (on: boolean) => void;
	cancelPlacing: () => boolean;
	focusInspector: () => void;
	isBoardLayout: boolean;
	setBoardLayout: (on: boolean, focus?: { nodeId?: string; boardId?: string }) => void;
	openSchedules: (tab: 'cables' | 'protection' | 'materials') => void;
	restartTour: () => void;
}

export interface ConfirmAction {
	label: string;
	variant?: 'primary' | 'danger' | 'secondary';
	run: () => void;
}

export type EditorDialog =
	| { kind: 'shortcuts' }
	| { kind: 'open' }
	| { kind: 'saveAs' }
	| { kind: 'costs' }
	| { kind: 'supplies' }
	| { kind: 'export'; step?: 'schedules'; offered?: ('cables' | 'protection' | 'materials')[] }
	| { kind: 'versions' }
	| { kind: 'replaceComponent'; nodeId: string }
	| { kind: 'setConnector'; nodeId: string }
	| { kind: 'saveComponent'; nodeId: string }
	| { kind: 'templates'; wizard?: boolean }
	| { kind: 'generate' }
	| { kind: 'calculator'; slug: string }
	| { kind: 'confirm'; title: string; body: string; actions: ConfirmAction[] }
	| { kind: 'runLengths' }
	| { kind: 'buildSystem' }
	| { kind: 'questions' }
	| { kind: 'buildBank'; seedNodeId?: string }
	| { kind: 'buildArray'; seedNodeId?: string }
	| { kind: 'buildBoard'; center?: Point }
	| { kind: 'checks' }
	| { kind: 'splice'; wireId: string; point: Point };

export interface CommandContext {
	editor: DiagramEditor;
	ui: EditorUi;
	/** What the command acts on: the selection, or what was right-clicked. */
	nodeIds: string[];
	wireIds: string[];
	/** True when run from a right-click menu on one thing, rather than on the selection. */
	fromMenu: boolean;
	/** Where the right-click was, on the canvas. */
	point: Point | null;
	event: KeyboardEvent | null;
}

export type CheatsheetSection = 'Edit' | 'File' | 'Tools' | 'Panels' | 'Transform' | 'Arrange' | 'View' | 'Layout' | 'Zoom';

export interface EditorCommand {
	id: string;
	label: string | ((context: CommandContext) => string);
	run: (context: CommandContext) => void;
	/** Keys that trigger it. The first is the one shown. One with modifiers beats a bare key. */
	shortcut?: string | string[];
	/** Shown in menus and the cheatsheet, but left to something other than the key handler. */
	shortcutIsDisplayOnly?: boolean;
	/** Row in the `?` cheatsheet. */
	section?: CheatsheetSection;
	/** Words for the cheatsheet when they differ from the menu label. */
	cheatsheetLabel?: string;
	enabled?: (context: CommandContext) => boolean;
	checked?: (context: CommandContext) => boolean;
	/** Whether a menu shows it at all. */
	visible?: (context: CommandContext) => boolean;
	danger?: boolean;
	whileSimulating?: boolean;
	/** Keeps its key in the board layout view, which has its own for everything else. */
	whileBoardLayout?: boolean;
}

export const isMac = (): boolean =>
	typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');

const KEY_LABELS: Record<string, string> = {
	plus: '+',
	minus: '-',
	escape: 'Esc',
	enter: 'Enter',
	arrowleft: '←',
	arrowright: '→',
	arrowup: '↑',
	arrowdown: '↓'
};

/** How a shortcut is written for people: ⌘⇧Z on a Mac, Ctrl+Shift+Z elsewhere. */
export function formatShortcut(shortcut: string, mac = isMac()): string {
	const tokens = shortcut.split('+').filter(Boolean);
	const parts = tokens.map((token) => {
		if (token === 'mod') return mac ? '⌘' : 'Ctrl';
		if (token === 'shift') return mac ? '⇧' : 'Shift';
		if (token === 'alt') return mac ? '⌥' : 'Alt';
		if (token === 'delete') return mac ? '⌫' : 'Del';
		return KEY_LABELS[token] ?? token.toUpperCase();
	});
	return mac ? parts.join('') : parts.join('+');
}

const CODE_BY_KEY: Record<string, string> = {
	'[': 'BracketLeft',
	']': 'BracketRight',
	'<': 'Comma',
	'>': 'Period'
};

type KeyEventLike = Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>;

function keyMatches(token: string, event: KeyEventLike, hasModifiers: boolean): boolean {
	const key = event.key.toLowerCase();
	if (token === 'plus') return key === '+' || key === '=';
	if (token === 'minus') return key === '-' || key === '_';
	if (token === 'delete') return key === 'delete' || key === 'backspace';
	if (key === token) return true;
	// Option changes the character a key types on a Mac, and shift the bracket's.
	if (!hasModifiers) return false;
	if (CODE_BY_KEY[token] === event.code) return true;
	if (/^[a-z]$/.test(token)) return event.code === `Key${token.toUpperCase()}`;
	return /^[0-9]$/.test(token) && event.code === `Digit${token}`;
}

/**
 * Shortcuts read like "mod+shift+z". A bare key ignores shift, so "f" still
 * fires with shift held unless a "shift+f" command exists. With ctrl or cmd, shift must match.
 */
export function matchesShortcut(shortcut: string, event: KeyEventLike): boolean {
	const tokens = shortcut.split('+').filter(Boolean);
	const key = tokens[tokens.length - 1] ?? '';
	const wantsMod = tokens.includes('mod');
	const wantsAlt = tokens.includes('alt');
	const wantsShift = tokens.includes('shift');
	if (wantsMod !== (event.metaKey || event.ctrlKey)) return false;
	if (wantsAlt !== event.altKey) return false;
	if (wantsShift && !event.shiftKey) return false;
	if (wantsMod && !wantsShift && event.shiftKey) return false;
	const isShiftedSymbol = key === '<' || key === '>' || key === '?';
	return keyMatches(key, event, wantsMod || wantsAlt || (wantsShift && !isShiftedSymbol));
}

export function shortcutsOf(command: EditorCommand): string[] {
	if (!command.shortcut) return [];
	return typeof command.shortcut === 'string' ? [command.shortcut] : command.shortcut;
}

export function findCommandForKey(commands: EditorCommand[], event: KeyEventLike): EditorCommand | null {
	const matches = (shortcut: string): boolean => matchesShortcut(shortcut, event);
	const listening = commands.filter((command) => !command.shortcutIsDisplayOnly);
	return (
		listening.find((command) => shortcutsOf(command).some((shortcut) => shortcut.includes('shift+') && matches(shortcut))) ??
		listening.find((command) => shortcutsOf(command).some(matches)) ??
		null
	);
}

export const commandLabel = (command: EditorCommand, context: CommandContext): string =>
	typeof command.label === 'function' ? command.label(context) : command.label;

export const isCommandEnabled = (command: EditorCommand, context: CommandContext): boolean =>
	command.enabled ? command.enabled(context) : true;

export const shownShortcut = (command: EditorCommand): string | null => {
	const [first] = shortcutsOf(command);
	return first ? formatShortcut(first) : null;
};
