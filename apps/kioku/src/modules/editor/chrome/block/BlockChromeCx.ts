import { createState } from 'feature-state';
import { Fragment, type Node } from 'prosemirror-model';
import {
	NodeSelection,
	Plugin,
	Selection,
	TextSelection,
	type EditorState,
	type Transaction
} from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { toasts } from '@/components';
import { errorMessage } from '@/lib';
import { blocksHtml, writeClipboard } from '../../clipboard/clipboard';
import { emptyBlock } from '../../model/read';
import { blockAttrs, nodeType, wikiValue } from '../../model/schema';
import {
	blockAround,
	blockAt,
	blockRange,
	caretRange,
	containsRange,
	duplicateRange,
	flipCheck,
	groupOf,
	indent,
	lineEnd,
	lineStart,
	newBlock,
	nextKind,
	outdent,
	rangeBlocks,
	removeRange,
	selectionRange,
	shiftRange,
	turnInto,
	type TBlock,
	type TBlockRange
} from '../../ops/blocks';
import { lineAbove, lineBelow } from '../../ops/keys';
import { cellAt } from '../../ops/table';
import { isKeys, runBlockAction } from '../../spec/actions';
import type { BlockRegistry } from '../../spec/registry';
import { type TBlockAction, type TBlockAttrs, type TBlockDefinition } from '../../spec/types';
import { $lastColor, rememberColor } from '../../state/last-color';
import { isOpen, setOpen, toggleOpen } from '../../state/view-state';
import { OPEN_MENU_EVENT, type TOpenMenu } from '../../view/block-view';
import { isLinkRow } from '../../view/decorations';
import { linkAttrs } from '../../view/inline-views';
import type { MenuCatalog, TMenuEntry } from '../catalog';
import type { TBlockChromeHost, TBlockEdit } from '../chrome-host';
import type { TColor, TColorAttrs } from '../colors';
import { belowHeader, contentArea, type TBox } from '../placement';
import type { SlashMenuCx } from '../SlashMenuCx';
import type { TAttached } from './attached';
import {
	boxAround,
	GUTTER_HEIGHT,
	GUTTER_WIDTH,
	gutterAt,
	rangeInBox,
	ViewLayout,
	type TGutter,
	type TMarquee,
	type TRect
} from './block-layout';
import { BlockDragCx } from './BlockDragCx';
import { BlockHistory } from './BlockHistory';
import {
	BLOCK_SELECTION,
	blockSelection,
	BlockSelection,
	blockSelectionDecorations,
	blockSelectionState,
	mapRun,
	setBlockSelection,
	stepSelection
} from './BlockSelection';

/**
 * Notion's block chrome for one editor: the hover gutter with `+` and the handle, dragging with a drop line, the blue
 * block selection with its keys, and the block menu. `BlockGutter` and `BlockMenu` draw the gutter, drag preview and
 * menu from `$gutter`, `$drag` and `$menu` and act through this class's public members. The block menu names
 * blocks by the `/` menu's entries, matched by id. Copying selected blocks copies their Markdown as the file has
 * it, and Move to reaches the page through `host`.
 */
export class BlockChromeCx {
	readonly $gutter = createState<TGutter | null>(null);
	readonly $menu = createState<TBlockMenu | null>(null);
	/** The selection rectangle while it is dragged, in viewport coordinates */
	readonly $marquee = createState<TMarquee | null>(null);
	private readonly attached: TAttached = { view: null, frame: null };
	readonly selection = new BlockSelection(this.attached);
	private readonly history = new BlockHistory(this.attached);
	private mouse: { x: number; y: number } | null = null;
	private hoverRequest = 0;
	private isTypingNow = false;
	readonly drag: BlockDragCx;

	constructor(
		private readonly slashMenu: SlashMenuCx,
		readonly host: TBlockChromeHost,
		private readonly registry: BlockRegistry,
		private readonly menus: MenuCatalog,
		private readonly env: TBlockChromeEnv
	) {
		this.drag = new BlockDragCx(this.attached, registry, this.selection, () => env.acceptsFiles());
	}

	mount(frame: HTMLElement): () => void {
		this.attached.frame = frame;
		const onMove = (event: MouseEvent): void => this.followMouse(event);
		const onDown = (event: PointerEvent): void => {
			if (!this.pressToSelect(event)) {
				this.pressOutside(event);
			}
		};
		// A block's part asks for its menu, such as a toolbar's ⋯
		const onOpenMenu = (event: Event): void => {
			const { pos, anchor } = (event as CustomEvent<TOpenMenu>).detail;
			const block = this.blockAtPos(pos);
			if (block != null) {
				this.openMenu(blockRange(block), anchor.getBoundingClientRect());
			}
		};
		document.addEventListener('mousemove', onMove, { passive: true });
		document.addEventListener('pointerdown', onDown, true);
		frame.addEventListener(OPEN_MENU_EVENT, onOpenMenu);
		return () => {
			document.removeEventListener('mousemove', onMove);
			document.removeEventListener('pointerdown', onDown, true);
			frame.removeEventListener(OPEN_MENU_EVENT, onOpenMenu);
			cancelAnimationFrame(this.hoverRequest);
			if (this.attached.frame === frame) {
				this.attached.frame = null;
			}
		};
	}

	// MARK: - Selection

	describe(range: TBlockRange): { block: TBlock; spec: TMenuEntry | null }[] {
		return this.selection.blocksOf(range).map((block) => ({ block, spec: this.menuSpec(block) }));
	}

	/** The block's own rows for the block menu, such as an image's Caption, when the range is one block */
	actionsOf(range: TBlockRange): TBlockAction[] {
		const blocks = this.selection.blocksOf(range);
		const only = blocks.length === 1 ? blocks[0] : undefined;
		return only != null ? (this.registry.get(blockAttrs(only.node).kind)?.actions ?? []) : [];
	}

	/** Has the block's parts carry out one of its actions; `false` when none did */
	runAction(range: TBlockRange, id: string): boolean {
		const dom = this.attached.view?.nodeDOM(range.from);
		return dom instanceof HTMLElement && runBlockAction(dom, id);
	}

	turnIntoTargets(range: TBlockRange): TMenuEntry[] {
		const blocks = this.selection.blocksOf(range);
		// Layouts, such as columns, hold blocks without a line of their own to turn
		const isText = blocks.every(
			(b) =>
				b.node.firstChild?.type.name !== 'atom' &&
				this.registry.get(blockAttrs(b.node).kind)?.traits?.layout == null
		);
		if (!isText) {
			return [];
		}
		const targets = this.menus.turnIntoTargets();
		// Notion's Page, after the headings, for one block on a page that can hold pages
		const page = this.menus.entries.find((entry) => entry.id === TURN_INTO_PAGE);
		if (blocks.length !== 1 || page == null || this.host.createPageFrom == null) {
			return targets;
		}
		const headings = targets.filter((entry) => /^h\d$/.test(entry.id)).length;
		const after = Math.max(1, targets.findIndex((entry) => /^h\d$/.test(entry.id)) + headings);
		return [...targets.slice(0, after), page, ...targets.slice(after)];
	}

	colorOf(range: TBlockRange): TColorAttrs | null {
		for (const block of this.selection.blocksOf(range)) {
			const attrs = blockAttrs(block.node);
			if (this.registry.get(attrs.kind)?.colors === true) {
				const pick = (key: string): string | null =>
					(attrs.data[key] as string | undefined) ?? null;
				return { color: pick('color'), background: pick('background') };
			}
		}
		return null;
	}

	// MARK: - Actions

	setColor(range: TBlockRange, key: 'color' | 'background', color: TColor): void {
		this.change(range, (tr, block) => {
			const attrs = blockAttrs(block.node);
			if (this.registry.get(attrs.kind)?.colors === true) {
				// Notion's choice: a text color or a background, never both; `default` clears both
				const value = color !== 'default' ? color : undefined;
				const data = {
					...attrs.data,
					color: key === 'color' ? value : undefined,
					background: key === 'background' ? value : undefined
				};
				tr.setNodeMarkup(block.pos, undefined, { ...attrs, data });
			}
		});
		rememberColor(key, color);
	}

	addBlock(isAbove: boolean): void {
		const view = this.attached.view;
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

	turnInto(range: TBlockRange, spec: TMenuEntry): void {
		if (spec.id === TURN_INTO_PAGE) {
			void this.turnIntoPage(range);
			return;
		}
		const found = this.registry.slash(spec.id);
		if (found != null) {
			this.turnBlocks(range, found.spec, found.attrs);
		}
	}

	/**
	 * Notion's Turn into Page: the block's text becomes a new page's title and its nested blocks the page's text, and
	 * a link to the page takes the block's place. The page doesn't open. The turn is one step of the editor's history,
	 * whose undo, by ⌘Z or the toast, deletes the page and puts the block back.
	 */
	async turnIntoPage(range: TBlockRange): Promise<void> {
		const view = this.attached.view;
		const create = this.host.createPageFrom;
		const block = this.selection.blocksOf(range)[0];
		if (view == null || create == null || block == null) {
			return;
		}
		const line = block.node.firstChild;
		const title = line?.type.name === 'line' ? line.textContent.trim() : '';
		const group = groupOf(block);
		const children =
			group != null
				? rangeBlocks(view.state.doc, {
						from: group.pos + 1,
						to: group.pos + group.node.nodeSize - 1
					})
				: [];
		try {
			const markdown = children.length > 0 ? await this.markdownOfBlocks(children) : '';
			const made = await create(title, markdown);
			// The block may have moved while the page was written, or taken new spans from a save, but must hold the same
			const at = this.attached.view === view ? sameBlockIn(view.state.doc, block) : null;
			if (at == null) {
				await made.undo();
				return;
			}
			const link = linkAttrs(made.link);
			if (link == null) {
				return;
			}
			const replacement = newBlock(
				this.registry.require('text'),
				{},
				Fragment.from(nodeType('wiki_link').create(link))
			);
			const tr = view.state.tr.replaceWith(at, at + block.node.nodeSize, replacement);
			tr.setSelection(Selection.near(tr.doc.resolve(at + replacement.nodeSize), -1));
			// The caret after the link
			this.history.dispatchTied(view, setBlockSelection(tr, null).scrollIntoView(), {
				change: made,
				title: 'Turned into a page',
				what: 'turning it into a page'
			});
		} catch (error) {
			toasts.add({
				title: "Couldn't turn it into a page",
				description: errorMessage(error),
				type: 'error'
			});
		}
	}

	duplicate(range: TBlockRange): void {
		const view = this.attached.view;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		// Bottom up, each run's copies right after it; the copies above move the ones made below
		const made: { range: TBlockRange; steps: number }[] = [];
		for (const run of [...this.selection.runsFor(range)].reverse()) {
			made.push({ range: duplicateRange(tr, run), steps: tr.steps.length });
		}
		this.selection.dispatch(
			tr,
			made.reverse().map(({ range: copy, steps }) => mapRun(tr.mapping.slice(steps), copy))
		);
	}

	shift(range: TBlockRange, direction: -1 | 1): void {
		const view = this.attached.view;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		const moved = shiftRange(tr, range, direction);
		if (moved != null) {
			this.selection.dispatch(tr, moved);
		}
	}

	remove(range: TBlockRange): void {
		const view = this.attached.view;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		let at = range.from;
		for (const run of [...this.selection.runsFor(range)].reverse()) {
			at = removeRange(tr, run);
		}
		tr.setSelection(Selection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)), -1));
		setBlockSelection(tr, null);
		view.dispatch(tr.scrollIntoView());
		view.focus();
	}

	// MARK: - Markdown and other pages

	/** The blocks' Markdown as the file has it, when none changed since the last save; else their text */
	source(range: TBlockRange): string {
		const blocks = this.selection.blocksOf(range);
		return this.env.bytesOf(blocks) ?? blocks.map((b) => b.node.textContent).join('\n\n');
	}

	/** Copies the blocks as ⌘C does: their Markdown as text, and their HTML for apps that paste it formatted */
	copyAsMarkdown(range: TBlockRange): void {
		const html = blocksHtml(
			this.selection.blocksOf(range).map((b) => b.node),
			this.registry
		);
		writeClipboard(this.markdownOf(range), html).catch((error: unknown) =>
			toasts.add({ title: "Couldn't copy", description: errorMessage(error), type: 'error' })
		);
	}

	lastEdit(range: TBlockRange): Promise<TBlockEdit | null> {
		return this.env.lastEdit(this.selection.blocksOf(range));
	}

	count(range: TBlockRange): { words: number; characters: number } {
		const text = this.selection.blocksOf(range).map((b) => b.node.textContent);
		return {
			words: text.reduce((sum, t) => sum + (t.match(/\S+/g)?.length ?? 0), 0),
			characters: text.reduce((sum, t) => sum + t.length, 0)
		};
	}

	/**
	 * Notion's Move to: the blocks go to the end of the page at `path` and out of this one, as one step of the editor's
	 * history, whose undo, by ⌘Z or the toast, takes them out there and puts them back here
	 */
	async moveTo(range: TBlockRange, path: string): Promise<void> {
		const view = this.attached.view;
		if (view == null) {
			return;
		}
		const markdown = await this.markdownOf(range);
		try {
			const moved = await this.host.moveTo(path, markdown);
			if (this.attached.view !== view) {
				await moved.undo();
				return;
			}
			const tr = view.state.tr;
			let at = range.from;
			for (const run of [...this.selection.runsFor(range)].reverse()) {
				at = removeRange(tr, run);
			}
			tr.setSelection(Selection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)), -1));
			this.history.dispatchTied(view, setBlockSelection(tr, null).scrollIntoView(), {
				change: moved,
				title: `Moved to ${moved.title}`,
				what: 'the move'
			});
		} catch (error) {
			toasts.add({
				title: "Couldn't move the blocks",
				description: errorMessage(error),
				type: 'error'
			});
		}
	}

	/** Blocks' Markdown: as the file has them, or written by the engine when they changed */
	private markdownOfBlocks(blocks: readonly TBlock[]): Promise<string> {
		const bytes = this.env.bytesOf(blocks);
		return bytes != null ? Promise.resolve(bytes) : this.env.writeBlocks(blocks);
	}

	/** The blocks' Markdown: as the file has them, or written by the engine when they changed */
	markdownOf(range: TBlockRange): Promise<string> {
		const doc = this.attached.view?.state.doc;
		const runs =
			doc != null ? this.selection.runsFor(range).map((run) => rangeBlocks(doc, run)) : [];
		return Promise.all(
			runs.map((blocks) => {
				const bytes = this.env.bytesOf(blocks);
				return bytes != null ? Promise.resolve(bytes) : this.env.writeBlocks(blocks);
			})
		).then((parts) => parts.join('\n\n'));
	}

	// MARK: - Block menu

	openMenu(range: TBlockRange, anchor: TRect, isMoving = false): void {
		if (this.selection.runsFor(range).length === 1) {
			this.selection.select(range);
		}
		const layout = this.layout();
		// The page never scrolls for the menu: it opens where there is room, and its actions scroll inside it
		this.$menu.set({
			range,
			anchor,
			blocks: (layout != null ? boxAround(layout, range) : null) ?? anchor,
			bounds: belowHeader(this.attached.frame),
			query: '',
			isMoving
		});
	}

	closeMenu(): void {
		if (this.$menu.get() != null) {
			this.$menu.set(null);
			this.attached.view?.focus();
		}
	}

	setMenuQuery(query: string): void {
		const menu = this.$menu.get();
		if (menu != null && menu.query !== query) {
			this.$menu.set({ ...menu, query });
		}
	}

	// MARK: - Drag

	pressHandle(event: PointerEvent, handle: HTMLElement): void {
		const gutter = this.$gutter.get();
		const block = gutter != null ? this.blockAtPos(gutter.pos) : null;
		if (block == null) {
			return;
		}
		const range = this.rangeToDrag(block);
		this.drag.press(event, range, {
			start: () => this.$gutter.set(null),
			click: () => this.openMenu(range, handle.getBoundingClientRect())
		});
	}

	openMenuFromHandle(handle: HTMLElement): void {
		const gutter = this.$gutter.get();
		const block = gutter != null ? this.blockAtPos(gutter.pos) : null;
		if (block != null) {
			this.openMenu(this.rangeToDrag(block), handle.getBoundingClientRect());
		}
	}

	private rangeToDrag(block: TBlock): TBlockRange {
		const own = blockRange(block);
		const selected = this.selection.selected();
		if (selected != null && containsRange(selected, own)) {
			return selected;
		}
		return own;
	}

	// MARK: - Hover

	private followMouse(event: MouseEvent): void {
		const isSame = this.mouse?.x === event.clientX && this.mouse.y === event.clientY;
		if (isSame && this.isTypingNow) {
			return;
		}
		this.isTypingNow = false;
		this.mouse = { x: event.clientX, y: event.clientY };
		if (this.drag.$drag.get() != null || this.$menu.get() != null || this.hoverRequest !== 0) {
			return;
		}
		this.hoverRequest = requestAnimationFrame(() => {
			this.hoverRequest = 0;
			this.placeGutter();
		});
	}

	private placeGutter(): void {
		const view = this.attached.view;
		const frame = this.attached.frame;
		const mouse = this.mouse;
		if (view == null || frame == null || mouse == null || !view.editable || this.isTypingNow) {
			this.$gutter.set(null);
			return;
		}
		const layout = new ViewLayout(view, this.registry);
		const next = gutterAt(layout, mouse.x, mouse.y, frame.getBoundingClientRect());
		const current = this.$gutter.get();
		if (next == null) {
			this.$gutter.set(null);
		} else if (
			current?.pos !== next.pos ||
			current.top !== next.top ||
			current.left !== next.left
		) {
			this.$gutter.set(next);
		}
	}

	private blockAtPoint(x: number, y: number): TBlock | null {
		return this.layout()?.blockAtPoint(x, y) ?? null;
	}

	private layout(): ViewLayout | null {
		const view = this.attached.view;
		return view != null ? new ViewLayout(view, this.registry) : null;
	}

	private blockAtPos(pos: number): TBlock | null {
		const doc = this.attached.view?.state.doc;
		return doc != null ? blockAt(doc, pos) : null;
	}

	/**
	 * A press that selects blocks, as in Notion: Shift+click on a block extends the block selection to it, and a drag
	 * from the page's margin draws a rectangle that selects the blocks it touches. `false` for any other press.
	 */
	private pressToSelect(event: PointerEvent): boolean {
		const view = this.attached.view;
		const frame = this.attached.frame;
		const target = event.target as Element | null;
		if (view == null || frame == null || target == null || event.button !== 0 || !view.editable) {
			return false;
		}
		const selected = this.selection.selected();
		const mod = isMac() ? event.metaKey : event.ctrlKey;
		if (mod && event.shiftKey && view.dom.contains(target)) {
			const block = this.blockAtPoint(event.clientX, event.clientY);
			if (block == null) {
				return false;
			}
			event.preventDefault();
			this.selection.toggle(block);
			return true;
		}
		if (event.shiftKey && selected != null && view.dom.contains(target)) {
			const block = this.blockAtPoint(event.clientX, event.clientY);
			if (block == null) {
				return false;
			}
			event.preventDefault();
			const from = Math.min(selected.from, block.pos) + 1;
			const to = Math.max(selected.to - 1, block.pos + 1);
			this.selection.select(selectionRange(view.state.doc, from, to) ?? selected);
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
			view.dispatch(setBlockSelection(lineAtEnd(view.state), null).scrollIntoView());
			view.focus();
			return;
		}
		const block = this.blockAtPoint(x, y);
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

	/** Selects the blocks a selection rectangle touches, at the level where they are siblings */
	private selectInBox(box: TMarquee): void {
		const layout = this.layout();
		if (layout == null) {
			return;
		}
		const range = rangeInBox(layout, box);
		const current = this.selection.selected();
		if (range?.from !== current?.from || range?.to !== current?.to) {
			this.selection.select(range);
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

	// MARK: - Keys and the selection plugin

	private menuSpec(block: TBlock): TMenuEntry | null {
		const attrs = blockAttrs(block.node);
		const spec = this.registry.get(attrs.kind);
		return spec != null ? this.menus.entryOf(attrs.kind, attrs.data) : null;
	}

	/** Edits each block of the selection's runs in place, keeping their positions */
	private change(range: TBlockRange, edit: (tr: Transaction, block: TBlock) => void): void {
		const view = this.attached.view;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		for (const block of this.selection.blocksOf(range)) {
			edit(tr, block);
		}
		this.selection.dispatch(tr, this.selection.runsFor(range));
	}

	private turnBlocks(range: TBlockRange, spec: TBlockDefinition, attrs: TBlockAttrs): void {
		const view = this.attached.view;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		const turned = this.selection.runsFor(range).map((run) => {
			const from = tr.mapping.map(run.from);
			const blocks = rangeBlocks(tr.doc, { from, to: tr.mapping.map(run.to, -1) });
			// Bottom up, so the blocks above keep their positions
			for (const block of [...blocks].reverse()) {
				turnInto(tr, block.pos, spec, attrs, this.registry);
				if (spec.traits?.open?.whenNew === true) {
					setOpen(tr, [block.pos], true);
				}
			}
			return { from, to: endOfRun(tr, from, blocks.length) };
		});
		this.selection.dispatch(tr, turned);
	}

	/** The block a spec's shortcut key turns selected blocks into, as ⌘⌥1 makes Heading 1, the keys the caret has */
	private turnKeyOf(event: KeyboardEvent): { spec: TBlockDefinition; attrs: TBlockAttrs } | null {
		for (const spec of this.registry.specs) {
			for (const shortcut of spec.shortcuts ?? []) {
				if (shortcut.keys != null && isKeys(event, shortcut.keys, isMac())) {
					return { spec, attrs: shortcut.attrs ?? {} };
				}
			}
		}
		return null;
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
		const selected = this.selection.selected();
		const range = selected ?? caretRange(view.state);
		if (mod && event.key === '/' && range != null) {
			this.openMenu(range, this.anchorOf(range));
			return true;
		}
		// Move to for the selected blocks, as Notion's ⌘⇧P; without a selection it moves the page, see `PAGE_KEYS`
		if (mod && event.shiftKey && event.code === 'KeyP' && selected != null) {
			this.openMenu(selected, this.anchorOf(selected), true);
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
		// The color picked last, as Notion's ⌘⇧H; on selected text the marks' keymap gives it
		const last = $lastColor.get();
		if (mod && event.shiftKey && event.code === 'KeyH' && selected != null && last != null) {
			for (const run of this.selection.runs()) {
				this.setColor(run, last.key, last.color);
			}
			return true;
		}
		if (mod && !event.shiftKey && event.key.toLowerCase() === 'd' && range != null) {
			this.duplicate(range);
			return true;
		}
		if (mod && !event.shiftKey && event.key.toLowerCase() === 'a') {
			return this.selectAll(view);
		}
		if (mod && !event.shiftKey && !event.altKey && event.key === 'Enter') {
			return this.modEnter(view, selected);
		}
		const isPlainArrow =
			(event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
			!event.shiftKey &&
			!event.altKey &&
			!event.metaKey &&
			!event.ctrlKey;
		if (isPlainArrow && (selected == null || view.state.selection instanceof NodeSelection)) {
			return this.arrowPast(view, event.key === 'ArrowUp' ? -1 : 1);
		}
		const isCopy = mod && !event.shiftKey && !event.altKey && /^[cx]$/i.test(event.key);
		if (isCopy && selected != null) {
			this.copySelected(null, event.key.toLowerCase() === 'x');
			return true;
		}
		const turn = selected != null ? this.turnKeyOf(event) : null;
		if (selected != null && turn != null) {
			this.turnBlocks(selected, turn.spec, turn.attrs);
			return true;
		}
		const action =
			selected != null
				? this.actionsOf(selected).find((a) => a.keys != null && isKeys(event, a.keys, isMac()))
				: undefined;
		if (selected != null && action != null) {
			this.runAction(selected, action.id);
			return true;
		}
		if (selected == null) {
			if (event.key === 'Escape' && range != null) {
				this.selection.select(range);
				return true;
			}
			return false;
		}
		return this.selectedKey(view, event, selected);
	}

	private selectedKey(view: EditorView, event: KeyboardEvent, selected: TBlockRange): boolean {
		switch (event.key) {
			case 'Escape':
				view.dispatch(setBlockSelection(view.state.tr, null));
				this.host.onEscapeOut?.();
				return true;
			case 'Backspace':
			case 'Delete':
				this.remove(selected);
				return true;
			case 'Enter': {
				const block = this.blockAtPos(selected.from);
				const isOne = block != null && selected.to === block.pos + block.node.nodeSize;
				if (isOne && this.openLinkRow(block)) {
					return true;
				}
				// A divider, an image or a view stays selected, as Notion's do
				if (block == null || block.node.firstChild?.type.name === 'atom') {
					return true;
				}
				// An equation opens its TeX in its popover, selected whole
				if (this.isPopoverSource(block)) {
					const code = block.node.firstChild;
					const end = block.pos + 1 + (code?.nodeSize ?? 2) - 1;
					const tr = setBlockSelection(view.state.tr, null);
					view.dispatch(tr.setSelection(TextSelection.create(tr.doc, block.pos + 2, end)));
					return true;
				}
				const tr = setBlockSelection(view.state.tr, null);
				const end = lineEnd(block) ?? selected.from + 1;
				tr.setSelection(Selection.near(tr.doc.resolve(end), -1));
				view.dispatch(tr);
				return true;
			}
			case ' ': {
				const block = this.blockAtPos(selected.from);
				if (block != null && selected.to === block.pos + block.node.nodeSize) {
					this.runPrimary(block);
				}
				return true;
			}
			case 'ArrowUp':
			case 'ArrowDown': {
				const next = stepSelection(
					view.state.doc,
					selected,
					event.key === 'ArrowUp' ? -1 : 1,
					event.shiftKey
				);
				if (next != null) {
					this.selection.select(next);
				}
				return true;
			}
			case 'Tab': {
				// Nests the blocks in the block above, or lifts them, with their nested blocks
				const tr = view.state.tr;
				const moved = this.selection.runsFor(selected).flatMap((run) => {
					const mapped = mapRun(tr.mapping, run);
					const done = event.shiftKey
						? outdent(tr, mapped, this.registry)
						: indent(tr, mapped, this.registry);
					const $moved = done != null ? tr.doc.resolve(done.from) : null;
					if (!event.shiftKey && $moved != null && $moved.depth >= 2) {
						if (this.registry.get(blockAttrs($moved.node(-1)).kind)?.traits?.open != null) {
							setOpen(tr, [$moved.before(-1)], true);
						}
					}
					return done != null ? [{ range: done, steps: tr.steps.length }] : [];
				});
				if (moved.length > 0) {
					this.selection.dispatch(
						tr,
						moved.map(({ range, steps }) => mapRun(tr.mapping.slice(steps), range))
					);
				}
				return true;
			}
			default: {
				// Typing over selected blocks does nothing and keeps them selected, as in Notion, so a stray Escape
				// never sends the next words to the start of the block; Enter goes back to its end
				return event.key.length === 1 && !event.metaKey && !event.ctrlKey;
			}
		}
	}

	/**
	 * ⌘Enter on selected blocks acts on them: opens or closes toggles, checks to-dos, runs one block's primary action,
	 * such as an image's Full screen, or opens a page link. With the caret on a page link's line it opens the page; toggles and to-dos at the caret are the
	 * keys' own.
	 */
	private modEnter(view: EditorView, selected: TBlockRange | null): boolean {
		if (selected == null) {
			const block = blockAround(view.state.doc, view.state.selection.from);
			return block != null && this.openLinkRow(block);
		}
		const blocks = this.selection.blocksOf(selected);
		const only = blocks.length === 1 ? blocks[0] : undefined;
		if (only != null && (this.openLinkRow(only) || this.runPrimary(only))) {
			return true;
		}
		const tr = view.state.tr;
		for (const block of blocks) {
			if (this.registry.get(blockAttrs(block.node).kind)?.traits?.open != null) {
				toggleOpen(tr, block.pos);
			} else {
				flipCheck(tr, block, this.registry);
			}
		}
		this.selection.dispatch(tr, this.selection.runsFor(selected));
		return true;
	}

	/**
	 * Plain ↑ and ↓ from a line's edge onto a divider, an image or a view select it in blue, as in Notion, and the next
	 * arrow goes on past it. ↓ from such a block at the page's end adds a text line below, as from code.
	 */
	private arrowPast(view: EditorView, direction: -1 | 1): boolean {
		const { state } = view;
		const { selection } = state;
		const isPassing = selection instanceof NodeSelection;
		if (!isPassing) {
			const cell = cellAt(state);
			const isInnerRow =
				cell != null && (direction < 0 ? cell.row > 0 : cell.row < cell.table.childCount - 1);
			if (!selection.empty || isInnerRow || !view.endOfTextblock(direction < 0 ? 'up' : 'down')) {
				return false;
			}
		}
		const block = isPassing
			? this.blockAtPos(selection.from)
			: blockAround(state.doc, selection.from);
		if (block == null) {
			return false;
		}
		const next =
			direction < 0
				? lineAbove(state, block, this.registry)
				: lineBelow(state, block, this.registry);
		const tr = state.tr;
		if (next != null && (isAtom(next) || this.isPopoverSource(next))) {
			view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, next.pos)).scrollIntoView());
			return true;
		}
		if (!isPassing) {
			// WebKit's own arrows don't go into an empty line, such as one Enter at a line's start left above it
			const line = next?.node.firstChild;
			if (next == null || line?.type.name !== 'line' || line.content.size > 0) {
				return false;
			}
			view.dispatch(tr.setSelection(TextSelection.create(tr.doc, next.pos + 2)).scrollIntoView());
			return true;
		}
		if (next == null) {
			if (direction > 0) {
				const end = tr.doc.content.size;
				tr.insert(end, emptyBlock());
				view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 2)).scrollIntoView());
			}
			return true;
		}
		const first = next.node.firstChild;
		const caret =
			direction > 0
				? Selection.findFrom(tr.doc.resolve(next.pos + 1), 1, true)
				: Selection.findFrom(tr.doc.resolve(next.pos + 1 + (first?.nodeSize ?? 0)), -1, true);
		if (caret != null) {
			view.dispatch(tr.setSelection(caret).scrollIntoView());
		}
		return true;
	}

	/** Whether a block edits its source in a popover, as an equation does, so arrows select it on their way past */
	private isPopoverSource(block: TBlock): boolean {
		return this.registry.get(blockAttrs(block.node).kind)?.view?.source === 'popover';
	}

	/** Opens the page a line holding only a page link links to, `false` for any other block */
	private openLinkRow(block: TBlock): boolean {
		const line = block.node.firstChild;
		if (blockAttrs(block.node).kind !== 'text' || line?.type.name !== 'line' || !isLinkRow(line)) {
			return false;
		}
		let value: string | null = null;
		line.forEach((child) => {
			if (child.type.name === 'wiki_link') {
				value = wikiValue(child);
			}
		});
		if (value == null) {
			return false;
		}
		this.host.openLink(value);
		return true;
	}

	/** Runs the block's primary action, as an image's Full screen; `false` for a block without one or that refused */
	private runPrimary(block: TBlock): boolean {
		const primary = this.registry.get(blockAttrs(block.node).kind)?.actions?.find((a) => a.primary);
		return primary != null && this.runAction(blockRange(block), primary.id);
	}

	/** ⌘A selects the line's text, and once it is all selected, every block */
	private selectAll(view: EditorView): boolean {
		const { state } = view;
		const block = blockAround(state.doc, state.selection.from);
		const start = block != null ? lineStart(block) : null;
		const end = block != null ? lineEnd(block) : null;
		const isLineSelected =
			start != null && end != null && state.selection.from === start && state.selection.to === end;
		if (
			this.selection.selected() == null &&
			start != null &&
			end != null &&
			!isLineSelected &&
			end > start
		) {
			view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, start, end)));
			return true;
		}
		this.selection.select({ from: 0, to: state.doc.content.size });
		return true;
	}

	/**
	 * ⌘C and ⌘X, and Copy and Cut from the app menu, on selected blocks: their Markdown as the file has it, and their
	 * HTML for other apps; blocks changed since the last save are written by the engine first
	 */
	private copySelected(event: ClipboardEvent | null, isCut: boolean): boolean {
		const range = this.selection.selected();
		const doc = this.attached.view?.state.doc;
		if (range == null || doc == null) {
			return false;
		}
		event?.preventDefault();
		const runs = this.selection.runsFor(range).map((run) => rangeBlocks(doc, run));
		const parts = runs.map((blocks) => this.env.bytesOf(blocks));
		const bytes = parts.every((part) => part != null) ? parts.join('\n\n') : null;
		const html = blocksHtml(
			runs.flat().map((b) => b.node),
			this.registry
		);
		if (bytes != null && event?.clipboardData != null) {
			event.clipboardData.setData('text/plain', bytes);
			event.clipboardData.setData('text/html', html);
		} else {
			writeClipboard(bytes ?? this.markdownOf(range), html).catch((error: unknown) =>
				toasts.add({ title: "Couldn't copy", description: errorMessage(error), type: 'error' })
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
			this.selection.dispatch(tr, moved);
			return;
		}
		tr.setSelection(Selection.near(tr.doc.resolve(Math.min(moved.from + offset, moved.to - 1))));
		view.dispatch(tr.scrollIntoView());
	}

	private anchorOf(range: TBlockRange): TRect {
		const gutter = this.$gutter.get();
		const frame = this.attached.frame?.getBoundingClientRect();
		if (gutter != null && gutter.pos === range.from && frame != null) {
			return new DOMRect(
				frame.left + gutter.left + GUTTER_WIDTH / 2,
				frame.top + gutter.top,
				18,
				GUTTER_HEIGHT
			);
		}
		const dom = this.attached.view?.nodeDOM(range.from);
		const rect = dom instanceof HTMLElement ? dom.getBoundingClientRect() : new DOMRect();
		return new DOMRect(rect.left - 22, rect.top, 18, GUTTER_HEIGHT);
	}

	plugin(): Plugin {
		return new Plugin<TBlockRange[] | null>({
			key: BLOCK_SELECTION,
			appendTransaction: (trs, previous, next) => this.history.follow(trs, previous, next),
			state: blockSelectionState,
			view: (view) => {
				this.attached.view = view;
				return {
					update: (next, previous) => {
						if (next.state.doc !== previous.doc && this.$gutter.get() != null) {
							this.placeGutter();
						}
					},
					destroy: () => {
						if (this.attached.view === view) {
							this.attached.view = null;
							this.$gutter.set(null);
							this.$menu.set(null);
							this.drag.endFiles();
							this.drag.stop();
							// Their steps go with the editor's history
							this.history.detach();
						}
					}
				};
			},
			props: {
				decorations: (state) => blockSelectionDecorations(state),
				attributes: (state): Record<string, string> =>
					blockSelection(state) != null ? { class: 'kioku-has-block-selection' } : {},
				handleDOMEvents: {
					keydown: (view, event) => {
						const isHandled = this.keyDown(view, event);
						if (isHandled) {
							event.preventDefault();
						}
						return isHandled;
					},
					// The editor's own drop handler puts the files where this line shows
					dragover: (view, event) => {
						this.drag.followFiles(view, event);
						return false;
					},
					dragleave: (view, event) => {
						this.drag.leaveFiles(view, event);
						return false;
					},
					drop: () => {
						this.drag.endFiles();
						return false;
					},
					copy: (_view, event) => this.copySelected(event, false),
					cut: (_view, event) => this.copySelected(event, true),
					// A right-click on selected blocks opens their block menu, as Notion's, keeping them selected
					contextmenu: (view, event) => {
						const selected = this.selection.selected();
						const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
						if (selected == null || at == null || at.pos < selected.from || at.pos > selected.to) {
							return false;
						}
						event.preventDefault();
						this.openMenu(selected, this.anchorOf(selected));
						return true;
					}
				}
			}
		});
	}

	/** Whether the toggle at `pos` is open, for the editor's other parts */
	isOpenAt(pos: number): boolean {
		return this.attached.view != null && isOpen(this.attached.view.state, pos);
	}
}

/** What the chrome needs of its editor: blocks' Markdown and who last edited them */
export interface TBlockChromeEnv {
	/** The blocks' bytes in the file when none changed since the last save, else `null` */
	bytesOf: (blocks: readonly TBlock[]) => string | null;
	/** The blocks written by the Markdown engine */
	writeBlocks: (blocks: readonly TBlock[]) => Promise<string>;
	lastEdit: (blocks: readonly TBlock[]) => Promise<TBlockEdit | null>;
	/** Whether files dropped on the page are saved beside it, so a drag of files shows where they land */
	acceptsFiles: () => boolean;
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
	/** Opens on Move to's page search, as ⌘⇧P does */
	isMoving?: boolean;
}

// The selected runs of sibling blocks, top to bottom, `null` when none is
/** Where a press beside or below the text puts the caret: a line's start or end, or a line at the page's end */
type TPressPlace = 'start' | 'end' | 'below';

/**
 * An empty text line at the page's end with the caret in it, as a click below the page makes in Notion: the last
 * block when it is one already, else a new one
 */
function lineAtEnd(state: EditorState): Transaction {
	const { doc } = state;
	const last = doc.lastChild;
	const isEmptyText =
		last != null &&
		blockAttrs(last).kind === 'text' &&
		last.childCount === 1 &&
		last.firstChild?.isTextblock === true &&
		last.firstChild.content.size === 0;
	if (isEmptyText) {
		return state.tr.setSelection(TextSelection.create(doc, doc.content.size - 2));
	}
	const tr = state.tr.insert(doc.content.size, emptyBlock());
	return tr.setSelection(TextSelection.create(tr.doc, doc.content.size + 2));
}

function isAtom(block: TBlock): boolean {
	return block.node.firstChild?.type.name === 'atom';
}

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

function isMac(): boolean {
	return /Mac|iPhone|iPad/.test(navigator.platform);
}

/** The `/` menu's Page, which Turn into offers too */
const TURN_INTO_PAGE = 'page';

/**
 * Where `block` stands in `doc` now: the same node, or at its old place a block of the same content, as a save leaves
 * it with new spans; `null` once it is gone or changed
 */
function sameBlockIn(doc: Node, block: TBlock): number | null {
	let found: number | null = null;
	doc.descendants((child, pos) => {
		if (found != null || child.isInline) {
			return false;
		}
		if (child === block.node) {
			found = pos;
			return false;
		}
		return !child.isTextblock;
	});
	if (found != null) {
		return found;
	}
	const there = block.pos < doc.content.size ? doc.nodeAt(block.pos) : null;
	const isSame =
		there?.type.name === 'block' &&
		blockAttrs(there).kind === blockAttrs(block.node).kind &&
		there.textContent === block.node.textContent;
	return isSame ? block.pos : null;
}
