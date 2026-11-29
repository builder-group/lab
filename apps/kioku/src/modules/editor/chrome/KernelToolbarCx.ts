import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import type { MarkType } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, TextSelection, type EditorState } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import {
	contentBounds,
	pickColor,
	SelectionToolbarCx,
	type TBlockSpec,
	type TColor,
	type TColorAttrs,
	type TToolbarMark
} from '../../blocks';
import type { TMdAttr } from '../markdown/ast';
import { blockAttrs, isTextLine, markType } from '../model/schema';
import { blockAround, selectionRange } from '../ops/blocks';
import type { MenuCatalog } from './catalog';
import type { KernelChromeCx } from './KernelChromeCx';

/**
 * Notion's toolbar over selected text on the kernel: Turn into, bold, italic, strikethrough, code, link and colour.
 * The popup, `SelectionToolbar`, is reused as it is and reads `$toolbar`; this class implements the actions on the
 * kernel's marks and blocks. It shows once the mouse is up, or at once for a selection made with the keyboard, and
 * hides while blocks are selected or the text is code.
 */
export class KernelToolbarCx extends SelectionToolbarCx {
	private editor: EditorView | null = null;
	private isPressed = false;

	constructor(
		private readonly blocks: KernelChromeCx,
		private readonly menus: MenuCatalog
	) {
		super(blocks);
	}

	override toggleMark(name: TToolbarMark): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const type = markType(MARKS[name]);
		const { from, to } = view.state.selection;
		const tr = view.state.tr;
		if (hasMark(view.state, type)) {
			tr.removeMark(from, to, type);
		} else {
			tr.addMark(from, to, type.create());
		}
		view.dispatch(tr);
	}

	override setLink(href: string): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const type = markType('link');
		const { from, to } = view.state.selection;
		const tr = view.state.tr.removeMark(from, to, type);
		if (href.trim() !== '') {
			tr.addMark(from, to, type.create({ url: href.trim() }));
		}
		view.dispatch(tr);
		view.focus();
	}

	/** A text colour or a background, `[text]{color=red}`, keeping the span's other entries; it replaces `==` */
	override setColor(key: 'color' | 'background', color: TColor): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const type = markType('color');
		const { from, to } = view.state.selection;
		const tr = view.state.tr.removeMark(from, to, markType('highlight'));
		view.state.doc.nodesBetween(from, to, (node, pos) => {
			if (!node.isText) {
				return true;
			}
			const start = Math.max(from, pos);
			const end = Math.min(to, pos + node.nodeSize);
			const current = type.isInSet(node.marks)?.attrs;
			const extra = (current?.['extra'] as TMdAttr[] | undefined) ?? [];
			const picked = pickColor(
				{
					color: (current?.['color'] as string | null) ?? null,
					background: (current?.['background'] as string | null) ?? null,
					attributes: ''
				},
				key,
				color
			);
			const attrs = {
				color: picked['color'] ?? null,
				background: picked['background'] ?? null,
				extra
			};
			if (attrs.color == null && attrs.background == null && extra.length === 0) {
				tr.removeMark(start, end, type);
			} else {
				tr.addMark(start, end, type.create(attrs));
			}
			return false;
		});
		view.dispatch(tr);
	}

	override turnInto(spec: TBlockSpec): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const { from, to } = view.state.selection;
		const range = selectionRange(view.state.doc, from, to);
		if (range != null) {
			this.blocks.turnInto(range, spec);
		}
	}

	/** Never used: the kernel's editor takes `kernelPlugin` */
	override plugin(): MilkdownPlugin {
		return () => () => undefined;
	}

	kernelPlugin(): Plugin {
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
			selection instanceof TextSelection &&
			!selection.empty &&
			isTextLine(selection.$from.parent);
		if (
			!view.editable ||
			!isFocused ||
			this.isPressed ||
			!isText ||
			this.blocks.selected() != null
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
		const attrs = block != null ? blockAttrs(block.node) : null;
		const marks = {} as Record<TToolbarMark, boolean>;
		for (const name of Object.keys(MARKS) as TToolbarMark[]) {
			marks[name] = hasMark(state, markType(MARKS[name]));
		}
		const color = firstMark(state, markType('color'));
		this.$toolbar.set({
			key: `${from}:${to}`,
			line: {
				top: Math.min(start.top, end.top),
				bottom: Math.max(start.bottom, end.bottom),
				left: start.left
			},
			bounds: contentBounds(view.dom),
			marks,
			link: String(firstMark(state, markType('link'))?.['url'] ?? ''),
			color:
				color != null
					? ({
							color: (color['color'] as string | null) ?? null,
							background: (color['background'] as string | null) ?? null,
							attributes: ''
						} as TColorAttrs)
					: null,
			block: attrs != null ? this.menus.entryOf(attrs.kind, attrs.data) : null,
			targets: this.menus.turnIntoTargets()
		});
	}
}

// The toolbar's mark names, as the Milkdown editor calls them, and the kernel's
const MARKS: Record<TToolbarMark, string> = {
	strong: 'strong',
	emphasis: 'em',
	strike_through: 'strike',
	inlineCode: 'code'
};

const TOOLBAR_KEY = new PluginKey('kioku-kernel-selection-toolbar');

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
