import type { Node } from 'prosemirror-model';
import { Selection, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { TDateRange } from '@/lib';
import { MenuCatalog } from '../chrome/catalog';
import { LinkSearch } from '../chrome/LinkSearch';
import { SlashMenuCx } from '../chrome/SlashMenuCx';
import type { TMentionDays } from '../inline/DateMention';
import { BUILT_IN_INLINES } from '../inline/inline';
import { KernelEditorCx } from '../KernelEditorCx';
import type { TMarkdownHost } from '../markdown/host';
import { blockAttrs, markType } from '../model/schema';
import type { TBlockHost } from '../spec/host';
import type { BlockRegistry } from '../spec/registry';
import type { TBlockPartProps } from '../spec/types';
import { BlockPortals } from '../view/BlockPortals';

/**
 * A page open in the editor as the app opens it, for tests that act as a person does: through the commands a block's
 * React parts get, the `/` menu and typing, then reading what the editor saved. Nothing renders React, so a part's
 * commands are taken from what the editor hands its parts. Tests using it run in `happy-dom`.
 */
export async function openEditor(
	text: string,
	options: { host: TMarkdownHost; registry: BlockRegistry; hasTitleKey?: () => boolean }
): Promise<TTestEditor> {
	const { host, registry, hasTitleKey } = options;
	const portals = new BlockPortals();
	const slash = new SlashMenuCx(registry, new MenuCatalog(registry, BUILT_IN_INLINES));
	const search = new LinkSearch();
	const editor = new KernelEditorCx({
		registry,
		host,
		rememberAs: null,
		label: 'Page text',
		plugins: [search.plugin(), slash.plugin()],
		isReadOnly: () => false,
		hasTitleKey,
		onChange: () => undefined,
		onSaveRefused: (error) => {
			throw error;
		},
		onError: (error) => {
			throw error;
		},
		views: { host: BLOCK_HOST, portals, imageUrl: (src) => src }
	});
	const root = document.createElement('div');
	document.body.append(root);
	editor.mount(root, text);
	await editor.ready();
	const view = (editor as unknown as { view: EditorView }).view;
	// Parts reach the portals a microtask after their block is drawn
	const parts = async (): Promise<TPart[]> => {
		await Promise.resolve();
		return portals.$items.get() as unknown as TPart[];
	};

	return {
		view,
		kinds: () => {
			const kinds: string[] = [];
			view.state.doc.forEach((node) => kinds.push(blockAttrs(node).kind));
			return kinds;
		},
		part: async (kind, index = 0) => {
			const found = (await parts()).filter(
				(part) => part.dom.closest<HTMLElement>('.kk-block')?.dataset['kind'] === kind
			)[index];
			if (found == null) {
				throw new Error(`No part of a ${kind} block`);
			}
			return found.props;
		},
		inline: async (name, index = 0) => {
			const found = (await parts()).filter((part) => part.dom.matches(INLINE_CLASSES[name]))[index];
			if (found == null) {
				throw new Error(`No ${name}`);
			}
			return found.props as unknown as TInlineParts[typeof name];
		},
		caret: (after) => {
			const { doc } = view.state;
			const selection =
				after != null ? TextSelection.create(doc, textEnd(doc, after)) : Selection.atEnd(doc);
			view.dispatch(view.state.tr.setSelection(selection));
		},
		caretBefore: (text) => {
			const at = textEnd(view.state.doc, text) - text.length;
			view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
		},
		type: (typed) => {
			for (const char of typed) {
				const { from, to } = view.state.selection;
				const isHandled = view.someProp('handleTextInput', (handle) =>
					handle(view, from, to, char, () => view.state.tr.insertText(char, from, to))
				);
				if (isHandled !== true) {
					view.dispatch(view.state.tr.insertText(char, from, to));
				}
			}
		},
		press: (keys) => {
			const event = keyEvent(keys);
			if (view.someProp('handleKeyDown', (handle) => handle(view, event)) !== true) {
				throw new Error(`Nothing handled ${keys}`);
			}
		},
		pick: (id) => {
			const entry = slash.catalog().find((item) => item.id === id);
			if (entry == null || slash.$menu.get() == null) {
				throw new Error(`The / menu isn't open with ${id}`);
			}
			slash.run(entry);
		},
		choose: (node, value) => {
			if (search.$query.get() == null) {
				throw new Error('No page search or mention menu is open');
			}
			search.pick(node, value);
		},
		color: (text, attrs) => {
			const from = textEnd(view.state.doc, text) - text.length;
			view.dispatch(
				view.state.tr.addMark(from, from + text.length, markType('color').create(attrs))
			);
		},
		saved: async () => {
			await editor.settle();
			return editor.currentText() ?? text;
		}
	};
}

export interface TTestEditor {
	view: EditorView;
	/** The kinds of the page's top-level blocks, such as `text` or `image` */
	kinds: () => string[];
	/** What a block's React parts get, the `index`th block of `kind` on the page: its attributes and commands */
	part: (kind: string, index?: number) => Promise<TBlockPart>;
	/** What an inline part gets, a date's picker or an equation's field: its value and the change it makes */
	inline: <K extends keyof TInlineParts>(name: K, index?: number) => Promise<TInlineParts[K]>;
	/** Puts the caret after the first text reading `after`, or at the end of the page */
	caret: (after?: string) => void;
	/** Puts the caret before the first text reading `text` */
	caretBefore: (text: string) => void;
	/** Types `typed` at the caret, key by key, as input rules and menus see typing */
	type: (typed: string) => void;
	/** Presses keys at the caret through the editor's keys, in ProseMirror's notation such as `Enter` or `Mod-Alt-4` */
	press: (keys: string) => void;
	/** Picks the `/` menu's entry `id`, such as `h2`, in the menu typing `/` opened */
	pick: (id: string) => void;
	/** Picks a page or a date in the page search or the mention menu that typing `[[` or `@` opened */
	choose: (node: 'wiki_link' | 'date_mention', value: string | null) => void;
	/** Gives the first text reading `text` a color or background, as the selection toolbar's colors do */
	color: (text: string, attrs: { color?: string; background?: string }) => void;
	/** Saves what changed and answers the page's text */
	saved: () => Promise<string>;
}

export type TBlockPart = Omit<TBlockPartProps, 'host' | 'pagePath' | 'readOnly'>;

/** What each inline part gets: a date mention its days, an equation its TeX, and the change each makes */
interface TInlineParts {
	date: TMentionDays & { onChange: (days: TDateRange | null) => void };
	math: { value: string; onChange: (next: string) => void };
}

interface TPart {
	dom: HTMLElement;
	props: TBlockPart;
}

const INLINE_CLASSES = { date: '.kioku-date-mention', math: '.kioku-math-inline' };

const BLOCK_HOST: TBlockHost = {
	openLink: () => undefined,
	openUrl: () => undefined,
	watchLinkIcon: () => () => undefined,
	DatabaseView: () => null,
	// Only parts read and write a block's settings, and nothing renders them here
	blockSettings: () => Promise.reject(new Error('No block settings in unit tests')),
	withBlockSettings: () => Promise.reject(new Error('No block settings in unit tests'))
};

// Key codes for the keys whose `key` a modifier changes on macOS, which keymaps then read by their code
const KEY_CODES: Record<string, number> = {
	Backspace: 8,
	Tab: 9,
	Enter: 13,
	Escape: 27,
	Delete: 46
};

/** A keydown of `keys` in ProseMirror's notation, `Mod` being ⌘ on macOS and Ctrl elsewhere */
function keyEvent(keys: string): KeyboardEvent {
	const parts = keys.split('-');
	const key = parts.pop() ?? '';
	const mods = new Set(parts);
	const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
	const isDigit = /^\d$/.test(key);
	const isLetter = /^[a-z]$/i.test(key);
	return new KeyboardEvent('keydown', {
		key,
		code: isDigit ? `Digit${key}` : isLetter ? `Key${key.toUpperCase()}` : key,
		keyCode: isDigit || isLetter ? key.toUpperCase().charCodeAt(0) : (KEY_CODES[key] ?? 0),
		metaKey: mods.has('Meta') || (mods.has('Mod') && isMac),
		ctrlKey: mods.has('Ctrl') || (mods.has('Mod') && !isMac),
		altKey: mods.has('Alt'),
		shiftKey: mods.has('Shift'),
		bubbles: true,
		cancelable: true
	});
}

/** The position after the first text reading `text` */
function textEnd(doc: Node, text: string): number {
	let at: number | null = null;
	doc.descendants((node, pos) => {
		if (at == null && node.isText && node.text?.includes(text) === true) {
			at = pos + node.text.indexOf(text) + text.length;
		}
		return at == null;
	});
	if (at == null) {
		throw new Error(`No text "${text}"`);
	}
	return at;
}
