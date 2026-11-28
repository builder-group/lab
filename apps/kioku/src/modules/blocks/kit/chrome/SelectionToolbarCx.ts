import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import type { MarkType } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, TextSelection, type EditorState } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import { createState } from 'feature-state';
import { blockSpecOf, turnIntoBlocks } from '../../registry';
import type { TBlockSpec } from '../../types';
import { pickColor, type TColor, type TColorAttrs } from '../attributes';
import { blockAround, selectionRange } from './block-ops';
import type { BlockChromeCx } from './BlockChromeCx';
import { contentBounds, type TBox } from './placement';

/**
 * Notion's toolbar over selected text: Turn into, bold, italic, strikethrough, code, link and colour. It shows once
 * the mouse is up, or at once for a selection made with the keyboard, and hides while blocks are selected or the
 * text is code. The editor keeps focus, so the selection stays; only the link field takes it.
 */
export class SelectionToolbarCx {
	readonly $toolbar = createState<TSelectionToolbar | null>(null);
	private view: EditorView | null = null;
	private isPointerDown = false;

	constructor(private readonly chrome: BlockChromeCx) {}

	// MARK: - Actions

	/** Adds a mark to the selected text, or takes it off when all of it has it, like Notion's buttons */
	toggleMark(name: TToolbarMark): void {
		const view = this.view;
		const type = view?.state.schema.marks[name];
		if (view == null || type == null) {
			return;
		}
		const { from, to } = view.state.selection;
		const tr = view.state.tr;
		if (hasMark(view.state, type)) {
			tr.removeMark(from, to, type);
		} else {
			tr.addMark(from, to, type.create());
		}
		view.dispatch(tr);
	}

	/** Links the selected text, or unlinks it with an empty address */
	setLink(href: string): void {
		const view = this.view;
		const type = view?.state.schema.marks['link'];
		if (view == null || type == null) {
			return;
		}
		const { from, to } = view.state.selection;
		const tr = view.state.tr.removeMark(from, to, type);
		if (href.trim() !== '') {
			tr.addMark(from, to, type.create({ href: href.trim() }));
		}
		view.dispatch(tr);
		view.focus();
	}

	/**
	 * Gives the selected text a text colour or a background, `[text]{color=red}`, keeping its other attributes.
	 * Like Notion's, it has one or the other, and a colour replaces a `==highlight==`.
	 */
	setColor(key: 'color' | 'background', color: TColor): void {
		const view = this.view;
		const type = view?.state.schema.marks['kioku_color'];
		const highlight = view?.state.schema.marks['highlight'];
		if (view == null || type == null) {
			return;
		}
		const { from, to } = view.state.selection;
		const tr = view.state.tr;
		if (highlight != null) {
			tr.removeMark(from, to, highlight);
		}
		view.state.doc.nodesBetween(from, to, (node, pos) => {
			if (!node.isText) {
				return true;
			}
			const start = Math.max(from, pos);
			const end = Math.min(to, pos + node.nodeSize);
			const current = type.isInSet(node.marks)?.attrs ?? { attributes: '' };
			const attrs = pickColor(current, key, color);
			if (attrs['color'] == null && attrs['background'] == null && attrs['attributes'] === '') {
				tr.removeMark(start, end, type);
			} else {
				tr.addMark(start, end, type.create(attrs));
			}
			return false;
		});
		view.dispatch(tr);
	}

	/** Turns the blocks the selection is in into `spec` */
	turnInto(spec: TBlockSpec): void {
		const view = this.view;
		if (view == null) {
			return;
		}
		const { from, to } = view.state.selection;
		const range = selectionRange(view.state.doc, from, to);
		if (range != null) {
			this.chrome.turnInto(range, spec);
		}
	}

	// MARK: - Showing

	private sync(): void {
		const view = this.view;
		if (view == null) {
			return;
		}
		const { state } = view;
		const { selection } = state;
		const isFocused = view.hasFocus() || isInToolbar(document.activeElement);
		const isText =
			selection instanceof TextSelection &&
			!selection.empty &&
			selection.$from.parent.type.spec.code !== true &&
			selection.$from.parent.isTextblock;
		if (
			!view.editable ||
			!isFocused ||
			this.isPointerDown ||
			!isText ||
			this.chrome.selected() != null
		) {
			if (this.$toolbar.get() != null) {
				this.$toolbar.set(null);
			}
			return;
		}
		const { from, to } = selection;
		const start = view.coordsAtPos(from);
		const end = view.coordsAtPos(to, -1);
		const block = blockAround(state.doc, from);
		const spec =
			block != null ? blockSpecOf(block.node, state.doc.resolve(block.pos).parent) : null;
		const link = state.schema.marks['link'];
		const color = state.schema.marks['kioku_color'];
		const marks = {} as Record<TToolbarMark, boolean>;
		for (const name of TOOLBAR_MARKS) {
			const type = state.schema.marks[name];
			marks[name] = type != null && hasMark(state, type);
		}
		this.$toolbar.set({
			key: `${from}:${to}`,
			line: {
				top: Math.min(start.top, end.top),
				bottom: Math.max(start.bottom, end.bottom),
				left: start.left
			},
			bounds: contentBounds(view.dom),
			marks,
			link: link != null ? String(firstMark(state, link)?.['href'] ?? '') : '',
			color: color != null ? ((firstMark(state, color) as TColorAttrs | null) ?? null) : null,
			block: spec,
			targets: turnIntoBlocks()
		});
	}

	plugin(): MilkdownPlugin {
		return $prose(
			() =>
				new Plugin({
					key: TOOLBAR_KEY,
					view: (view) => {
						this.view = view;
						// Hidden while the mouse selects, shown once it lets go
						const onDown = (event: MouseEvent): void => {
							if (event.target instanceof Node && view.dom.contains(event.target)) {
								this.isPointerDown = true;
								this.$toolbar.set(null);
							}
						};
						const onUp = (): void => {
							if (this.isPointerDown) {
								this.isPointerDown = false;
								// After ProseMirror read the selection the mouse made
								requestAnimationFrame(() => this.sync());
							}
						};
						document.addEventListener('mousedown', onDown, true);
						document.addEventListener('mouseup', onUp, true);
						return {
							update: () => this.sync(),
							destroy: () => {
								document.removeEventListener('mousedown', onDown, true);
								document.removeEventListener('mouseup', onUp, true);
								if (this.view === view) {
									this.view = null;
									this.$toolbar.set(null);
								}
							}
						};
					},
					props: {
						handleDOMEvents: {
							focus: () => {
								this.sync();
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
				})
		);
	}
}

export interface TSelectionToolbar {
	/** Changes with the selection, so open dropdowns close */
	key: string;
	/** The selected text's lines, in viewport coordinates */
	line: { top: number; bottom: number; left: number };
	bounds: TBox;
	marks: Record<TToolbarMark, boolean>;
	/** The selected text's link, empty without one */
	link: string;
	color: TColorAttrs | null;
	/** The block the selection starts in */
	block: TBlockSpec | null;
	targets: TBlockSpec[];
}

export type TToolbarMark = (typeof TOOLBAR_MARKS)[number];

const TOOLBAR_MARKS = ['strong', 'emphasis', 'strike_through', 'inlineCode'] as const;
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

function isInToolbar(target: EventTarget | null): boolean {
	return target instanceof Element && target.closest('[data-selection-toolbar]') != null;
}
