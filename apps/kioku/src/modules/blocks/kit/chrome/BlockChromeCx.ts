import { serializerCtx } from '@milkdown/kit/core';
import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx';
import type { Node } from '@milkdown/kit/prose/model';
import {
	NodeSelection,
	Plugin,
	PluginKey,
	Selection,
	type EditorState
} from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import { createState } from 'feature-state';
import { toasts } from '@/components';
import { BLOCKS, blockSpecOf, nestingStart, turnIntoBlocks } from '../../registry';
import type { TBlockSpec } from '../../types';
import { pickColor, type TColor, type TColorAttrs } from '../attributes';
import {
	blockAround,
	blockAtCoords,
	blockParts,
	blockRange,
	blocksDoc,
	containsRange,
	deleteBlocks,
	duplicateBlocks,
	insertBlocks,
	moveBlocks,
	rangeBlocks,
	replaceBlock,
	selectionRange,
	shiftBlocks,
	type TBlock,
	type TBlockRange
} from './block-ops';
import type { TBlockChromeHost, TBlockEdit, TBlockSource, TMoved } from './chrome-host';
import { belowHeader, contentArea, menuShortfall, type TBox } from './placement';
import type { SlashMenuCx } from './SlashMenuCx';

/**
 * Notion's block chrome for one editor: the gutter with `+` and the drag handle next to the hovered block,
 * dragging blocks with a drop line, the blue block selection with its keys, and the block menu. React draws
 * the gutter, drag preview and menu from `$gutter`, `$drag` and `$menu`; the selection is a ProseMirror
 * decoration, so it moves with the document. ⌘C and ⌘X on selected blocks copy their Markdown as the file has it,
 * and Move to and Copy as Markdown reach the page through `host`.
 */
export class BlockChromeCx {
	readonly $gutter = createState<TGutter | null>(null);
	readonly $drag = createState<TDrag | null>(null);
	readonly $menu = createState<TBlockMenu | null>(null);
	private view: EditorView | null = null;
	private ctx: Ctx | null = null;
	private frame: HTMLElement | null = null;
	private pointer: { x: number; y: number } | null = null;
	private hoverFrame = 0;
	// Typing hides the gutter until the mouse moves, like Notion
	private isTyping = false;

	constructor(
		private readonly slash: SlashMenuCx,
		readonly host: TBlockChromeHost
	) {}

	/** Follows the mouse over `frame`, the element the gutter and drop line are placed in */
	mount(frame: HTMLElement): () => void {
		this.frame = frame;
		const onMove = (event: MouseEvent): void => this.onMouseMove(event);
		const onDown = (event: PointerEvent): void => this.onPointerDownOutside(event);
		document.addEventListener('mousemove', onMove, { passive: true });
		document.addEventListener('pointerdown', onDown, true);
		return () => {
			document.removeEventListener('mousemove', onMove);
			document.removeEventListener('pointerdown', onDown, true);
			cancelAnimationFrame(this.hoverFrame);
			if (this.frame === frame) {
				this.frame = null;
			}
		};
	}

	// MARK: - Selection

	/** The selected blocks, if any */
	selected(): TBlockRange | null {
		return this.view != null ? (BLOCKS_KEY.getState(this.view.state) ?? null) : null;
	}

	select(range: TBlockRange | null): void {
		const view = this.view;
		if (view == null) {
			return;
		}
		const tr = view.state.tr.setMeta(BLOCKS_KEY, range);
		if (range != null) {
			const node = tr.doc.nodeAt(range.from);
			tr.setSelection(
				node != null && node.isLeaf && NodeSelection.isSelectable(node)
					? NodeSelection.create(tr.doc, range.from)
					: Selection.near(tr.doc.resolve(range.from + 1))
			);
		}
		view.dispatch(tr);
		view.focus();
	}

	/** The blocks of a range with what each is, for the block menu */
	describe(range: TBlockRange): { block: TBlock; spec: TBlockSpec | null }[] {
		const doc = this.view?.state.doc;
		if (doc == null) {
			return [];
		}
		const parent = doc.resolve(range.from).parent;
		return rangeBlocks(doc, range).map((block) => ({
			block,
			spec: blockSpecOf(block.node, parent)
		}));
	}

	/** The blocks Turn into offers for a range: none when one of its blocks isn't text, such as a divider */
	turnIntoTargets(range: TBlockRange): TBlockSpec[] {
		const view = this.view;
		if (view == null) {
			return [];
		}
		const { doc, schema } = view.state;
		const isText = rangeBlocks(doc, range).every((block) => blockParts(block.node, schema) != null);
		return isText ? turnIntoBlocks() : [];
	}

	/** The colour of a range's first block that takes one, `null` when none does */
	colorOf(range: TBlockRange): TColorAttrs | null {
		const view = this.view;
		if (view == null) {
			return null;
		}
		const parent = view.state.doc.resolve(range.from).parent;
		for (const block of rangeBlocks(view.state.doc, range)) {
			const target = colorTarget(block, blockSpecOf(block.node, parent));
			if (target != null) {
				return target.node.attrs as TColorAttrs;
			}
		}
		return null;
	}

	// MARK: - Actions

	/** Gives every block of the range that takes colours Notion's text colour or background, keeping them selected */
	setColor(range: TBlockRange, key: 'color' | 'background', color: TColor): void {
		const view = this.view;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		const parent = tr.doc.resolve(range.from).parent;
		for (const block of rangeBlocks(tr.doc, range)) {
			const target = colorTarget(block, blockSpecOf(block.node, parent));
			if (target != null) {
				tr.setNodeMarkup(target.pos, undefined, pickColor(target.node.attrs, key, color));
			}
		}
		this.dispatchSelecting(tr, range);
	}

	/** `+`: an empty line below the hovered block, or above with Option, with the / menu open on it */
	addBlock(isAbove: boolean): void {
		const view = this.view;
		const gutter = this.$gutter.get();
		const block = gutter != null ? this.blockAt(gutter.pos) : null;
		if (view == null || block == null) {
			return;
		}
		const { schema } = view.state;
		const paragraph = schema.nodes['paragraph'];
		if (paragraph == null) {
			return;
		}
		// An empty line takes the menu itself, as in Notion
		if (block.node.type === paragraph && block.node.content.size === 0) {
			this.slash.openAt(view, block.pos + 1);
			return;
		}
		const isItem = block.node.type.name === 'list_item';
		const node = isItem
			? block.node.type.create(
					{ ...block.node.attrs, checked: block.node.attrs['checked'] != null ? false : null },
					paragraph.create()
				)
			: paragraph.create();
		const at = isAbove ? block.pos : block.pos + block.node.nodeSize;
		view.dispatch(view.state.tr.insert(at, node).scrollIntoView());
		this.slash.openAt(view, at + (isItem ? 2 : 1));
	}

	/** Turns every block of the range into `spec`, keeping their text */
	turnInto(range: TBlockRange, spec: TBlockSpec): void {
		const view = this.view;
		if (view == null || spec.turnInto == null) {
			return;
		}
		const tr = view.state.tr;
		const schema = tr.doc.type.schema;
		const results: { range: TBlockRange; steps: number }[] = [];
		const parent = tr.doc.resolve(range.from).parent;
		// Bottom up, so the positions of the blocks still to change stay put
		for (const block of rangeBlocks(tr.doc, range).reverse()) {
			const parts = blockParts(block.node, schema);
			const made = parts != null ? spec.turnInto(parts, schema) : null;
			// Keeps its colour, like Notion
			const color = colorTarget(block, blockSpecOf(block.node, parent))?.node.attrs;
			const built = made != null && color != null ? withColor(made, color) : made;
			const result = built != null ? replaceBlock(tr, block.pos, built) : null;
			if (result != null) {
				results.push({ range: result, steps: tr.mapping.maps.length });
			}
		}
		const mapped = results.map((r) => {
			const mapping = tr.mapping.slice(r.steps);
			return { from: mapping.map(r.range.from, 1), to: mapping.map(r.range.to, -1) };
		});
		const first = mapped[mapped.length - 1];
		const last = mapped[0];
		const isSiblings =
			first != null &&
			last != null &&
			tr.doc.resolve(first.from).parent === tr.doc.resolve(last.to).parent;
		this.dispatchSelecting(tr, isSiblings ? { from: first.from, to: last.to } : (first ?? null));
	}

	duplicate(range: TBlockRange): void {
		const view = this.view;
		if (view != null) {
			const tr = view.state.tr;
			this.dispatchSelecting(tr, duplicateBlocks(tr, range));
		}
	}

	shift(range: TBlockRange, direction: -1 | 1): void {
		const view = this.view;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		const moved = shiftBlocks(tr, range, direction);
		if (moved != null) {
			this.dispatchSelecting(tr, moved);
		}
	}

	remove(range: TBlockRange): void {
		const view = this.view;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		const at = deleteBlocks(tr, range);
		// The caret goes to the end of the block above, or the start of the one that took their place
		const $at = tr.doc.resolve(Math.min(at, tr.doc.content.size));
		tr.setSelection(Selection.near($at, -1));
		tr.setMeta(BLOCKS_KEY, null);
		view.dispatch(tr.scrollIntoView());
		view.focus();
	}

	// MARK: - Markdown and other pages

	/** The blocks of a range as the page's editor finds them in its file */
	blockSource(range: TBlockRange): TBlockSource | null {
		const view = this.view;
		const serializer = this.ctx?.get(serializerCtx);
		if (view == null || serializer == null) {
			return null;
		}
		const { doc, schema } = view.state;
		const blocks = rangeBlocks(doc, range);
		const first = blocks[0];
		if (first == null) {
			return null;
		}
		const $from = doc.resolve(range.from);
		const textPos = firstTextPos(first);
		return {
			markdown: serializer(
				blocksDoc(
					schema,
					blocks.map((block) => block.node)
				)
			).trim(),
			top: $from.index(0),
			count: $from.depth === 0 ? blocks.length : 0,
			total: doc.childCount,
			firstLine: textPos != null ? doc.resolve(textPos).parent.textContent : ''
		};
	}

	/** The blocks' Markdown as the page's file has it */
	source(range: TBlockRange): string {
		const blocks = this.blockSource(range);
		return blocks != null ? this.host.source(blocks) : '';
	}

	copyAsMarkdown(range: TBlockRange): void {
		void navigator.clipboard.writeText(this.source(range)).catch((error: unknown) => {
			toasts.add({ title: "Couldn't copy", description: errorText(error), type: 'error' });
		});
	}

	lastEdit(range: TBlockRange): Promise<TBlockEdit | null> {
		const blocks = this.blockSource(range);
		return blocks != null ? this.host.lastEdit(blocks) : Promise.resolve(null);
	}

	/** Words and characters of the blocks' text, as Notion counts them */
	count(range: TBlockRange): { words: number; characters: number } {
		const doc = this.view?.state.doc;
		const text = doc != null ? rangeBlocks(doc, range).map((block) => block.node.textContent) : [];
		return {
			words: text.reduce((sum, t) => sum + (t.match(/\S+/g)?.length ?? 0), 0),
			characters: text.reduce((sum, t) => sum + t.length, 0)
		};
	}

	/**
	 * Moves blocks to the end of another page: that page is written first, then the blocks leave this one, and a
	 * toast offers to undo both
	 */
	async moveTo(range: TBlockRange, path: string): Promise<void> {
		const view = this.view;
		const markdown = this.source(range);
		if (view == null || markdown === '') {
			return;
		}
		// Edits while the other page is written move the blocks' positions
		view.dispatch(view.state.tr.setMeta(TRACK_KEY, range));
		let moved: TMoved;
		try {
			moved = await this.host.moveTo(path, markdown);
		} catch (error) {
			toasts.add({
				title: "Couldn't move the blocks",
				description: errorText(error),
				type: 'error'
			});
			return;
		}
		const tracked = this.view === view ? TRACK_KEY.getState(view.state) : null;
		if (tracked == null) {
			await moved.undo();
			return;
		}
		const nodes = rangeBlocks(view.state.doc, tracked).map((block) => block.node);
		const tr = view.state.tr;
		const at = deleteBlocks(tr, tracked);
		tr.setSelection(Selection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)), -1));
		tr.setMeta(BLOCKS_KEY, null).setMeta(TRACK_KEY, { from: at, to: at });
		view.dispatch(tr.scrollIntoView());
		view.focus();
		toasts.add({
			title: `Moved to ${moved.title}`,
			type: 'success',
			actionProps: { children: 'Undo', onClick: () => void this.undoMove(nodes, moved) }
		});
	}

	/** Takes moved blocks out of the other page and puts them back where they were */
	private async undoMove(nodes: Node[], moved: TMoved): Promise<void> {
		const view = this.view;
		if (view == null || TRACK_KEY.getState(view.state) == null) {
			toasts.add({ title: "Couldn't undo the move", description: 'The page was closed.' });
			return;
		}
		try {
			await moved.undo();
		} catch (error) {
			toasts.add({ title: "Couldn't undo the move", description: errorText(error), type: 'error' });
			return;
		}
		const at = this.view === view ? TRACK_KEY.getState(view.state) : null;
		if (at == null) {
			return;
		}
		const tr = view.state.tr.setMeta(TRACK_KEY, null);
		this.dispatchSelecting(tr, insertBlocks(tr, at.from, nodes));
	}

	/** ⌘C and ⌘X on selected blocks, and Copy and Cut from the app menu: their Markdown as the file has it */
	private copyBlocks(isCut: boolean, clipboard: DataTransfer | null): boolean {
		const selected = this.selected();
		if (selected == null) {
			return false;
		}
		const markdown = this.source(selected);
		if (clipboard != null) {
			clipboard.setData('text/plain', markdown);
		} else {
			void navigator.clipboard.writeText(markdown).catch((error: unknown) => {
				toasts.add({ title: "Couldn't copy", description: errorText(error), type: 'error' });
			});
		}
		if (isCut) {
			this.remove(selected);
		}
		return true;
	}

	// MARK: - Block menu

	/** Selects the blocks and opens their menu next to `anchor`, in viewport coordinates */
	openMenu(range: TBlockRange, anchor: TRect): void {
		this.select(range);
		const scrolled = this.makeRoomForMenu(range, anchor);
		const handle = scrolled === 0 ? anchor : shiftRect(anchor, -scrolled);
		this.$menu.set({
			range,
			anchor: handle,
			blocks: this.boxOf(range) ?? handle,
			bounds: belowHeader(this.frame),
			query: ''
		});
	}

	/**
	 * Scrolls the page up when the block menu has room neither left of the handle nor above or below the blocks, so
	 * it opens below them in full. Returns how far it scrolled.
	 */
	private makeRoomForMenu(range: TBlockRange, anchor: TRect): number {
		const area = contentArea(this.frame);
		const blocks = this.boxOf(range);
		if (area == null || blocks == null) {
			return 0;
		}
		const shortfall = menuShortfall(anchor, blocks, belowHeader(this.frame));
		if (shortfall <= 0) {
			return 0;
		}
		const before = area.scrollTop;
		area.scrollTop = before + shortfall;
		return area.scrollTop - before;
	}

	/** Where the blocks of a range are on screen, which the block menu keeps clear of */
	private boxOf(range: TBlockRange): TRect | null {
		const view = this.view;
		if (view == null) {
			return null;
		}
		const rects = rangeBlocks(view.state.doc, range).flatMap(({ pos }) => {
			const dom = view.nodeDOM(pos);
			return dom instanceof HTMLElement ? [dom.getBoundingClientRect()] : [];
		});
		if (!rects.length) {
			return null;
		}
		const left = Math.min(...rects.map((r) => r.left));
		const top = Math.min(...rects.map((r) => r.top));
		const right = Math.max(...rects.map((r) => r.right));
		const bottom = Math.max(...rects.map((r) => r.bottom));
		return new DOMRect(left, top, right - left, bottom - top);
	}

	/** What the block menu's search holds */
	setMenuQuery(query: string): void {
		const menu = this.$menu.get();
		if (menu != null && menu.query !== query) {
			this.$menu.set({ ...menu, query });
		}
	}

	closeMenu(): void {
		if (this.$menu.get() == null) {
			return;
		}
		this.$menu.set(null);
		this.view?.focus();
	}

	// MARK: - Drag

	/**
	 * The handle was pressed: moving the pointer drags the block, or the blocks selected with it, and letting go
	 * without moving opens the block menu
	 */
	pressHandle(event: PointerEvent, handle: HTMLElement): void {
		const view = this.view;
		const gutter = this.$gutter.get();
		const block = gutter != null ? this.blockAt(gutter.pos) : null;
		if (view == null || block == null || event.button !== 0) {
			return;
		}
		event.preventDefault();
		const range = this.dragRange(block);
		const start = { x: event.clientX, y: event.clientY };
		let isDragging = false;
		const onMove = (e: PointerEvent): void => {
			if (!isDragging && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) {
				isDragging = true;
				this.beginDrag(range, start);
			}
			if (isDragging) {
				this.moveDrag(e.clientX, e.clientY);
			}
		};
		const onUp = (): void => {
			stop();
			if (isDragging) {
				this.drop();
			} else {
				this.openMenu(range, handle.getBoundingClientRect());
			}
		};
		const onKey = (e: KeyboardEvent): void => {
			if (e.key === 'Escape' && isDragging) {
				e.preventDefault();
				e.stopPropagation();
				stop();
				this.endDrag();
			}
		};
		const stop = (): void => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('pointercancel', onCancel);
			window.removeEventListener('keydown', onKey, true);
		};
		const onCancel = (): void => {
			stop();
			this.endDrag();
		};
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onCancel);
		window.addEventListener('keydown', onKey, true);
	}

	/** Right-click on the handle opens the menu */
	openMenuFromHandle(handle: HTMLElement): void {
		const gutter = this.$gutter.get();
		const block = gutter != null ? this.blockAt(gutter.pos) : null;
		if (block != null) {
			this.openMenu(this.dragRange(block), handle.getBoundingClientRect());
		}
	}

	private dragRange(block: TBlock): TBlockRange {
		const own = blockRange(block);
		const selected = this.selected();
		if (selected != null && containsRange(selected, own)) {
			return selected;
		}
		const view = this.view;
		const selection = view?.state.selection;
		if (view != null && selection != null && !selection.empty) {
			const range = selectionRange(view.state.doc, selection.from, selection.to);
			if (range != null && containsRange(range, own)) {
				return range;
			}
		}
		return own;
	}

	private beginDrag(range: TBlockRange, start: { x: number; y: number }): void {
		const view = this.view;
		if (view == null) {
			return;
		}
		const blocks = rangeBlocks(view.state.doc, range);
		const text = blocks
			.map(({ node }) => node.textContent.slice(0, 200) || (blockSpecOf(node, null)?.label ?? ''))
			.join('\n');
		const dom = view.nodeDOM(range.from);
		const rect = dom instanceof HTMLElement ? dom.getBoundingClientRect() : null;
		this.$gutter.set(null);
		this.$drag.set({
			range,
			text,
			x: start.x,
			y: start.y,
			offsetX: rect != null ? start.x - rect.left : 0,
			offsetY: rect != null ? start.y - rect.top : 0,
			target: null,
			line: null
		});
		document.body.classList.add('kioku-block-dragging');
		this.scrollLoop();
	}

	private moveDrag(x: number, y: number): void {
		const drag = this.$drag.get();
		if (drag == null) {
			return;
		}
		const drop = this.dropAt(drag.range, x, y);
		this.$drag.set({ ...drag, x, y, target: drop?.target ?? null, line: drop?.line ?? null });
	}

	private drop(): void {
		const view = this.view;
		const drag = this.$drag.get();
		this.endDrag();
		if (view == null || drag?.target == null) {
			return;
		}
		const tr = view.state.tr;
		const moved = moveBlocks(tr, drag.range, drag.target);
		if (moved != null) {
			this.dispatchSelecting(tr, moved);
		}
	}

	private endDrag(): void {
		this.$drag.set(null);
		document.body.classList.remove('kioku-block-dragging');
	}

	/** Where blocks dropped at the pointer land, and the line that shows it */
	private dropAt(range: TBlockRange, x: number, y: number): { target: number; line: TLine } | null {
		const view = this.view;
		const frame = this.frame;
		if (view == null || frame == null) {
			return null;
		}
		const content = view.dom.getBoundingClientRect();
		const block = this.blockAtPointer(x, y);
		if (block == null) {
			return null;
		}
		const dom = view.nodeDOM(block.pos);
		if (!(dom instanceof HTMLElement)) {
			return null;
		}
		const rect = dom.getBoundingClientRect();
		// Blocks nested in a closed toggle are hidden, so the toggle reads as one line
		const firstNested = this.firstNested(block);
		const firstNestedDom = firstNested != null ? view.nodeDOM(firstNested.pos) : null;
		const nested =
			firstNestedDom instanceof HTMLElement && firstNestedDom.getClientRects().length > 0
				? firstNested
				: null;
		const lineBox = nested != null ? this.lineBox(block, rect) : rect;
		const isBefore = y < lineBox.top + lineBox.height / 2;
		let target: number;
		let top: number;
		let left = rect.left;
		if (isBefore) {
			target = block.pos;
			top = rect.top;
		} else if (nested != null) {
			// Below the first line of a block with nested blocks: first among them
			target = nested.pos;
			const nestedDom = view.nodeDOM(nested.pos);
			const nestedRect =
				nestedDom instanceof HTMLElement ? nestedDom.getBoundingClientRect() : rect;
			top = nestedRect.top;
			left = nestedRect.left;
		} else {
			target = block.pos + block.node.nodeSize;
			top = rect.bottom;
			// Dragged to the right of a block that holds blocks, such as a list item, toggle or callout: nested in it,
			// after the blocks it already holds
			const textLeft = this.textLeft(block, rect);
			if ((nestingStart(block.node.type.name) ?? 0) > 0 && x > textLeft + 40) {
				target = block.pos + block.node.nodeSize - 1;
				left = textLeft + 24;
			}
		}
		if (target >= range.from && target <= range.to) {
			return null;
		}
		const frameRect = frame.getBoundingClientRect();
		return {
			target,
			line: {
				top: top - frameRect.top - 2,
				left: left - frameRect.left,
				width: Math.max(24, content.right - left)
			}
		};
	}

	/** Scrolls the page while a drag is near its top or bottom edge */
	private scrollLoop(): void {
		const scroller = scrollParent(this.frame);
		const step = (): void => {
			const drag = this.$drag.get();
			if (drag == null || scroller == null) {
				return;
			}
			const rect = scroller.getBoundingClientRect();
			const edge = 56;
			const speed =
				drag.y < rect.top + edge
					? -Math.ceil((rect.top + edge - drag.y) / 4)
					: drag.y > rect.bottom - edge
						? Math.ceil((drag.y - (rect.bottom - edge)) / 4)
						: 0;
			if (speed !== 0) {
				scroller.scrollTop += speed;
				this.moveDrag(drag.x, drag.y);
			}
			requestAnimationFrame(step);
		};
		requestAnimationFrame(step);
	}

	// MARK: - Hover

	private onMouseMove(event: MouseEvent): void {
		// Typing can scroll the page, which fires a move without the mouse moving
		const isSame = this.pointer?.x === event.clientX && this.pointer.y === event.clientY;
		if (isSame && this.isTyping) {
			return;
		}
		this.isTyping = false;
		this.pointer = { x: event.clientX, y: event.clientY };
		if (this.$drag.get() != null || this.$menu.get() != null || this.hoverFrame !== 0) {
			return;
		}
		this.hoverFrame = requestAnimationFrame(() => {
			this.hoverFrame = 0;
			this.updateGutter();
		});
	}

	private updateGutter(): void {
		const view = this.view;
		const frame = this.frame;
		const pointer = this.pointer;
		if (view == null || frame == null || pointer == null || !view.editable || this.isTyping) {
			this.$gutter.set(null);
			return;
		}
		const content = view.dom.getBoundingClientRect();
		const { x, y } = pointer;
		const isNear =
			y >= content.top && y <= content.bottom && x >= content.left - 96 && x <= content.right + 32;
		if (!isNear) {
			this.$gutter.set(null);
			return;
		}
		const block = this.blockAtPointer(x, y);
		const next = block != null ? this.gutterFor(block) : null;
		const current = this.$gutter.get();
		const isSame =
			current != null &&
			next != null &&
			current.pos === next.pos &&
			current.top === next.top &&
			current.left === next.left;
		if (!isSame) {
			this.$gutter.set(next);
		}
	}

	/** The innermost block on the pointer's row, wherever the pointer is across it */
	private blockAtPointer(x: number, y: number): TBlock | null {
		const view = this.view;
		if (view == null) {
			return null;
		}
		const content = view.dom.getBoundingClientRect();
		const clampedX = Math.min(Math.max(x, content.left + 2), content.right - 2);
		let block = blockAtCoords(view, clampedX, y);
		// Descend to the nested block at this height, such as a sub-item under the pointer
		while (block != null) {
			const start = nestingStart(block.node.type.name);
			if (start == null) {
				break;
			}
			let found: TBlock | null = null;
			const base = block.pos + 1;
			block.node.forEach((child, offset, index) => {
				if (found != null || index < start) {
					return;
				}
				const dom = view.nodeDOM(base + offset);
				if (!(dom instanceof HTMLElement)) {
					return;
				}
				const rect = dom.getBoundingClientRect();
				if (y >= rect.top && y < rect.bottom) {
					found = { pos: base + offset, node: child };
				}
			});
			if (found == null) {
				break;
			}
			block = found;
		}
		// A list itself isn't a block: between its items, the row is its first or last item
		const list = block;
		if (list != null && nestingStart(list.node.type.name) === 0 && list.node.childCount > 0) {
			const dom = view.nodeDOM(list.pos);
			const middle =
				dom instanceof HTMLElement
					? dom.getBoundingClientRect().top + dom.getBoundingClientRect().height / 2
					: y;
			const isFirst = y < middle;
			const child = isFirst ? list.node.firstChild : list.node.lastChild;
			const offset = isFirst ? 0 : list.node.content.size - (child?.nodeSize ?? 0);
			return child != null ? { pos: list.pos + 1 + offset, node: child } : null;
		}
		return block;
	}

	private gutterFor(block: TBlock): TGutter | null {
		const view = this.view;
		const frame = this.frame;
		const dom = view?.nodeDOM(block.pos);
		if (view == null || frame == null || !(dom instanceof HTMLElement)) {
			return null;
		}
		const rect = dom.getBoundingClientRect();
		const line = this.lineBox(block, rect);
		const frameRect = frame.getBoundingClientRect();
		return {
			pos: block.pos,
			top: Math.round(line.top + line.height / 2 - GUTTER_HEIGHT / 2 - frameRect.top),
			left: Math.round(rect.left - frameRect.left - GUTTER_WIDTH)
		};
	}

	/**
	 * The box of a block's first line of text, for the gutter's height and the drop line. Code and source blocks
	 * show a 32px header or a preview above their text, so the gutter centres on their first 32px.
	 */
	private lineBox(block: TBlock, rect: DOMRect): { top: number; height: number } {
		const view = this.view;
		if (block.node.type.spec.code === true) {
			return { top: rect.top, height: 32 };
		}
		const textPos = firstTextPos(block);
		if (view != null && textPos != null) {
			try {
				const coords = view.coordsAtPos(textPos);
				if (coords.top >= rect.top - 2 && coords.bottom <= rect.bottom + 2) {
					return { top: coords.top, height: coords.bottom - coords.top };
				}
			} catch {
				// A node view without positions inside, such as the code editor; measured from the box below
			}
		}
		return { top: rect.top, height: Math.min(rect.height, GUTTER_HEIGHT) };
	}

	private textLeft(block: TBlock, rect: DOMRect): number {
		const view = this.view;
		const textPos = firstTextPos(block);
		if (view == null || textPos == null) {
			return rect.left;
		}
		try {
			return view.coordsAtPos(textPos).left;
		} catch {
			return rect.left;
		}
	}

	private firstNested(block: TBlock): TBlock | null {
		const start = nestingStart(block.node.type.name);
		if (start == null || start === 0 || block.node.childCount <= start) {
			return null;
		}
		let pos = block.pos + 1;
		for (let i = 0; i < start; i++) {
			pos += block.node.child(i).nodeSize;
		}
		return { pos, node: block.node.child(start) };
	}

	private blockAt(pos: number): TBlock | null {
		const node = this.view?.state.doc.nodeAt(pos);
		return node != null ? { pos, node } : null;
	}

	private onPointerDownOutside(event: PointerEvent): void {
		const view = this.view;
		const target = event.target as Element | null;
		// The `/` menu closes on a press anywhere but itself, like every popover, also on its own line
		if (
			target != null &&
			this.slash.$menu.get() != null &&
			target.closest('[data-slash-menu]') == null
		) {
			this.slash.close();
		}
		if (view == null || this.selected() == null || target == null) {
			return;
		}
		if (view.dom.contains(target) || target.closest('[data-block-chrome]') != null) {
			return;
		}
		view.dispatch(view.state.tr.setMeta(BLOCKS_KEY, null));
	}

	private dispatchSelecting(tr: EditorState['tr'], range: TBlockRange | null): void {
		const view = this.view;
		if (view == null) {
			return;
		}
		tr.setMeta(BLOCKS_KEY, range);
		if (range != null) {
			const node = tr.doc.nodeAt(range.from);
			tr.setSelection(
				node != null && node.isLeaf && NodeSelection.isSelectable(node)
					? NodeSelection.create(tr.doc, range.from)
					: Selection.near(tr.doc.resolve(Math.min(range.from + 1, tr.doc.content.size)))
			);
		}
		view.dispatch(tr.scrollIntoView());
		view.focus();
	}

	private onClipboard(event: ClipboardEvent, isCut: boolean): boolean {
		const isHandled = this.copyBlocks(isCut, event.clipboardData);
		if (isHandled) {
			event.preventDefault();
		}
		return isHandled;
	}

	// MARK: - Keys

	private onKeyDown(view: EditorView, event: KeyboardEvent): boolean {
		if (!view.editable) {
			return false;
		}
		// The block menu opens from the handle or ⌘/ while the editor has focus, and its search takes focus once it
		// has rendered. Characters typed before that are its search's, and other keys wait for it.
		const menu = this.$menu.get();
		if (menu != null) {
			if (event.key === 'Escape') {
				this.closeMenu();
			} else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey) {
				this.setMenuQuery(menu.query + event.key);
			}
			return true;
		}
		const isModifier = ['Shift', 'Meta', 'Control', 'Alt'].includes(event.key);
		if (!isModifier) {
			this.isTyping = true;
			if (this.$gutter.get() != null) {
				this.$gutter.set(null);
			}
		}
		const mod = isMac() ? event.metaKey : event.ctrlKey;
		const selected = this.selected();
		const caretBlock = (): TBlockRange | null => {
			const { selection, doc } = view.state;
			if (!selection.empty) {
				return selectionRange(doc, selection.from, selection.to);
			}
			const block = blockAround(doc, selection.from);
			return block != null ? blockRange(block) : null;
		};
		const turnKey = /^Digit([0-3])$/.exec(event.code);
		if (mod && event.altKey && turnKey != null) {
			const range = selected ?? caretBlock();
			const id = TURN_KEYS[Number(turnKey[1])];
			const spec = BLOCKS.find((block) => block.id === id);
			if (range != null && spec != null) {
				this.turnIntoKeepingCaret(view, range, spec, selected == null);
			}
			return true;
		}
		if (mod && event.key === '/') {
			const range = selected ?? caretBlock();
			if (range != null) {
				this.openMenu(range, this.anchorFor(range));
			}
			return true;
		}
		if (mod && event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
			const range = selected ?? caretBlock();
			if (range != null) {
				this.shiftKeepingCaret(view, range, event.key === 'ArrowUp' ? -1 : 1, selected == null);
			}
			return true;
		}
		if (mod && !event.shiftKey && event.key.toLowerCase() === 'd') {
			const range = selected ?? caretBlock();
			if (range != null) {
				this.duplicate(range);
			}
			return true;
		}
		const isCopy = mod && !event.shiftKey && !event.altKey && /^[cx]$/i.test(event.key);
		if (isCopy && this.copyBlocks(event.key.toLowerCase() === 'x', null)) {
			return true;
		}
		if (selected == null) {
			if (event.key === 'Escape') {
				const range = caretBlock();
				if (range != null) {
					this.select(range);
					return true;
				}
			}
			return false;
		}
		return this.onSelectedKey(view, event, selected);
	}

	/** Keys while blocks are selected */
	private onSelectedKey(view: EditorView, event: KeyboardEvent, selected: TBlockRange): boolean {
		switch (event.key) {
			case 'Escape':
				view.dispatch(view.state.tr.setMeta(BLOCKS_KEY, null));
				return true;
			case 'Backspace':
			case 'Delete':
				this.remove(selected);
				return true;
			case 'Enter': {
				// Edit: the caret goes to the end of the first block's text
				const tr = view.state.tr.setMeta(BLOCKS_KEY, null);
				const end = endOfText(tr.doc, selected.from);
				tr.setSelection(Selection.near(tr.doc.resolve(end), -1));
				view.dispatch(tr);
				return true;
			}
			case 'ArrowUp':
			case 'ArrowDown': {
				const isUp = event.key === 'ArrowUp';
				const $edge = view.state.doc.resolve(isUp ? selected.from : selected.to);
				const next = isUp ? $edge.nodeBefore : $edge.nodeAfter;
				if (next == null) {
					return true;
				}
				const neighbour = isUp
					? { from: selected.from - next.nodeSize, to: selected.from }
					: { from: selected.to, to: selected.to + next.nodeSize };
				const range = event.shiftKey
					? {
							from: Math.min(selected.from, neighbour.from),
							to: Math.max(selected.to, neighbour.to)
						}
					: neighbour;
				this.select(range);
				return true;
			}
			default: {
				const isPrintable = event.key.length === 1 && !event.metaKey && !event.ctrlKey;
				if (isPrintable) {
					view.dispatch(view.state.tr.setMeta(BLOCKS_KEY, null));
				}
				return isPrintable;
			}
		}
	}

	private turnIntoKeepingCaret(
		view: EditorView,
		range: TBlockRange,
		spec: TBlockSpec,
		isCaret: boolean
	): void {
		if (!isCaret) {
			this.turnInto(range, spec);
			return;
		}
		const offset = view.state.selection.from - range.from;
		this.turnInto(range, spec);
		this.restoreCaret(view, offset);
	}

	private shiftKeepingCaret(
		view: EditorView,
		range: TBlockRange,
		direction: -1 | 1,
		isCaret: boolean
	): void {
		if (!isCaret) {
			this.shift(range, direction);
			return;
		}
		const offset = view.state.selection.from - range.from;
		this.shift(range, direction);
		this.restoreCaret(view, offset);
	}

	/** Puts the caret back at its offset in the moved or changed block, instead of selecting the block */
	private restoreCaret(view: EditorView, offset: number): void {
		const range = this.selected();
		if (range == null) {
			return;
		}
		const pos = Math.min(range.from + offset, range.to - 1);
		const tr = view.state.tr.setMeta(BLOCKS_KEY, null);
		tr.setSelection(Selection.near(tr.doc.resolve(Math.max(range.from + 1, pos))));
		view.dispatch(tr);
	}

	private anchorFor(range: TBlockRange): TRect {
		const gutter = this.$gutter.get();
		const frame = this.frame?.getBoundingClientRect();
		if (gutter != null && gutter.pos === range.from && frame != null) {
			return new DOMRect(
				frame.left + gutter.left + GUTTER_WIDTH / 2,
				frame.top + gutter.top,
				18,
				GUTTER_HEIGHT
			);
		}
		const dom = this.view?.nodeDOM(range.from);
		const rect = dom instanceof HTMLElement ? dom.getBoundingClientRect() : new DOMRect();
		return new DOMRect(rect.left - 22, rect.top, 18, GUTTER_HEIGHT);
	}

	plugin(): MilkdownPlugin[] {
		return [this.selectionPlugin(), trackPlugin];
	}

	private selectionPlugin(): MilkdownPlugin {
		return $prose(
			(ctx) =>
				new Plugin<TBlockRange | null>({
					key: BLOCKS_KEY,
					state: {
						init: () => null,
						apply: (tr, range) => {
							const meta = tr.getMeta(BLOCKS_KEY) as TBlockRange | null | undefined;
							if (meta !== undefined) {
								return meta;
							}
							return tr.docChanged || tr.selectionSet ? null : range;
						}
					},
					view: (view) => {
						this.view = view;
						this.ctx = ctx;
						return {
							update: (next, previous) => {
								// The gutter follows the document, such as a block that grew above it
								if (next.state.doc !== previous.doc && this.$gutter.get() != null) {
									this.updateGutter();
								}
							},
							destroy: () => {
								if (this.view === view) {
									this.view = null;
									this.$gutter.set(null);
									this.$menu.set(null);
									this.endDrag();
								}
							}
						};
					},
					props: {
						decorations: (state) => {
							const range = BLOCKS_KEY.getState(state);
							if (range == null) {
								return null;
							}
							return DecorationSet.create(
								state.doc,
								rangeBlocks(state.doc, range).map(({ pos, node }) =>
									Decoration.node(pos, pos + node.nodeSize, { class: 'kioku-block-selected' })
								)
							);
						},
						attributes: (state): Record<string, string> =>
							BLOCKS_KEY.getState(state) != null ? { class: 'kioku-has-block-selection' } : {},
						handleDOMEvents: {
							keydown: (view, event) => {
								const isHandled = this.onKeyDown(view, event);
								if (isHandled) {
									event.preventDefault();
								}
								return isHandled;
							},
							copy: (_view, event) => this.onClipboard(event, false),
							cut: (_view, event) => this.onClipboard(event, true)
						}
					}
				})
		);
	}
}

/** Where the gutter sits, relative to the frame, for the block at `pos` */
export interface TGutter {
	pos: number;
	top: number;
	left: number;
}

export interface TDrag {
	range: TBlockRange;
	/** The dragged blocks' text, which follows the pointer */
	text: string;
	/** The pointer, in viewport coordinates */
	x: number;
	y: number;
	/** Where the pointer grabbed the block, from its top left */
	offsetX: number;
	offsetY: number;
	/** Where the blocks land, and the line that shows it in frame coordinates */
	target: number | null;
	line: TLine | null;
}

export interface TLine {
	top: number;
	left: number;
	width: number;
}

export interface TBlockMenu {
	range: TBlockRange;
	/** The handle the menu opened from */
	anchor: TRect;
	/** The blocks it acts on, which it never covers */
	blocks: TRect;
	/**
	 * The content area below the page's title and properties, which the menu stays inside, so it never covers them,
	 * the sidebar or the top bar
	 */
	bounds: TBox;
	/** What its search holds, typed there or in the editor before the search had focus */
	query: string;
}

export type TRect = Pick<
	DOMRect,
	'left' | 'top' | 'width' | 'height' | 'right' | 'bottom' | 'x' | 'y'
>;

export const GUTTER_WIDTH = 44;
export const GUTTER_HEIGHT = 24;

const BLOCKS_KEY = new PluginKey<TBlockRange | null>('kioku-block-selection');

// Blocks being moved to another page, and then where they were, mapped through later edits for Undo
const TRACK_KEY = new PluginKey<TBlockRange | null>('kioku-block-track');

const trackPlugin = $prose(
	() =>
		new Plugin<TBlockRange | null>({
			key: TRACK_KEY,
			state: {
				init: () => null,
				apply: (tr, range) => {
					const meta = tr.getMeta(TRACK_KEY) as TBlockRange | null | undefined;
					if (meta !== undefined) {
						return meta;
					}
					if (range == null || !tr.docChanged) {
						return range;
					}
					const from = tr.mapping.mapResult(range.from, 1);
					const to = tr.mapping.mapResult(range.to, -1);
					// Gone when the blocks themselves were deleted meanwhile
					return from.deletedAfter || to.deletedBefore ? null : { from: from.pos, to: to.pos };
				}
			}
		})
);

// The blocks ⌘⌥0 to ⌘⌥3 turn into, as in Notion
const TURN_KEYS = ['text', 'h1', 'h2', 'h3'];

/** Blocks made by Turn into with the first one in `attrs`' colour, when it takes one */
function withColor(blocks: Node[], attrs: Record<string, unknown>): Node[] {
	const [first, ...rest] = blocks;
	const target =
		first != null ? colorTarget({ pos: 0, node: first }, blockSpecOf(first, null)) : null;
	if (first == null || target == null) {
		return blocks;
	}
	const colored = target.node.type.create(
		{ ...target.node.attrs, color: attrs['color'], background: attrs['background'] },
		target.node.content,
		target.node.marks
	);
	const next =
		target.node === first
			? colored
			: first.type.create(first.attrs, first.content.replaceChild(0, colored), first.marks);
	return [next, ...rest];
}

/** The node holding a block's colour: the block, or its first line for blocks such as list items */
function colorTarget(block: TBlock, spec: TBlockSpec | null): TBlock | null {
	if (spec?.color === 'self') {
		return block;
	}
	const line = block.node.firstChild;
	if (spec?.color === 'line' && line?.type.name === 'paragraph') {
		return { pos: block.pos + 1, node: line };
	}
	return null;
}

function firstTextPos(block: TBlock): number | null {
	if (block.node.isTextblock) {
		return block.pos + 1;
	}
	let found: number | null = null;
	block.node.descendants((node, offset) => {
		if (found != null) {
			return false;
		}
		if (node.isTextblock) {
			found = block.pos + 1 + offset + 1;
			return false;
		}
		return true;
	});
	return found;
}

function endOfText(doc: EditorState['doc'], pos: number): number {
	const node = doc.nodeAt(pos);
	if (node == null) {
		return pos;
	}
	const start = firstTextPos({ pos, node });
	if (start == null) {
		return pos + node.nodeSize;
	}
	const textblock = doc.resolve(start).parent;
	return start + textblock.content.size;
}

function scrollParent(element: HTMLElement | null): HTMLElement | null {
	let node = element?.parentElement ?? null;
	while (node != null) {
		const { overflowY } = getComputedStyle(node);
		if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
			return node;
		}
		node = node.parentElement;
	}
	return null;
}

function errorText(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function shiftRect(rect: TRect, dy: number): DOMRect {
	return new DOMRect(rect.left, rect.top + dy, rect.width, rect.height);
}

function isMac(): boolean {
	return /Mac|iPhone|iPad/.test(navigator.platform);
}
