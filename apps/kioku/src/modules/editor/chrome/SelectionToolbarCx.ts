import { createState } from 'feature-state';
import type { MarkType } from 'prosemirror-model';
import {
	Plugin,
	PluginKey,
	TextSelection,
	type EditorState,
	type Transaction
} from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { blockAttrs, isTextLine, linkTo, markType, nodeType } from '../model/schema';
import { blockAround, selectionRange } from '../ops/blocks';
import { clearFormatting, colorText, MARK_KEYS } from '../ops/marks';
import type { BlockChromeCx } from './block/BlockChromeCx';
import type { MenuCatalog, TMenuEntry } from './catalog';
import type { TColor, TColorAttrs } from './colors';
import { contentBounds, type TBox } from './placement';

/**
 * Notion's toolbar over selected text: Turn into, bold, italic, underline, strikethrough, code, link, color and clear
 * formatting. The popup, `SelectionToolbar`, reads `$toolbar` and acts through this class. It shows once the mouse is
 * up, or at once for a selection made with the keyboard, and hides while blocks are selected or the text is code. The
 * editor keeps focus, so the selection stays; only the link field takes it.
 */
export class SelectionToolbarCx {
	readonly $toolbar = createState<TSelectionToolbar | null>(null);
	/** The toolbar shows its link field, which searches pages and takes a web address, in place of its buttons */
	readonly $isLinkOpen = createState(false);
	private editor: EditorView | null = null;
	private isPressed = false;

	constructor(
		private readonly blocks: BlockChromeCx,
		private readonly menus: MenuCatalog
	) {}

	/** Adds a mark to the selected text, or takes it off when all of it has it, like Notion's buttons */
	toggleMark(name: TToolbarMark): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const type = markType(name);
		const { from, to } = view.state.selection;
		const tr = view.state.tr;
		if (hasMark(view.state, type)) {
			tr.removeMark(from, to, type);
		} else {
			tr.addMark(from, to, type.create());
		}
		view.dispatch(tr);
	}

	/**
	 * Opens the link field for the selected text, as the toolbar's link button and ⌘K do; `false` when no text is
	 * selected, so ⌘K searches instead
	 */
	openLink(): boolean {
		this.show();
		if (this.$toolbar.get() == null) {
			return false;
		}
		this.$isLinkOpen.set(true);
		return true;
	}

	/** Selects the text of a link from `from` to `to` and opens its field, as the link's card's Edit does */
	editLink(from: number, to: number): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
		view.focus();
		this.openLink();
	}

	closeLink(): void {
		this.$isLinkOpen.set(false);
		this.editor?.focus();
	}

	/**
	 * Links the selected text to a web address, as one step; `title`, from the link field's Link title, replaces the
	 * text first, keeping its marks, and stays selected
	 */
	setLink(href: string, title?: string): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const type = markType('link');
		const { from, to } = view.state.selection;
		const tr = view.state.tr;
		const end = retitle(tr, from, to, title);
		tr.removeMark(from, end, type).addMark(from, end, type.create({ url: href.trim() }));
		if (end !== to) {
			tr.setSelection(TextSelection.create(tr.doc, from, end));
		}
		view.dispatch(tr);
		this.closeLink();
	}

	/** Links the selected text to a page, as `[[Page|selected text]]`, or `[[Page|title]]` given Link title */
	linkPage(value: string, title?: string): void {
		const view = this.editor;
		const link = linkTo(value);
		if (view == null || link == null) {
			return;
		}
		const { from, to } = view.state.selection;
		const label = (title ?? view.state.doc.textBetween(from, to, ' ')).trim();
		const node = nodeType('wiki_link').create({ ...link, label: label !== '' ? label : null });
		view.dispatch(view.state.tr.replaceWith(from, to, node));
		this.closeLink();
	}

	/** Takes the link off the selected text */
	removeLink(): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const { from, to } = view.state.selection;
		view.dispatch(view.state.tr.removeMark(from, to, markType('link')));
		this.closeLink();
	}

	/** A text color or a background, `[text]{color=red}`, keeping the span's other entries; it replaces `==` */
	setColor(key: 'color' | 'background', color: TColor): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const { from, to } = view.state.selection;
		view.dispatch(colorText(view.state.tr, from, to, key, color));
	}

	/** Notion's Tx: the selected text without its formatting and colors, keeping its links */
	clearFormatting(): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const { from, to } = view.state.selection;
		view.dispatch(clearFormatting(view.state.tr, from, to));
	}

	/** Turns the blocks the selection is in into `spec` */
	turnInto(spec: TMenuEntry): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const { from, to } = view.state.selection;
		const range = selectionRange(view.state.doc, from, to);
		if (range != null) {
			this.blocks.actions.turnInto(range, spec);
		}
	}

	plugin(): Plugin {
		return new Plugin({
			key: TOOLBAR_KEY,
			view: (view) => {
				this.editor = view;
				// Hidden while the mouse selects, shown once it lets go
				const onDown = (event: MouseEvent): void => {
					if (event.target instanceof Node && view.dom.contains(event.target)) {
						this.isPressed = true;
						this.$toolbar.set(null);
					}
				};
				const onUp = (): void => {
					if (this.isPressed) {
						this.isPressed = false;
						// After ProseMirror read the selection the mouse made
						requestAnimationFrame(() => this.show());
					}
				};
				document.addEventListener('mousedown', onDown, true);
				document.addEventListener('mouseup', onUp, true);
				return {
					update: () => this.show(),
					destroy: () => {
						document.removeEventListener('mousedown', onDown, true);
						document.removeEventListener('mouseup', onUp, true);
						if (this.editor === view) {
							this.editor = null;
							this.$toolbar.set(null);
						}
					}
				};
			},
			props: {
				handleDOMEvents: {
					// ⌘K, which the window sends here first, see `LINK_KEY_EVENT`
					[LINK_KEY_EVENT]: (_view, event) => {
						if (!this.openLink()) {
							return false;
						}
						event.preventDefault();
						return true;
					},
					focus: () => {
						this.show();
						return false;
					},
					// Typing a link's address takes focus into the toolbar, which keeps it
					blur: (_view, event) => {
						if (!isInToolbar(event.relatedTarget)) {
							this.$toolbar.set(null);
						}
						return false;
					}
				}
			}
		});
	}

	private show(): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const { state } = view;
		const { selection } = state;
		const isFocused = view.hasFocus() || isInToolbar(document.activeElement);
		const isText =
			selection instanceof TextSelection && !selection.empty && isTextLine(selection.$from.parent);
		if (
			!view.editable ||
			!isFocused ||
			this.isPressed ||
			!isText ||
			this.blocks.selection.selected() != null
		) {
			if (this.$toolbar.get() != null) {
				this.$toolbar.set(null);
				this.$isLinkOpen.set(false);
			}
			return;
		}
		const { from, to } = selection;
		const range = selectionRange(state.doc, from, to);
		if (this.$toolbar.get()?.key !== `${from}:${to}`) {
			this.$isLinkOpen.set(false);
		}
		const start = view.coordsAtPos(from);
		const end = view.coordsAtPos(to, -1);
		const lineEnd = view.coordsAtPos(selection.$to.end(), -1);
		const block = blockAround(state.doc, from);
		const attrs = block != null ? blockAttrs(block.node) : null;
		const marks = {} as Record<TToolbarMark, boolean>;
		for (const name of TOOLBAR_MARKS) {
			marks[name] = hasMark(state, markType(name));
		}
		const color = firstMark(state, markType('color'));
		this.$toolbar.set({
			key: `${from}:${to}`,
			line: {
				top: Math.min(start.top, end.top),
				bottom: Math.max(start.bottom, end.bottom),
				left: start.left
			},
			textBottom: Math.max(start.bottom, end.bottom, lineEnd.bottom),
			bounds: contentBounds(view.dom),
			marks,
			link: String(firstMark(state, markType('link'))?.['url'] ?? ''),
			text: state.doc.textBetween(from, to, ' '),
			color:
				color != null
					? {
							color: (color['color'] as string | null) ?? null,
							background: (color['background'] as string | null) ?? null
						}
					: null,
			block: attrs != null ? this.menus.entryOf(attrs.kind, attrs.data) : null,
			targets:
				range != null ? this.blocks.actions.turnIntoTargets(range) : this.menus.turnIntoTargets()
		});
	}
}

export interface TSelectionToolbar {
	/** Changes with the selection, so open dropdowns close */
	key: string;
	/** The selected text's lines, in viewport coordinates */
	line: { top: number; bottom: number; left: number };
	/** The bottom of the line of text the selection ends in, below its last wrapped line */
	textBottom: number;
	bounds: TBox;
	marks: Record<TToolbarMark, boolean>;
	/** The selected text's link, empty without one */
	link: string;
	/** The selected text, which the link field's Link title shows */
	text: string;
	color: TColorAttrs | null;
	/** The block the selection starts in */
	block: TMenuEntry | null;
	targets: TMenuEntry[];
}

/**
 * ⌘K with text selected links it, as in Notion; without, it searches. The window sends this cancelable event to the
 * focused element before it opens search, and an editor with selected text cancels it and opens the link field. The
 * app menu's accelerator owns ⌘K in the app, so the editor never sees the key itself.
 */
export const LINK_KEY_EVENT = 'kioku-link-key';

/** ⌘K, the app menu's Search, which links selected text, see `LINK_KEY_EVENT` */
export const LINK_KEYS = 'Mod-k';

/** The marks the toolbar's buttons set, by the schema's names */
export type TToolbarMark = (typeof MARK_KEYS)[number]['mark'];

const TOOLBAR_MARKS = MARK_KEYS.map((key) => key.mark);
const TOOLBAR_KEY = new PluginKey('kioku-selection-toolbar');

/** Whether all selected text has a mark */
function hasMark(state: EditorState, type: MarkType): boolean {
	const { from, to } = state.selection;
	let hasText = false;
	let isEvery = true;
	state.doc.nodesBetween(from, to, (node) => {
		if (node.isText) {
			hasText = true;
			isEvery &&= type.isInSet(node.marks) != null;
		}
	});
	return hasText && isEvery;
}

/** The attrs of the first selected text's mark of a type */
function firstMark(state: EditorState, type: MarkType): Record<string, unknown> | null {
	const { from, to } = state.selection;
	let attrs: Record<string, unknown> | null = null;
	state.doc.nodesBetween(from, to, (node) => {
		if (attrs == null && node.isText) {
			attrs = type.isInSet(node.marks)?.attrs ?? null;
		}
		return attrs == null;
	});
	return attrs;
}

/**
 * Replaces the text from `from` to `to` with `title`, keeping the marks across it, when `title` says something else;
 * returns where the text ends now
 */
function retitle(tr: Transaction, from: number, to: number, title: string | undefined): number {
	const text = title?.trim() ?? '';
	if (text === '' || text === tr.doc.textBetween(from, to, ' ')) {
		return to;
	}
	tr.insertText(text, from, to);
	return from + text.length;
}

function isInToolbar(target: EventTarget | null): boolean {
	return target instanceof Element && target.closest('[data-selection-toolbar]') != null;
}
