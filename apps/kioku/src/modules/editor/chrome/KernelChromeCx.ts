import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import {
	Plugin,
	PluginKey,
	Selection,
	TextSelection,
	type EditorState,
	type Transaction
} from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { toasts } from '@/components';
import {
	belowHeader,
	BlockChromeCx,
	contentArea,
	GUTTER_HEIGHT,
	GUTTER_WIDTH,
	menuShortfall,
	type TBlockChromeHost,
	type TBlockEdit,
	type TBlockSource,
	type TBlockSpec,
	type TRect
} from '../../blocks';
import { PLACED } from '../model/page-source';
import { blockAttrs } from '../model/schema';
import {
	blockAround,
	blockRange,
	caretRange,
	containsRange,
	duplicateRange,
	groupOf,
	lineEnd,
	lineStart,
	moveRange,
	newBlock,
	nextKind,
	parentBlock,
	rangeBlocks,
	removeRange,
	shiftRange,
	turnInto,
	type TBlock,
	type TBlockRange,
	type TDropTarget
} from '../ops/blocks';
import type { BlockRegistry } from '../spec/registry';
import { holdsBlocks } from '../spec/types';
import { isOpen, setOpen } from '../state/view-state';
import type { MenuCatalog } from './catalog';
import type { KernelSlashCx } from './KernelSlashCx';

/**
 * Notion's block chrome on the kernel: the hover gutter with `+` and the handle, dragging with a drop line, the blue
 * block selection with its keys, and the block menu. `BlockGutter` and `BlockMenu` are reused as they are: they read
 * `$gutter`, `$drag` and `$menu` and call the public members of `BlockChromeCx`, which this class implements on the
 * kernel's document. The block menu names blocks by the `/` menu's specs, matched by id.
 */
export class KernelChromeCx extends BlockChromeCx {
	private editor: EditorView | null = null;
	private frameEl: HTMLElement | null = null;
	private mouse: { x: number; y: number } | null = null;
	private hoverRequest = 0;
	private isTypingNow = false;

	constructor(
		slash: KernelSlashCx,
		host: TBlockChromeHost,
		private readonly registry: BlockRegistry,
		private readonly menus: MenuCatalog,
		private readonly env: TKernelChromeEnv
	) {
		super(slash, host);
		this.slashMenu = slash;
	}

	private readonly slashMenu: KernelSlashCx;

	override mount(frame: HTMLElement): () => void {
		this.frameEl = frame;
		const onMove = (event: MouseEvent): void => this.followMouse(event);
		const onDown = (event: PointerEvent): void => this.pressOutside(event);
		document.addEventListener('mousemove', onMove, { passive: true });
		document.addEventListener('pointerdown', onDown, true);
		return () => {
			document.removeEventListener('mousemove', onMove);
			document.removeEventListener('pointerdown', onDown, true);
			cancelAnimationFrame(this.hoverRequest);
			if (this.frameEl === frame) {
				this.frameEl = null;
			}
		};
	}

	// MARK: - Selection

	override selected(): TBlockRange | null {
		return this.editor != null ? (SELECTED_KEY.getState(this.editor.state) ?? null) : null;
	}

	override select(range: TBlockRange | null): void {
		const view = this.editor;
		if (view != null) {
			this.dispatchWith(view.state.tr, range);
		}
	}

	override describe(range: TBlockRange): { block: TBlock; spec: TBlockSpec | null }[] {
		const doc = this.editor?.state.doc;
		return doc != null
			? rangeBlocks(doc, range).map((block) => ({ block, spec: this.menuSpec(block) }))
			: [];
	}

	override turnIntoTargets(range: TBlockRange): TBlockSpec[] {
		const doc = this.editor?.state.doc;
		const blocks = doc != null ? rangeBlocks(doc, range) : [];
		const isText = blocks.every((b) => b.node.firstChild?.type.name !== 'atom');
		if (!isText) {
			return [];
		}
		return this.menus.turnIntoTargets();
	}

	override colorOf(range: TBlockRange): TColorAttrs | null {
		const doc = this.editor?.state.doc;
		for (const block of doc != null ? rangeBlocks(doc, range) : []) {
			const attrs = blockAttrs(block.node);
			if (this.registry.get(attrs.kind)?.colors === true) {
				const pick = (key: string): string | null =>
					(attrs.data[key] as string | undefined) ?? null;
				return { color: pick('color'), background: pick('background'), attributes: '' };
			}
		}
		return null;
	}

	// MARK: - Actions

	override setColor(range: TBlockRange, key: 'color' | 'background', color: TColor): void {
		this.change(range, (tr, block) => {
			const attrs = blockAttrs(block.node);
			if (this.registry.get(attrs.kind)?.colors === true) {
				// Notion's choice: a text colour or a background, never both; `default` clears both
				const value = color !== 'default' ? color : undefined;
				const data = {
					...attrs.data,
					color: key === 'color' ? value : undefined,
					background: key === 'background' ? value : undefined
				};
				tr.setNodeMarkup(block.pos, undefined, { ...attrs, data });
			}
		});
	}

	override addBlock(isAbove: boolean): void {
		const view = this.editor;
		const gutter = this.$gutter.get();
		const block = gutter != null ? this.blockAtPos(gutter.pos) : null;
		if (view == null || block == null) {
			return;
		}
		const isEmptyText =
			blockAttrs(block.node).kind === 'text' &&
			block.node.firstChild?.content.size === 0 &&
			block.node.childCount === 1;
		if (isEmptyText) {
			this.slashMenu.openAt(view, block.pos + 2);
			return;
		}
		const next = nextKind(this.registry, blockAttrs(block.node).kind);
		const made = newBlock(next.spec, next.attrs);
		const at = isAbove ? block.pos : block.pos + block.node.nodeSize;
		view.dispatch(view.state.tr.insert(at, made).scrollIntoView());
		this.slashMenu.openAt(view, at + 2);
	}

	override turnInto(range: TBlockRange, spec: TBlockSpec): void {
		const found = this.registry.slash(spec.id);
		if (found == null) {
			return;
		}
		const view = this.editor;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		const blocks = rangeBlocks(tr.doc, range);
		// Bottom up, so the blocks above keep their positions
		for (const block of [...blocks].reverse()) {
			turnInto(tr, block.pos, found.spec, found.attrs, this.registry);
			if (found.spec.viewState?.open.whenNew === true) {
				setOpen(tr, [block.pos], true);
			}
		}
		const first = blocks[0]?.pos ?? range.from;
		this.dispatchWith(tr, { from: first, to: endOfRun(tr, first, blocks.length) });
	}

	override duplicate(range: TBlockRange): void {
		const view = this.editor;
		if (view != null) {
			const tr = view.state.tr;
			this.dispatchWith(tr, duplicateRange(tr, range));
		}
	}

	override shift(range: TBlockRange, direction: -1 | 1): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		const moved = shiftRange(tr, range, direction);
		if (moved != null) {
			this.dispatchWith(tr, moved);
		}
	}

	override remove(range: TBlockRange): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		const at = removeRange(tr, range);
		tr.setSelection(Selection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)), -1));
		tr.setMeta(SELECTED_KEY, null);
		view.dispatch(tr.scrollIntoView());
		view.focus();
	}

	// MARK: - Markdown and other pages

	override blockSource(range: TBlockRange): TBlockSource | null {
		const doc = this.editor?.state.doc;
		if (doc == null) {
			return null;
		}
		const blocks = rangeBlocks(doc, range);
		const $from = doc.resolve(range.from);
		return {
			markdown: this.source(range),
			top: $from.index(0),
			count: $from.depth === 0 ? blocks.length : 0,
			total: doc.childCount,
			firstLine: blocks[0]?.node.firstChild?.textContent ?? ''
		};
	}

	/** The blocks' Markdown as the file has it, when none changed since the last save; else their text */
	override source(range: TBlockRange): string {
		const doc = this.editor?.state.doc;
		const blocks = doc != null ? rangeBlocks(doc, range) : [];
		return this.env.bytesOf(blocks) ?? blocks.map((b) => b.node.textContent).join('\n\n');
	}

	override copyAsMarkdown(range: TBlockRange): void {
		void this.markdownOf(range)
			.then((markdown) => navigator.clipboard.writeText(markdown))
			.catch((error: unknown) => {
				toasts.add({ title: "Couldn't copy", description: errorText(error), type: 'error' });
			});
	}

	override lastEdit(range: TBlockRange): Promise<TBlockEdit | null> {
		const doc = this.editor?.state.doc;
		return doc != null ? this.env.lastEdit(rangeBlocks(doc, range)) : Promise.resolve(null);
	}

	override count(range: TBlockRange): { words: number; characters: number } {
		const doc = this.editor?.state.doc;
		const text = doc != null ? rangeBlocks(doc, range).map((b) => b.node.textContent) : [];
		return {
			words: text.reduce((sum, t) => sum + (t.match(/\S+/g)?.length ?? 0), 0),
			characters: text.reduce((sum, t) => sum + t.length, 0)
		};
	}

	override async moveTo(range: TBlockRange, path: string): Promise<void> {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const markdown = await this.markdownOf(range);
		const nodes = rangeBlocks(view.state.doc, range).map((b) => b.node);
		try {
			const moved = await this.host.moveTo(path, markdown);
			if (this.editor !== view) {
				await moved.undo();
				return;
			}
			const tr = view.state.tr;
			const at = removeRange(tr, range);
			tr.setSelection(Selection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)), -1));
			view.dispatch(tr.setMeta(SELECTED_KEY, null).scrollIntoView());
			toasts.add({
				title: `Moved to ${moved.title}`,
				type: 'success',
				actionProps: {
					children: 'Undo',
					onClick: () => {
						void moved.undo().then(() => {
							if (this.editor === view) {
								const back = view.state.tr.insert(Math.min(at, view.state.doc.content.size), nodes);
								view.dispatch(back);
							}
						});
					}
				}
			});
		} catch (error) {
			toasts.add({
				title: "Couldn't move the blocks",
				description: errorText(error),
				type: 'error'
			});
		}
	}

	/** The blocks' Markdown: as the file has them, or written by the engine when they changed */
	markdownOf(range: TBlockRange): Promise<string> {
		const doc = this.editor?.state.doc;
		const blocks = doc != null ? rangeBlocks(doc, range) : [];
		const bytes = this.env.bytesOf(blocks);
		return bytes != null ? Promise.resolve(bytes) : this.env.writeBlocks(blocks);
	}

	// MARK: - Block menu

	override openMenu(range: TBlockRange, anchor: TRect): void {
		this.select(range);
		const area = contentArea(this.frameEl);
		const blocks = this.boxAround(range);
		let handle = anchor;
		if (area != null && blocks != null) {
			const shortfall = menuShortfall(anchor, blocks, belowHeader(this.frameEl));
			if (shortfall > 0) {
				const before = area.scrollTop;
				area.scrollTop = before + shortfall;
				const scrolled = area.scrollTop - before;
				handle = new DOMRect(anchor.left, anchor.top - scrolled, anchor.width, anchor.height);
			}
		}
		this.$menu.set({
			range,
			anchor: handle,
			blocks: this.boxAround(range) ?? handle,
			bounds: belowHeader(this.frameEl),
			query: ''
		});
	}

	override closeMenu(): void {
		if (this.$menu.get() != null) {
			this.$menu.set(null);
			this.editor?.focus();
		}
	}

	override setMenuQuery(query: string): void {
		const menu = this.$menu.get();
		if (menu != null && menu.query !== query) {
			this.$menu.set({ ...menu, query });
		}
	}

	private boxAround(range: TBlockRange): DOMRect | null {
		const view = this.editor;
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

	// MARK: - Drag

	override pressHandle(event: PointerEvent, handle: HTMLElement): void {
		const view = this.editor;
		const gutter = this.$gutter.get();
		const block = gutter != null ? this.blockAtPos(gutter.pos) : null;
		if (view == null || block == null || event.button !== 0) {
			return;
		}
		event.preventDefault();
		const range = this.rangeToDrag(block);
		const start = { x: event.clientX, y: event.clientY };
		let isDragging = false;
		const onMove = (e: PointerEvent): void => {
			if (!isDragging && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) {
				isDragging = true;
				this.startDrag(range, start);
			}
			if (isDragging) {
				this.dragTo(e.clientX, e.clientY);
			}
		};
		const stop = (): void => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('pointercancel', onCancel);
			window.removeEventListener('keydown', onKey, true);
		};
		const onUp = (): void => {
			stop();
			if (isDragging) {
				this.dropHere();
			} else {
				this.openMenu(range, handle.getBoundingClientRect());
			}
		};
		const onCancel = (): void => {
			stop();
			this.stopDrag();
		};
		const onKey = (e: KeyboardEvent): void => {
			if (e.key === 'Escape' && isDragging) {
				e.preventDefault();
				e.stopPropagation();
				stop();
				this.stopDrag();
			}
		};
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onCancel);
		window.addEventListener('keydown', onKey, true);
	}

	override openMenuFromHandle(handle: HTMLElement): void {
		const gutter = this.$gutter.get();
		const block = gutter != null ? this.blockAtPos(gutter.pos) : null;
		if (block != null) {
			this.openMenu(this.rangeToDrag(block), handle.getBoundingClientRect());
		}
	}

	private rangeToDrag(block: TBlock): TBlockRange {
		const own = blockRange(block);
		const selected = this.selected();
		if (selected != null && containsRange(selected, own)) {
			return selected;
		}
		return own;
	}

	private startDrag(range: TBlockRange, start: { x: number; y: number }): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		// The lines as they show, so a date's chip and a link's title are in it, which the text leaves out
		const text = rangeBlocks(view.state.doc, range)
			.map(({ node, pos }) => {
				const dom = view.nodeDOM(pos);
				const line = dom instanceof HTMLElement ? dom.querySelector('.kk-line') : null;
				return (line?.textContent ?? node.textContent).slice(0, 200);
			})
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
		this.dropTarget = null;
		document.body.classList.add('kioku-block-dragging');
	}

	private dropTarget: TDropTarget | null = null;

	private dragTo(x: number, y: number): void {
		const drag = this.$drag.get();
		if (drag == null) {
			return;
		}
		const drop = this.dropAtPointer(drag.range, x, y);
		this.dropTarget = drop?.target ?? null;
		this.$drag.set({ ...drag, x, y, target: drop != null ? 0 : null, line: drop?.line ?? null });
	}

	private dropHere(): void {
		const view = this.editor;
		const drag = this.$drag.get();
		const target = this.dropTarget;
		this.stopDrag();
		if (view == null || drag == null || target == null) {
			return;
		}
		const tr = view.state.tr;
		const moved = moveRange(tr, drag.range, target);
		if (moved != null) {
			this.dispatchWith(tr, moved);
		}
	}

	private stopDrag(): void {
		this.$drag.set(null);
		this.dropTarget = null;
		document.body.classList.remove('kioku-block-dragging');
	}

	/**
	 * Where blocks dropped at the pointer land: before the block under it in its upper half, else after it, as the
	 * first of its nested blocks when they show, into it as its last block when the pointer is right of a block that
	 * holds blocks, into an open empty block on its hint, and out to a parent's level when the pointer is left of a
	 * last nested block
	 */
	private dropAtPointer(
		range: TBlockRange,
		x: number,
		y: number
	): { target: TDropTarget; line: TLine } | null {
		const view = this.editor;
		const frame = this.frameEl;
		if (view == null || frame == null) {
			return null;
		}
		const content = view.dom.getBoundingClientRect();
		const frameRect = frame.getBoundingClientRect();
		const lineAt = (top: number, left: number) => ({
			top: top - frameRect.top - 2,
			left: left - frameRect.left,
			width: Math.max(24, content.right - left)
		});
		const hint = document.elementFromPoint(x, y)?.closest('.kk-empty-hint');
		if (hint instanceof HTMLElement && view.dom.contains(hint)) {
			const holder = blockAround(view.state.doc, view.posAtDOM(hint, 0));
			if (holder != null && !(holder.pos >= range.from && holder.pos < range.to)) {
				const box = hint.getBoundingClientRect();
				return { target: { into: holder.pos, isFirst: true }, line: lineAt(box.top, box.left) };
			}
		}
		const block = this.blockAtPointer2(x, y);
		const dom = block != null ? view.nodeDOM(block.pos) : null;
		if (block == null || !(dom instanceof HTMLElement)) {
			return null;
		}
		const rect = dom.getBoundingClientRect();
		const group = groupOf(block);
		const groupDom = group != null ? view.nodeDOM(group.pos) : null;
		const isNestedShown = groupDom instanceof HTMLElement && groupDom.getClientRects().length > 0;
		const line = this.firstLineBox(block, rect);
		const isInside = block.pos >= range.from && block.pos < range.to;
		if (isInside) {
			return null;
		}
		if (y < line.top + line.height / 2) {
			return { target: { before: block.pos }, line: lineAt(rect.top, rect.left) };
		}
		if (isNestedShown && group != null) {
			const firstDom = view.nodeDOM(group.pos + 1);
			const firstRect = firstDom instanceof HTMLElement ? firstDom.getBoundingClientRect() : rect;
			return { target: { before: group.pos + 1 }, line: lineAt(firstRect.top, firstRect.left) };
		}
		const textLeft = this.textLeftOf(block, rect);
		if (holdsBlocks(this.registry.get(blockAttrs(block.node).kind)) && x > textLeft + 40) {
			return {
				target: { into: block.pos, isFirst: false },
				line: lineAt(rect.bottom, textLeft + 24)
			};
		}
		// Left of a last nested block: after its parent, as far out as the pointer is
		let after: TBlock = block;
		let afterRect = rect;
		for (;;) {
			const $after = view.state.doc.resolve(after.pos);
			const isLast = $after.index() === $after.parent.childCount - 1;
			const parent = parentBlock(view.state.doc, after.pos);
			const parentDom = parent != null ? view.nodeDOM(parent.pos) : null;
			if (
				!isLast ||
				parent == null ||
				!(parentDom instanceof HTMLElement) ||
				x >= afterRect.left - 8
			) {
				break;
			}
			after = parent;
			afterRect = parentDom.getBoundingClientRect();
		}
		const end = after.pos + after.node.nodeSize;
		if (end > range.from && end <= range.to) {
			return null;
		}
		return { target: { after: end }, line: lineAt(rect.bottom, afterRect.left) };
	}

	// MARK: - Hover

	private followMouse(event: MouseEvent): void {
		const isSame = this.mouse?.x === event.clientX && this.mouse.y === event.clientY;
		if (isSame && this.isTypingNow) {
			return;
		}
		this.isTypingNow = false;
		this.mouse = { x: event.clientX, y: event.clientY };
		if (this.$drag.get() != null || this.$menu.get() != null || this.hoverRequest !== 0) {
			return;
		}
		this.hoverRequest = requestAnimationFrame(() => {
			this.hoverRequest = 0;
			this.placeGutter();
		});
	}

	private placeGutter(): void {
		const view = this.editor;
		const frame = this.frameEl;
		const mouse = this.mouse;
		if (view == null || frame == null || mouse == null || !view.editable || this.isTypingNow) {
			this.$gutter.set(null);
			return;
		}
		const content = view.dom.getBoundingClientRect();
		const { x, y } = mouse;
		const isNear =
			y >= content.top && y <= content.bottom && x >= content.left - 96 && x <= content.right + 32;
		const block = isNear ? this.blockAtPointer2(x, y) : null;
		const dom = block != null ? view.nodeDOM(block.pos) : null;
		if (block == null || !(dom instanceof HTMLElement)) {
			this.$gutter.set(null);
			return;
		}
		const rect = dom.getBoundingClientRect();
		const line = this.firstLineBox(block, rect);
		const frameRect = frame.getBoundingClientRect();
		const next = {
			pos: block.pos,
			top: Math.round(line.top + line.height / 2 - GUTTER_HEIGHT / 2 - frameRect.top),
			left: Math.round(rect.left - frameRect.left - GUTTER_WIDTH)
		};
		const current = this.$gutter.get();
		if (current?.pos !== next.pos || current.top !== next.top || current.left !== next.left) {
			this.$gutter.set(next);
		}
	}

	/** The innermost block whose own row is at the pointer's height, wherever the pointer is across the page */
	private blockAtPointer2(x: number, y: number): TBlock | null {
		const view = this.editor;
		if (view == null) {
			return null;
		}
		const content = view.dom.getBoundingClientRect();
		const left = Math.min(Math.max(x, content.left + 2), content.right - 2);
		const found = view.posAtCoords({ left, top: y });
		if (found == null) {
			return null;
		}
		let block = blockAround(view.state.doc, found.inside >= 0 ? found.inside : found.pos);
		// A position between a block's line and its nested blocks belongs to the nested block under the pointer
		while (block != null) {
			const group = groupOf(block);
			if (group == null) {
				break;
			}
			let inner: TBlock | null = null;
			group.node.forEach((child, offset) => {
				const pos = group.pos + 1 + offset;
				const dom = view.nodeDOM(pos);
				if (inner == null && dom instanceof HTMLElement) {
					const rect = dom.getBoundingClientRect();
					if (y >= rect.top && y < rect.bottom) {
						inner = { pos, node: child };
					}
				}
			});
			if (inner == null) {
				break;
			}
			block = inner;
		}
		return block;
	}

	/** The box of a block's first line, which the gutter centres on and the drop line measures against */
	private firstLineBox(block: TBlock, rect: DOMRect): { top: number; height: number } {
		const view = this.editor;
		const start = lineStart(block);
		if (view != null && start != null) {
			try {
				const coords = view.coordsAtPos(start);
				if (coords.top >= rect.top - 2 && coords.bottom <= rect.bottom + 2) {
					return { top: coords.top, height: coords.bottom - coords.top };
				}
			} catch {
				// No text to measure; the box below
			}
		}
		return { top: rect.top, height: Math.min(rect.height, GUTTER_HEIGHT) };
	}

	private textLeftOf(block: TBlock, rect: DOMRect): number {
		const view = this.editor;
		const start = lineStart(block);
		if (view == null || start == null) {
			return rect.left;
		}
		try {
			return view.coordsAtPos(start).left;
		} catch {
			return rect.left;
		}
	}

	private blockAtPos(pos: number): TBlock | null {
		const node = this.editor?.state.doc.nodeAt(pos);
		return node != null && node.type.name === 'block' ? { pos, node } : null;
	}

	private pressOutside(event: PointerEvent): void {
		const view = this.editor;
		const target = event.target as Element | null;
		if (
			target != null &&
			this.slashMenu.$menu.get() != null &&
			target.closest('[data-slash-menu]') == null
		) {
			this.slashMenu.close();
		}
		if (view == null || this.selected() == null || target == null) {
			return;
		}
		if (view.dom.contains(target) || target.closest('[data-block-chrome]') != null) {
			return;
		}
		view.dispatch(view.state.tr.setMeta(SELECTED_KEY, null));
	}

	// MARK: - Keys and the selection plugin

	private menuSpec(block: TBlock): TBlockSpec | null {
		const attrs = blockAttrs(block.node);
		const spec = this.registry.get(attrs.kind);
		return spec != null ? this.menus.entryOf(attrs.kind, attrs.data) : null;
	}

	private change(range: TBlockRange, edit: (tr: Transaction, block: TBlock) => void): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		for (const block of rangeBlocks(tr.doc, range)) {
			edit(tr, block);
		}
		this.dispatchWith(tr, range);
	}

	private dispatchWith(tr: Transaction, range: TBlockRange | null): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		tr.setMeta(SELECTED_KEY, range);
		if (range != null) {
			tr.setSelection(
				Selection.near(tr.doc.resolve(Math.min(range.from + 2, tr.doc.content.size)))
			);
		}
		view.dispatch(tr.scrollIntoView());
		view.focus();
	}

	private keyDown(view: EditorView, event: KeyboardEvent): boolean {
		if (!view.editable) {
			return false;
		}
		const menu = this.$menu.get();
		if (menu != null) {
			if (event.key === 'Escape') {
				this.closeMenu();
			} else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey) {
				this.setMenuQuery(menu.query + event.key);
			}
			return true;
		}
		if (!['Shift', 'Meta', 'Control', 'Alt'].includes(event.key)) {
			this.isTypingNow = true;
			if (this.$gutter.get() != null) {
				this.$gutter.set(null);
			}
		}
		const mod = isMac() ? event.metaKey : event.ctrlKey;
		const selected = this.selected();
		const range = selected ?? caretRange(view.state);
		if (mod && event.key === '/' && range != null) {
			this.openMenu(range, this.anchorOf(range));
			return true;
		}
		if (
			mod &&
			event.shiftKey &&
			(event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
			range != null
		) {
			this.moveKeepingCaret(view, range, event.key === 'ArrowUp' ? -1 : 1, selected == null);
			return true;
		}
		if (mod && !event.shiftKey && event.key.toLowerCase() === 'd' && range != null) {
			this.duplicate(range);
			return true;
		}
		if (mod && !event.shiftKey && event.key.toLowerCase() === 'a') {
			return this.selectAll(view);
		}
		const isCopy = mod && !event.shiftKey && !event.altKey && /^[cx]$/i.test(event.key);
		if (isCopy && selected != null) {
			this.copySelected(null, event.key.toLowerCase() === 'x');
			return true;
		}
		const turnKey = /^Digit([0-8])$/.exec(event.code);
		if (selected != null && mod && event.altKey && turnKey != null) {
			const entry = TURN_KEYS[Number(turnKey[1])];
			const spec = entry != null ? this.menus.entries.find((e) => e.id === entry) : null;
			if (spec != null) {
				this.turnInto(selected, spec);
			}
			return true;
		}
		if (selected == null) {
			if (event.key === 'Escape' && range != null) {
				this.select(range);
				return true;
			}
			return false;
		}
		return this.selectedKey(view, event, selected);
	}

	private selectedKey(view: EditorView, event: KeyboardEvent, selected: TBlockRange): boolean {
		switch (event.key) {
			case 'Escape':
				view.dispatch(view.state.tr.setMeta(SELECTED_KEY, null));
				return true;
			case 'Backspace':
			case 'Delete':
				this.remove(selected);
				return true;
			case 'Enter': {
				const tr = view.state.tr.setMeta(SELECTED_KEY, null);
				const block = this.blockAtPos(selected.from);
				const end = block != null ? (lineEnd(block) ?? selected.from + 1) : selected.from + 1;
				tr.setSelection(Selection.near(tr.doc.resolve(end), -1));
				view.dispatch(tr);
				return true;
			}
			case 'ArrowUp':
			case 'ArrowDown': {
				const next = this.stepSelection(
					view.state,
					selected,
					event.key === 'ArrowUp' ? -1 : 1,
					event.shiftKey
				);
				if (next != null) {
					this.select(next);
				}
				return true;
			}
			case 'Tab':
				return true;
			default: {
				const isPrintable = event.key.length === 1 && !event.metaKey && !event.ctrlKey;
				if (isPrintable) {
					view.dispatch(view.state.tr.setMeta(SELECTED_KEY, null));
				}
				return isPrintable;
			}
		}
	}

	/** Arrows move the block selection, Shift extends it; past a nested group's edge it grows to the parent's level */
	private stepSelection(
		state: EditorState,
		selected: TBlockRange,
		direction: -1 | 1,
		isExtending: boolean
	): TBlockRange | null {
		const { doc } = state;
		const $edge = doc.resolve(direction < 0 ? selected.from : selected.to);
		const next = direction < 0 ? $edge.nodeBefore : $edge.nodeAfter;
		if (next == null) {
			const parent = parentBlock(doc, selected.from);
			if (parent == null || !isExtending) {
				return null;
			}
			return this.stepSelection(state, blockRange(parent), direction, true) ?? blockRange(parent);
		}
		const neighbour =
			direction < 0
				? { from: selected.from - next.nodeSize, to: selected.from }
				: { from: selected.to, to: selected.to + next.nodeSize };
		return isExtending
			? { from: Math.min(selected.from, neighbour.from), to: Math.max(selected.to, neighbour.to) }
			: neighbour;
	}

	/** ⌘A selects the line's text, and once it is all selected, every block */
	private selectAll(view: EditorView): boolean {
		const { state } = view;
		const block = blockAround(state.doc, state.selection.from);
		const start = block != null ? lineStart(block) : null;
		const end = block != null ? lineEnd(block) : null;
		const isLineSelected =
			start != null && end != null && state.selection.from === start && state.selection.to === end;
		if (this.selected() == null && start != null && end != null && !isLineSelected && end > start) {
			view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, start, end)));
			return true;
		}
		this.select({ from: 0, to: state.doc.content.size });
		return true;
	}

	/**
	 * ⌘C and ⌘X, and Copy and Cut from the app menu, on selected blocks: their Markdown as the file has it; blocks
	 * changed since the last save are written by the engine first
	 */
	private copySelected(event: ClipboardEvent | null, isCut: boolean): boolean {
		const range = this.selected();
		const doc = this.editor?.state.doc;
		if (range == null || doc == null) {
			return false;
		}
		event?.preventDefault();
		const bytes = this.env.bytesOf(rangeBlocks(doc, range));
		if (bytes != null && event?.clipboardData != null) {
			event.clipboardData.setData('text/plain', bytes);
		} else {
			void this.markdownOf(range)
				.then((markdown) => navigator.clipboard.writeText(markdown))
				.catch((error: unknown) =>
					toasts.add({ title: "Couldn't copy", description: errorText(error), type: 'error' })
				);
		}
		if (isCut) {
			this.remove(range);
		}
		return true;
	}

	private moveKeepingCaret(
		view: EditorView,
		range: TBlockRange,
		direction: -1 | 1,
		isCaret: boolean
	): void {
		const offset = view.state.selection.from - range.from;
		const tr = view.state.tr;
		const moved = shiftRange(tr, range, direction);
		if (moved == null) {
			return;
		}
		if (!isCaret) {
			this.dispatchWith(tr, moved);
			return;
		}
		tr.setSelection(Selection.near(tr.doc.resolve(Math.min(moved.from + offset, moved.to - 1))));
		view.dispatch(tr.scrollIntoView());
	}

	private anchorOf(range: TBlockRange): TRect {
		const gutter = this.$gutter.get();
		const frame = this.frameEl?.getBoundingClientRect();
		if (gutter != null && gutter.pos === range.from && frame != null) {
			return new DOMRect(
				frame.left + gutter.left + GUTTER_WIDTH / 2,
				frame.top + gutter.top,
				18,
				GUTTER_HEIGHT
			);
		}
		const dom = this.editor?.nodeDOM(range.from);
		const rect = dom instanceof HTMLElement ? dom.getBoundingClientRect() : new DOMRect();
		return new DOMRect(rect.left - 22, rect.top, 18, GUTTER_HEIGHT);
	}

	/** Never used: the kernel's editor takes `kernelPlugin` */
	override plugin(): MilkdownPlugin[] {
		return [];
	}

	kernelPlugin(): Plugin {
		return new Plugin<TBlockRange | null>({
			key: SELECTED_KEY,
			state: {
				init: () => null,
				apply: (tr, range) => {
					const meta = tr.getMeta(SELECTED_KEY) as TBlockRange | null | undefined;
					if (meta !== undefined) {
						return meta;
					}
					if (range != null && tr.getMeta(PLACED) != null) {
						return { from: tr.mapping.map(range.from, 1), to: tr.mapping.map(range.to, -1) };
					}
					return tr.docChanged || tr.selectionSet ? null : range;
				}
			},
			view: (view) => {
				this.editor = view;
				return {
					update: (next, previous) => {
						if (next.state.doc !== previous.doc && this.$gutter.get() != null) {
							this.placeGutter();
						}
					},
					destroy: () => {
						if (this.editor === view) {
							this.editor = null;
							this.$gutter.set(null);
							this.$menu.set(null);
							this.stopDrag();
						}
					}
				};
			},
			props: {
				decorations: (state) => {
					const range = SELECTED_KEY.getState(state);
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
					SELECTED_KEY.getState(state) != null ? { class: 'kioku-has-block-selection' } : {},
				handleDOMEvents: {
					keydown: (view, event) => {
						const isHandled = this.keyDown(view, event);
						if (isHandled) {
							event.preventDefault();
						}
						return isHandled;
					},
					copy: (_view, event) => this.copySelected(event, false),
					cut: (_view, event) => this.copySelected(event, true)
				}
			}
		});
	}

	/** Whether the toggle at `pos` is open, for the editor's other parts */
	isOpenAt(pos: number): boolean {
		return this.editor != null && isOpen(this.editor.state, pos);
	}
}

/** What the kernel's chrome needs of its editor: blocks' Markdown and who last edited them */
export interface TKernelChromeEnv {
	/** The blocks' bytes in the file when none changed since the last save, else `null` */
	bytesOf: (blocks: readonly TBlock[]) => string | null;
	/** The blocks written by the Markdown engine */
	writeBlocks: (blocks: readonly TBlock[]) => Promise<string>;
	lastEdit: (blocks: readonly TBlock[]) => Promise<TBlockEdit | null>;
}

interface TLine {
	top: number;
	left: number;
	width: number;
}

type TColor = Parameters<BlockChromeCx['setColor']>[2];
type TColorAttrs = NonNullable<ReturnType<BlockChromeCx['colorOf']>>;

const SELECTED_KEY = new PluginKey<TBlockRange | null>('kioku-kernel-block-selection');

// The `/` menu ids ⌘⌥0 to ⌘⌥8 turn selected blocks into, as in Notion
const TURN_KEYS = ['text', 'h1', 'h2', 'h3', 'todo', 'bullet', 'numbered', 'toggle', 'code'];

function endOfRun(tr: Transaction, from: number, count: number): number {
	let pos = from;
	for (let i = 0; i < count; i++) {
		const node = tr.doc.nodeAt(pos);
		if (node == null) {
			break;
		}
		pos += node.nodeSize;
	}
	return pos;
}

function errorText(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function isMac(): boolean {
	return /Mac|iPhone|iPad/.test(navigator.platform);
}
