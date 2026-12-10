import { createState } from 'feature-state';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { isPopupOpen } from '@/components';
import { emptyBlock } from '../../model/read';
import { blockAttrs } from '../../model/schema';
import { lineEnd, lineStart } from '../../ops/blocks';
import type { BlockRegistry } from '../../spec/registry';
import { contentArea } from '../placement';
import type { SlashMenuCx } from '../SlashMenuCx';
import type { TAttached } from './attached';
import { runsInBox, ViewLayout, type TMarquee } from './block-layout';
import { isMac } from './BlockKeys';
import { setBlockSelection, type BlockSelection } from './BlockSelection';
import type { TBlockContext } from './context';

/**
 * Presses on the page that the editor doesn't take itself, as in Notion: ⇧click and ⌘⇧click select blocks, a drag
 * from the page's margin draws a selection rectangle, `$marquee`, that selects the blocks it touches, and a click
 * around the text puts the caret on the nearest line or below the last block, unless it closes a popup. A press anywhere else lets go of the
 * selected blocks and closes the `/` menu.
 */
export class PagePressCx {
	/** The selection rectangle while it is dragged, in viewport coordinates */
	readonly $marquee = createState<TMarquee | null>(null);

	private readonly attached: TAttached;
	private readonly registry: BlockRegistry;
	private readonly selection: BlockSelection;

	constructor(
		context: TBlockContext,
		private readonly slashMenu: SlashMenuCx
	) {
		({ attached: this.attached, registry: this.registry, selection: this.selection } = context);
	}

	mount(): () => void {
		const onDown = (event: PointerEvent): void => {
			const { frame } = this.attached;
			if (frame != null && isPopupOpen() && this.pressPlace(event, frame) != null) {
				// Only closes the popup, the caret or the blocks selected staying as they were
				event.preventDefault();
			} else if (!this.pressToSelect(event)) {
				this.pressOutside(event);
			}
		};
		document.addEventListener('pointerdown', onDown, true);
		return () => document.removeEventListener('pointerdown', onDown, true);
	}

	/**
	 * A press that selects blocks or draws a rectangle: Shift+click on a block extends the block selection to it, and
	 * a drag from the page's margin draws a rectangle that selects the blocks it touches. `false` for any other press.
	 */
	private pressToSelect(event: PointerEvent): boolean {
		const view = this.attached.view;
		const frame = this.attached.frame;
		const target = event.target as Element | null;
		if (view == null || frame == null || target == null || event.button !== 0 || !view.editable) {
			return false;
		}
		const layout = new ViewLayout(view, this.registry);
		const mod = isMac() ? event.metaKey : event.ctrlKey;
		if (mod && event.shiftKey && view.dom.contains(target)) {
			const block = layout.blockAtPoint(event.clientX, event.clientY);
			if (block == null) {
				return false;
			}
			event.preventDefault();
			this.selection.toggle(block);
			return true;
		}
		if (event.shiftKey && this.selection.selected() != null && view.dom.contains(target)) {
			const block = layout.blockAtPoint(event.clientX, event.clientY);
			if (block == null) {
				return false;
			}
			event.preventDefault();
			this.selection.extendTo(block);
			return true;
		}
		const place = this.pressPlace(event, frame);
		if (place == null) {
			return false;
		}
		event.preventDefault();
		const start = { x: event.clientX, y: event.clientY };
		let isDrawing = false;
		const onMove = (e: PointerEvent): void => {
			if (!isDrawing && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) {
				return;
			}
			isDrawing = true;
			const box = { x0: start.x, y0: start.y, x1: e.clientX, y1: e.clientY };
			this.$marquee.set(box);
			this.selectInBox(box);
		};
		const onUp = (): void => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('pointercancel', onUp);
			this.$marquee.set(null);
			if (!isDrawing) {
				this.pressOutside(event);
				this.placeCaret(place, start.x, start.y);
			}
		};
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onUp);
		return true;
	}

	/**
	 * Where a press on the page around the text puts the caret, as in Notion: beside a line, in the margin left or
	 * right of the text, at that line's start or end; below the last block, in an empty line at the page's end.
	 * Only presses on the page itself count, the editor's own padding or the panels holding it, never on its
	 * controls or the title. `null` for any other press.
	 */
	private pressPlace(event: PointerEvent, frame: HTMLElement): TPressPlace | null {
		const view = this.attached.view;
		const target = event.target as Element | null;
		const area = contentArea(frame);
		const last = view?.state.doc.lastChild;
		const lastDom =
			view != null && last != null
				? view.nodeDOM(view.state.doc.content.size - last.nodeSize)
				: null;
		if (view == null || target == null || area == null || !(lastDom instanceof HTMLElement)) {
			return null;
		}
		const isPage = target === view.dom || (area.contains(target) && target.contains(view.dom));
		if (!isPage || event.altKey || event.metaKey || event.ctrlKey) {
			return null;
		}
		// The editor stays mounted, hidden, while Markdown mode or a review shows
		if (!view.dom.getClientRects().length) {
			return null;
		}
		const content = view.dom.getBoundingClientRect();
		const bottom = lastDom.getBoundingClientRect().bottom;
		const { clientX: x, clientY: y } = event;
		if (y > bottom) {
			return 'below';
		}
		const isBeside = (x < content.left || x > content.right) && y >= content.top;
		return isBeside ? (x < content.left ? 'start' : 'end') : null;
	}

	/** Puts the caret where a press on the page around the text meant, see `pressPlace` */
	private placeCaret(place: TPressPlace, x: number, y: number): void {
		const view = this.attached.view;
		if (view == null || !view.editable) {
			return;
		}
		if (place === 'below') {
			view.dispatch(setBlockSelection(lineAtEnd(view.state, this.registry), null).scrollIntoView());
			view.focus();
			return;
		}
		const block = new ViewLayout(view, this.registry).blockAtPoint(x, y);
		const line = block != null ? view.nodeDOM(block.pos + 1) : null;
		const start = block != null ? lineStart(block) : null;
		const end = block != null ? lineEnd(block) : null;
		if (start == null || end == null || !(line instanceof HTMLElement)) {
			return;
		}
		// The visual line at the pointer's height, at its start or end, as a wrapped line has several
		const rect = line.getBoundingClientRect();
		const top = Math.min(Math.max(y, rect.top + 2), rect.bottom - 2);
		const left = place === 'start' ? rect.left + 1 : rect.right - 1;
		const found = view.posAtCoords({ left, top })?.pos;
		const isOnLine = found != null && found >= start && found <= end;
		const pos = isOnLine ? found : place === 'start' ? start : end;
		const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, pos));
		view.dispatch(setBlockSelection(tr, null));
		view.focus();
	}

	/** Selects the blocks a selection rectangle touches, see `runsInBox` */
	private selectInBox(box: TMarquee): void {
		const view = this.attached.view;
		if (view == null) {
			return;
		}
		const runs = runsInBox(new ViewLayout(view, this.registry), box);
		const current = this.selection.runs();
		const isSame =
			runs.length === current.length &&
			runs.every((run, i) => run.from === current[i]?.from && run.to === current[i]?.to);
		if (!isSame) {
			this.selection.select(runs.length > 0 ? runs : null);
		}
	}

	private pressOutside(event: PointerEvent): void {
		const view = this.attached.view;
		const target = event.target as Element | null;
		if (
			target != null &&
			this.slashMenu.$menu.get() != null &&
			target.closest('[data-slash-menu]') == null
		) {
			this.slashMenu.close();
		}
		if (view == null || this.selection.selected() == null || target == null) {
			return;
		}
		if (view.dom.contains(target) || target.closest('[data-block-chrome]') != null) {
			return;
		}
		view.dispatch(setBlockSelection(view.state.tr, null));
	}
}

/** Where a press beside or below the text puts the caret: a line's start or end, or a line at the page's end */
type TPressPlace = 'start' | 'end' | 'below';

/**
 * An empty text line at the page's end with the caret in it, as a click below the page makes in Notion: the last
 * block when it is one already, else a new one
 */
function lineAtEnd(state: EditorState, registry: BlockRegistry): Transaction {
	const { doc } = state;
	const last = doc.lastChild;
	const isEmptyText =
		last != null &&
		registry.isDefault(blockAttrs(last).kind) &&
		last.childCount === 1 &&
		last.firstChild?.isTextblock === true &&
		last.firstChild.content.size === 0;
	if (isEmptyText) {
		return state.tr.setSelection(TextSelection.create(doc, doc.content.size - 2));
	}
	const tr = state.tr.insert(doc.content.size, emptyBlock(registry.defaultBlock.id));
	return tr.setSelection(TextSelection.create(tr.doc, doc.content.size + 2));
}
