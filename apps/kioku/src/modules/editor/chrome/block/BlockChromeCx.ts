import { createState } from 'feature-state';
import { closeHistory, undo, undoDepth } from 'prosemirror-history';
import { Fragment, type Node } from 'prosemirror-model';
import {
	NodeSelection,
	Plugin,
	PluginKey,
	Selection,
	TextSelection,
	type EditorState,
	type Transaction
} from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { toasts, toastWithUndo, tryOrTell } from '@/components';
import { errorMessage } from '@/lib';
import { blocksHtml, writeClipboard } from '../../clipboard/clipboard';
import { PLACED } from '../../model/page-source';
import { emptyBlock } from '../../model/read';
import { blockAttrs, nodeType, wikiValue } from '../../model/schema';
import {
	blockAround,
	blockRange,
	caretRange,
	containsRange,
	copyRuns,
	duplicateRange,
	flipCheck,
	groupOf,
	indent,
	lineEnd,
	lineStart,
	moveRuns,
	newBlock,
	nextKind,
	outdent,
	parentBlock,
	rangeBlocks,
	removeRange,
	selectionRange,
	shiftRange,
	turnInto,
	type TBlock,
	type TBlockRange,
	type TDropTarget
} from '../../ops/blocks';
import { canDropBeside, dropBeside, tidyColumns, type TBesideTarget } from '../../ops/columns';
import { lineAbove, lineBelow } from '../../ops/keys';
import { cellAt } from '../../ops/table';
import { isKeys, runBlockAction } from '../../spec/actions';
import type { BlockRegistry } from '../../spec/registry';
import {
	holdsBlocks,
	type TBlockAction,
	type TBlockAttrs,
	type TBlockDefinition
} from '../../spec/types';
import { $lastColor, rememberColor } from '../../state/last-color';
import { isOpen, setOpen, toggleOpen } from '../../state/view-state';
import { OPEN_MENU_EVENT, type TOpenMenu } from '../../view/block-view';
import { isLinkRow } from '../../view/decorations';
import { linkAttrs } from '../../view/inline-views';
import type { MenuCatalog, TMenuEntry } from '../catalog';
import type { TBlockChromeHost, TBlockEdit, TChangeElsewhere } from '../chrome-host';
import type { TColor, TColorAttrs } from '../colors';
import { belowHeader, contentArea, type TBox } from '../placement';
import type { SlashMenuCx } from '../SlashMenuCx';

/**
 * Notion's block chrome for one editor: the hover gutter with `+` and the handle, dragging with a drop line, the blue
 * block selection with its keys, and the block menu. `BlockGutter` and `BlockMenu` draw the gutter, drag preview and
 * menu from `$gutter`, `$drag` and `$menu` and act through this class's public members. The block menu names
 * blocks by the `/` menu's entries, matched by id. Copying selected blocks copies their Markdown as the file has
 * it, and Move to reaches the page through `host`.
 */
export class BlockChromeCx {
	readonly $gutter = createState<TGutter | null>(null);
	readonly $drag = createState<TDrag | null>(null);
	readonly $menu = createState<TBlockMenu | null>(null);
	/** The selection rectangle while it is dragged, in viewport coordinates */
	readonly $marquee = createState<TMarquee | null>(null);
	/** The drop line while files from outside, such as from Finder, are dragged over the page */
	readonly $fileDrop = createState<TLine | null>(null);
	private editor: EditorView | null = null;
	private frameEl: HTMLElement | null = null;
	private mouse: { x: number; y: number } | null = null;
	private hoverRequest = 0;
	private isTypingNow = false;
	// Each step of the editor's history, by its depth: the blocks selected before and after it, so ⌘Z and ⌘⇧Z select
	// them again as Notion does and the next key acts on all of them, and what it changed outside the page, see
	// `dispatchTied`
	private readonly steps: TStep[] = [];
	// The tied steps whose toast shows, closed once the step is no longer the editor's latest
	private readonly toasted = new Set<TTie>();
	// The ties' undos and redos, one after another, so a quick ⌘Z and ⌘⇧Z land in order
	private tieQueue: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly slashMenu: SlashMenuCx,
		readonly host: TBlockChromeHost,
		private readonly registry: BlockRegistry,
		private readonly menus: MenuCatalog,
		private readonly env: TBlockChromeEnv
	) {}

	mount(frame: HTMLElement): () => void {
		this.frameEl = frame;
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
			if (this.frameEl === frame) {
				this.frameEl = null;
			}
		};
	}

	// MARK: - Selection

	/** The last of the selected runs of blocks, which arrows and Enter go on from */
	selected(): TBlockRange | null {
		return this.selectedRuns().at(-1) ?? null;
	}

	/** Every selected run of sibling blocks, top to bottom; ⌘⇧click makes more than one */
	selectedRuns(): TBlockRange[] {
		return this.editor != null ? (SELECTED_KEY.getState(this.editor.state) ?? []) : [];
	}

	select(range: TBlockRange | null): void {
		const view = this.editor;
		if (view != null) {
			this.dispatchWith(view.state.tr, range);
		}
	}

	describe(range: TBlockRange): { block: TBlock; spec: TMenuEntry | null }[] {
		return this.blocksOf(range).map((block) => ({ block, spec: this.menuSpec(block) }));
	}

	/** The block's own rows for the block menu, such as an image's Caption, when the range is one block */
	actionsOf(range: TBlockRange): TBlockAction[] {
		const blocks = this.blocksOf(range);
		const only = blocks.length === 1 ? blocks[0] : undefined;
		return only != null ? (this.registry.get(blockAttrs(only.node).kind)?.actions ?? []) : [];
	}

	/** Has the block's parts carry out one of its actions; `false` when none did */
	runAction(range: TBlockRange, id: string): boolean {
		const dom = this.editor?.nodeDOM(range.from);
		return dom instanceof HTMLElement && runBlockAction(dom, id);
	}

	turnIntoTargets(range: TBlockRange): TMenuEntry[] {
		const blocks = this.blocksOf(range);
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
		for (const block of this.blocksOf(range)) {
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
		const view = this.editor;
		const create = this.host.createPageFrom;
		const block = this.blocksOf(range)[0];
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
			const at = this.editor === view ? sameBlockIn(view.state.doc, block) : null;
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
			this.dispatchTied(view, tr.setMeta(SELECTED_KEY, null).scrollIntoView(), {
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
		const view = this.editor;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		// Bottom up, each run's copies right after it; the copies above move the ones made below
		const made: { range: TBlockRange; steps: number }[] = [];
		for (const run of [...this.runsFor(range)].reverse()) {
			made.push({ range: duplicateRange(tr, run), steps: tr.steps.length });
		}
		this.dispatchWith(
			tr,
			made.reverse().map(({ range: copy, steps }) => mapRun(tr.mapping.slice(steps), copy))
		);
	}

	shift(range: TBlockRange, direction: -1 | 1): void {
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

	remove(range: TBlockRange): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		let at = range.from;
		for (const run of [...this.runsFor(range)].reverse()) {
			at = removeRange(tr, run);
		}
		tr.setSelection(Selection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)), -1));
		tr.setMeta(SELECTED_KEY, null);
		view.dispatch(tr.scrollIntoView());
		view.focus();
	}

	/** The selected runs when `range` is one of them, so an action on it acts on all of them; else `range` alone */
	private runsFor(range: TBlockRange): TBlockRange[] {
		const runs = this.selectedRuns();
		return runs.length > 1 && runs.some((run) => containsRange(run, range)) ? runs : [range];
	}

	private blocksOf(range: TBlockRange): TBlock[] {
		const doc = this.editor?.state.doc;
		return doc != null ? this.runsFor(range).flatMap((run) => rangeBlocks(doc, run)) : [];
	}

	// MARK: - Markdown and other pages

	/** The blocks' Markdown as the file has it, when none changed since the last save; else their text */
	source(range: TBlockRange): string {
		const blocks = this.blocksOf(range);
		return this.env.bytesOf(blocks) ?? blocks.map((b) => b.node.textContent).join('\n\n');
	}

	/** Copies the blocks as ⌘C does: their Markdown as text, and their HTML for apps that paste it formatted */
	copyAsMarkdown(range: TBlockRange): void {
		const html = blocksHtml(
			this.blocksOf(range).map((b) => b.node),
			this.registry
		);
		writeClipboard(this.markdownOf(range), html).catch((error: unknown) =>
			toasts.add({ title: "Couldn't copy", description: errorMessage(error), type: 'error' })
		);
	}

	lastEdit(range: TBlockRange): Promise<TBlockEdit | null> {
		return this.env.lastEdit(this.blocksOf(range));
	}

	count(range: TBlockRange): { words: number; characters: number } {
		const text = this.blocksOf(range).map((b) => b.node.textContent);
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
		const view = this.editor;
		if (view == null) {
			return;
		}
		const markdown = await this.markdownOf(range);
		try {
			const moved = await this.host.moveTo(path, markdown);
			if (this.editor !== view) {
				await moved.undo();
				return;
			}
			const tr = view.state.tr;
			let at = range.from;
			for (const run of [...this.runsFor(range)].reverse()) {
				at = removeRange(tr, run);
			}
			tr.setSelection(Selection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)), -1));
			this.dispatchTied(view, tr.setMeta(SELECTED_KEY, null).scrollIntoView(), {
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
		const doc = this.editor?.state.doc;
		const runs = doc != null ? this.runsFor(range).map((run) => rangeBlocks(doc, run)) : [];
		return Promise.all(
			runs.map((blocks) => {
				const bytes = this.env.bytesOf(blocks);
				return bytes != null ? Promise.resolve(bytes) : this.env.writeBlocks(blocks);
			})
		).then((parts) => parts.join('\n\n'));
	}

	// MARK: - Block menu

	openMenu(range: TBlockRange, anchor: TRect, isMoving = false): void {
		if (this.runsFor(range).length === 1) {
			this.select(range);
		}
		// The page never scrolls for the menu: it opens where there is room, and its actions scroll inside it
		this.$menu.set({
			range,
			anchor,
			blocks: this.boxAround(range) ?? anchor,
			bounds: belowHeader(this.frameEl),
			query: '',
			isMoving
		});
	}

	closeMenu(): void {
		if (this.$menu.get() != null) {
			this.$menu.set(null);
			this.editor?.focus();
		}
	}

	setMenuQuery(query: string): void {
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

	pressHandle(event: PointerEvent, handle: HTMLElement): void {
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
		// Option held at the drop duplicates the blocks there, as in Notion
		let isCopy = event.altKey;
		const onMove = (e: PointerEvent): void => {
			isCopy = e.altKey;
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
				this.dropHere(isCopy);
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

	openMenuFromHandle(handle: HTMLElement): void {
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
		this.dragStartX = start.x;
		document.body.classList.add('kioku-block-dragging');
	}

	private dropTarget: TDropTarget | TBesideTarget | null = null;
	private dragStartX = 0;

	private dragTo(x: number, y: number): void {
		const drag = this.$drag.get();
		if (drag == null) {
			return;
		}
		const drop = this.besideAtPointer(drag.range, x, y) ?? this.dropAtPointer(drag.range, x, y);
		this.dropTarget = drop?.target ?? null;
		this.$drag.set({ ...drag, x, y, target: drop != null ? 0 : null, line: drop?.line ?? null });
	}

	private dropHere(isCopy: boolean): void {
		const view = this.editor;
		const drag = this.$drag.get();
		const target = this.dropTarget;
		this.stopDrag();
		if (view == null || drag == null || target == null) {
			return;
		}
		const tr = view.state.tr;
		const runs = this.runsFor(drag.range);
		if ('beside' in target) {
			const moved = dropBeside(tr, runs, target, isCopy, this.registry);
			if (moved != null) {
				this.dispatchWith(tr, moved);
			}
			return;
		}
		const moved = isCopy ? copyRuns(tr, runs, target) : moveRuns(tr, runs, target);
		if (moved == null) {
			return;
		}
		// A column the blocks left empty goes
		const steps = tr.steps.length;
		tidyColumns(tr, this.registry);
		const map = tr.mapping.slice(steps);
		this.dispatchWith(tr, { from: map.map(moved.from, 1), to: map.map(moved.to, -1) });
	}

	private stopDrag(): void {
		this.$drag.set(null);
		this.dropTarget = null;
		document.body.classList.remove('kioku-block-dragging');
	}

	/**
	 * Where files dropped at the pointer land and the line that shows it: the same places blocks dragged by their
	 * handle land, between blocks or into one that holds blocks
	 */
	fileDropAt(x: number, y: number): { target: TDropTarget; line: TLine } | null {
		return this.dropAtPointer(NO_RANGE, x, y);
	}

	private followFileDrag(view: EditorView, event: DragEvent): void {
		const isFiles = event.dataTransfer?.types.includes('Files') === true;
		if (!isFiles || !view.editable || !this.env.acceptsFiles()) {
			return;
		}
		this.$fileDrop.set(this.fileDropAt(event.clientX, event.clientY)?.line ?? null);
	}

	/**
	 * Blocks dropped on another block's left or right edge go into a column beside it, as in Notion, which a vertical
	 * line shows: on its last 48px or a little past it, or up to 40px left of its text once the pointer has come there
	 * from elsewhere, since a drag straight down from the handle passes there. Only top-level blocks and blocks in
	 * columns take columns, as only those the file can hold beside each other.
	 */
	private besideAtPointer(
		range: TBlockRange,
		x: number,
		y: number
	): { target: TBesideTarget; line: TLine } | null {
		const view = this.editor;
		const frame = this.frameEl;
		const block = view != null ? this.blockAtPointer2(x, y) : null;
		const dom = block != null ? view?.nodeDOM(block.pos) : null;
		if (view == null || frame == null || block == null || !(dom instanceof HTMLElement)) {
			return null;
		}
		const isInside = block.pos >= range.from && block.pos < range.to;
		if (isInside || !canDropBeside(view.state.doc, block.pos, this.registry)) {
			return null;
		}
		const rect = dom.getBoundingClientRect();
		const isFromAside = Math.abs(x - this.dragStartX) > 40;
		const side =
			isFromAside && x >= rect.left - 40 && x < rect.left + 4
				? 'left'
				: x > rect.right - 48 && x < rect.right + 24
					? 'right'
					: null;
		if (side == null || y < rect.top || y > rect.bottom) {
			return null;
		}
		const frameRect = frame.getBoundingClientRect();
		const edge = side === 'left' ? rect.left - 6 : rect.right + 4;
		return {
			target: { beside: block.pos, side },
			line: {
				top: rect.top - frameRect.top,
				left: edge - frameRect.left,
				width: 3,
				height: rect.height
			}
		};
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
		// A drop inside a column draws its line across that column only, not the whole row of columns
		const lineAt = (top: number, left: number, pos: number) => ({
			top: top - frameRect.top - 2,
			left: left - frameRect.left,
			width: Math.max(24, (this.columnRight(pos) ?? content.right) - left)
		});
		const hint = document.elementFromPoint(x, y)?.closest('.kk-empty-hint');
		if (hint instanceof HTMLElement && view.dom.contains(hint)) {
			const holder = blockAround(view.state.doc, view.posAtDOM(hint, 0));
			if (holder != null && !(holder.pos >= range.from && holder.pos < range.to)) {
				const box = hint.getBoundingClientRect();
				return {
					target: { into: holder.pos, isFirst: true },
					line: lineAt(box.top, box.left, holder.pos)
				};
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
			return { target: { before: block.pos }, line: lineAt(rect.top, rect.left, block.pos) };
		}
		if (isNestedShown && group != null) {
			const firstDom = view.nodeDOM(group.pos + 1);
			const firstRect = firstDom instanceof HTMLElement ? firstDom.getBoundingClientRect() : rect;
			return {
				target: { before: group.pos + 1 },
				line: lineAt(firstRect.top, firstRect.left, block.pos)
			};
		}
		const textLeft = this.textLeftOf(block, rect);
		if (holdsBlocks(this.registry.get(blockAttrs(block.node).kind)) && x > textLeft + 40) {
			return {
				target: { into: block.pos, isFirst: false },
				line: lineAt(rect.bottom, textLeft + 24, block.pos)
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
		return { target: { after: end }, line: lineAt(rect.bottom, afterRect.left, after.pos) };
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
				if (dom instanceof HTMLElement) {
					const rect = dom.getBoundingClientRect();
					// Columns stand side by side: the last one whose gutter or text the pointer is right of wins
					const isUnder = y >= rect.top && y < rect.bottom;
					const isRightOf = x >= rect.left - GUTTER_WIDTH;
					if ((inner == null && isUnder) || (isUnder && isRightOf)) {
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

	/**
	 * The box the gutter centers on and the drop line measures against: a block's first line, or for a block drawn as
	 * a box, the handle's height at the box's top or the element it centers on, see `TBlockView.handle`
	 */
	private firstLineBox(block: TBlock, rect: DOMRect): { top: number; height: number } {
		const view = this.editor;
		const handle = this.registry.get(blockAttrs(block.node).kind)?.view?.handle;
		const dom = view?.nodeDOM(block.pos);
		if (handle != null && dom instanceof HTMLElement) {
			const selector = 'top' in handle ? handle.top : handle.center;
			const box = (
				selector === ':scope' ? dom : dom.querySelector(selector)
			)?.getBoundingClientRect();
			if (box != null && box.height > 0) {
				return 'top' in handle
					? { top: box.top, height: GUTTER_HEIGHT }
					: { top: box.top, height: box.height };
			}
		}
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

	/** The right edge of the column holding the block at `pos`, `null` for a block outside columns */
	private columnRight(pos: number): number | null {
		const view = this.editor;
		if (view == null) {
			return null;
		}
		for (let at = this.blockAtPos(pos); at != null; at = parentBlock(view.state.doc, at.pos)) {
			const dom = view.nodeDOM(at.pos);
			const isColumn = this.registry.get(blockAttrs(at.node).kind)?.traits?.layout === 'column';
			if (isColumn && dom instanceof HTMLElement) {
				return dom.getBoundingClientRect().right;
			}
		}
		return null;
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

	/**
	 * A press that selects blocks, as in Notion: Shift+click on a block extends the block selection to it, and a drag
	 * from the page's margin draws a rectangle that selects the blocks it touches. `false` for any other press.
	 */
	private pressToSelect(event: PointerEvent): boolean {
		const view = this.editor;
		const frame = this.frameEl;
		const target = event.target as Element | null;
		if (view == null || frame == null || target == null || event.button !== 0 || !view.editable) {
			return false;
		}
		const selected = this.selected();
		const mod = isMac() ? event.metaKey : event.ctrlKey;
		if (mod && event.shiftKey && view.dom.contains(target)) {
			const block = this.blockAtPointer2(event.clientX, event.clientY);
			if (block == null) {
				return false;
			}
			event.preventDefault();
			this.toggleBlock(block);
			return true;
		}
		if (event.shiftKey && selected != null && view.dom.contains(target)) {
			const block = this.blockAtPointer2(event.clientX, event.clientY);
			if (block == null) {
				return false;
			}
			event.preventDefault();
			const from = Math.min(selected.from, block.pos) + 1;
			const to = Math.max(selected.to - 1, block.pos + 1);
			this.select(selectionRange(view.state.doc, from, to) ?? selected);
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
		const view = this.editor;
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
		const view = this.editor;
		if (view == null || !view.editable) {
			return;
		}
		if (place === 'below') {
			view.dispatch(lineAtEnd(view.state).setMeta(SELECTED_KEY, null).scrollIntoView());
			view.focus();
			return;
		}
		const block = this.blockAtPointer2(x, y);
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
		view.dispatch(
			view.state.tr
				.setSelection(TextSelection.create(view.state.doc, pos))
				.setMeta(SELECTED_KEY, null)
		);
		view.focus();
	}

	/**
	 * ⌘⇧click: adds the block to the selection as a run of its own, or takes it out of the run holding it, splitting
	 * that run. A block nested in a selected one stays selected with it.
	 */
	private toggleBlock(block: TBlock): void {
		const runs = this.selectedRuns();
		const own = blockRange(block);
		const holder = runs.find((run) => containsRange(run, own));
		if (holder == null) {
			// A block holding selected ones takes their place
			this.dispatchWithRuns([...runs.filter((run) => !containsRange(own, run)), own]);
			return;
		}
		const view = this.editor;
		const isMember =
			view != null && rangeBlocks(view.state.doc, holder).some((b) => b.pos === block.pos);
		if (!isMember) {
			return;
		}
		const parts = [
			{ from: holder.from, to: own.from },
			{ from: own.to, to: holder.to }
		].filter((part) => part.to > part.from);
		this.dispatchWithRuns([...runs.filter((run) => run !== holder), ...parts]);
	}

	private dispatchWithRuns(runs: TBlockRange[]): void {
		const view = this.editor;
		if (view != null) {
			this.dispatchWith(view.state.tr, runs.length > 0 ? runs : null);
		}
	}

	/** Selects the blocks a selection rectangle touches, at the level where they are siblings */
	private selectInBox(box: TMarquee): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const content = view.dom.getBoundingClientRect();
		const left = Math.min(box.x0, box.x1);
		const right = Math.max(box.x0, box.x1);
		const top = Math.max(Math.min(box.y0, box.y1), content.top + 1);
		const bottom = Math.min(Math.max(box.y0, box.y1), content.bottom - 1);
		const isTouching = right >= content.left && left <= content.right && bottom >= top;
		const first = isTouching ? this.blockAtPointer2(content.left + 2, top) : null;
		const last = isTouching ? this.blockAtPointer2(content.left + 2, bottom) : null;
		const range =
			first != null && last != null
				? selectionRange(
						view.state.doc,
						Math.min(first.pos, last.pos) + 1,
						Math.max(first.pos, last.pos) + 1
					)
				: null;
		const current = this.selected();
		if (range?.from !== current?.from || range?.to !== current?.to) {
			this.select(range);
		}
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

	private menuSpec(block: TBlock): TMenuEntry | null {
		const attrs = blockAttrs(block.node);
		const spec = this.registry.get(attrs.kind);
		return spec != null ? this.menus.entryOf(attrs.kind, attrs.data) : null;
	}

	/** Edits each block of the selection's runs in place, keeping their positions */
	private change(range: TBlockRange, edit: (tr: Transaction, block: TBlock) => void): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		for (const block of this.blocksOf(range)) {
			edit(tr, block);
		}
		this.dispatchWith(tr, this.runsFor(range));
	}

	private turnBlocks(range: TBlockRange, spec: TBlockDefinition, attrs: TBlockAttrs): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		const turned = this.runsFor(range).map((run) => {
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
		this.dispatchWith(tr, turned);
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

	private dispatchWith(tr: Transaction, selection: TBlockRange | TBlockRange[] | null): void {
		const view = this.editor;
		if (view == null) {
			return;
		}
		const runs = selection == null ? [] : Array.isArray(selection) ? selection : [selection];
		tr.setMeta(SELECTED_KEY, runs.length > 0 ? sortRuns(runs) : null);
		const range = runs.at(-1);
		if (range != null) {
			tr.setSelection(
				Selection.near(tr.doc.resolve(Math.min(range.from + 2, tr.doc.content.size)))
			);
		}
		// Focus first: focusing reads the page's selection back, which would clear a block selection made before it
		if (!view.hasFocus()) {
			view.focus();
		}
		view.dispatch(tr.scrollIntoView());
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
			for (const run of this.selectedRuns()) {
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
					const tr = view.state.tr.setMeta(SELECTED_KEY, null);
					view.dispatch(tr.setSelection(TextSelection.create(tr.doc, block.pos + 2, end)));
					return true;
				}
				const tr = view.state.tr.setMeta(SELECTED_KEY, null);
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
			case 'Tab': {
				// Nests the blocks in the block above, or lifts them, with their nested blocks
				const tr = view.state.tr;
				const moved = this.runsFor(selected).flatMap((run) => {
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
					this.dispatchWith(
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
		const blocks = this.blocksOf(selected);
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
		this.dispatchWith(tr, this.runsFor(selected));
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
			if (parent == null) {
				return null;
			}
			if (!isExtending) {
				// Out of a nested group: its parent above, or the block after it below
				const outside = direction < 0 ? parent : blockAfter(doc, parent);
				return outside != null ? blockRange(outside) : null;
			}
			return this.stepSelection(state, blockRange(parent), direction, true) ?? blockRange(parent);
		}
		const neighbor =
			direction < 0
				? { from: selected.from - next.nodeSize, to: selected.from }
				: { from: selected.to, to: selected.to + next.nodeSize };
		return isExtending
			? { from: Math.min(selected.from, neighbor.from), to: Math.max(selected.to, neighbor.to) }
			: neighbor;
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
	 * ⌘C and ⌘X, and Copy and Cut from the app menu, on selected blocks: their Markdown as the file has it, and their
	 * HTML for other apps; blocks changed since the last save are written by the engine first
	 */
	private copySelected(event: ClipboardEvent | null, isCut: boolean): boolean {
		const range = this.selected();
		const doc = this.editor?.state.doc;
		if (range == null || doc == null) {
			return false;
		}
		event?.preventDefault();
		const runs = this.runsFor(range).map((run) => rangeBlocks(doc, run));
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

	plugin(): Plugin {
		return new Plugin<TBlockRange[] | null>({
			key: SELECTED_KEY,
			appendTransaction: (trs, previous, next) => this.followHistory(trs, previous, next),
			state: {
				init: () => null,
				apply: (tr, range) => {
					const meta = tr.getMeta(SELECTED_KEY) as TBlockRange[] | null | undefined;
					if (meta !== undefined) {
						return meta;
					}
					// A block selected by the keys, such as a divider an arrow or Backspace reached, shows in blue too
					const { selection } = tr;
					if (
						tr.selectionSet &&
						selection instanceof NodeSelection &&
						selection.node.type.name === 'block'
					) {
						return [{ from: selection.from, to: selection.to }];
					}
					if (range != null && tr.getMeta(PLACED) != null) {
						return range.map((run) => mapRun(tr.mapping, run));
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
							this.$fileDrop.set(null);
							this.stopDrag();
							// Their steps go with the editor's history
							this.closeToasts(0);
						}
					}
				};
			},
			props: {
				decorations: (state) => {
					const runs = SELECTED_KEY.getState(state);
					if (runs == null) {
						return null;
					}
					return DecorationSet.create(
						state.doc,
						runs.flatMap((run) =>
							rangeBlocks(state.doc, run).map(({ pos, node }) =>
								Decoration.node(
									pos,
									pos + node.nodeSize,
									{ class: 'kioku-block-selected' },
									{ selected: true }
								)
							)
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
					// The editor's own drop handler puts the files where this line shows
					dragover: (view, event) => {
						this.followFileDrag(view, event);
						return false;
					},
					dragleave: (view, event) => {
						const to = event.relatedTarget;
						if (!(to instanceof globalThis.Node) || !view.dom.contains(to)) {
							this.$fileDrop.set(null);
						}
						return false;
					},
					drop: () => {
						this.$fileDrop.set(null);
						return false;
					},
					copy: (_view, event) => this.copySelected(event, false),
					cut: (_view, event) => this.copySelected(event, true),
					// A right-click on selected blocks opens their block menu, as Notion's, keeping them selected
					contextmenu: (view, event) => {
						const selected = this.selected();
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

	/**
	 * Dispatches `tr` as a step of the editor's history of its own, tied to `tie.change`, what the action changed
	 * outside the page, so the step's undo, by ⌘Z or the toast, takes both back, and its redo does both again, as one
	 * step, as Notion's Move to and Turn into Page are. The toast's Undo is that step's ⌘Z, so it shows only while the
	 * step is the editor's latest. The caret stays in the editor, so ⌘Z reaches it.
	 */
	private dispatchTied(view: EditorView, tr: Transaction, tie: TTie): void {
		closeHistory(tr);
		view.dispatch(tr.setMeta(TIED, tie));
		view.focus();
		tie.toast = toastWithUndo({
			title: tie.title,
			type: 'success',
			undo: () => Promise.resolve(this.undoTied(tie)),
			failure: `Couldn't undo ${tie.what}`
		});
		this.toasted.add(tie);
	}

	// A tied step's toast's Undo: the editor's undo, while the step is its latest
	private undoTied(tie: TTie): void {
		const view = this.editor;
		if (view != null && this.steps[undoDepth(view.state) - 1]?.tie === tie) {
			undo(view.state, view.dispatch);
			view.focus();
		}
	}

	/**
	 * Follows each step of the editor's history: a new step remembers what was selected before and after it, and its
	 * undo or redo selects that again, and takes back or does again what the step changed outside the page
	 */
	private followHistory(
		trs: readonly Transaction[],
		previous: EditorState,
		next: EditorState
	): Transaction | null {
		const depth = undoDepth(next);
		const before = undoDepth(previous);
		const isHistory = trs.some((tr) => tr.getMeta('history$') != null);
		if (isHistory) {
			// An undo takes the step at the new depth back; a redo does the one below it again
			const isUndo = depth < before;
			const step = this.steps[isUndo ? depth : depth - 1];
			if (step?.tie != null) {
				this.runTie(step.tie, isUndo ? 'undo' : 'redo');
			}
			this.closeToasts(depth);
			const runs = isUndo ? step?.before : step?.after;
			return runs != null ? next.tr.setMeta(SELECTED_KEY, runs) : null;
		}
		if (!trs.some((tr) => tr.docChanged)) {
			return null;
		}
		const after = SELECTED_KEY.getState(next) ?? null;
		if (depth !== before) {
			// A new step. Past its depth the history drops its oldest steps, so the depth falls; they go here too.
			if (depth < before) {
				this.steps.splice(0, before + 1 - depth);
			}
			this.steps.length = depth - 1;
			const tie = trs.map((tr) => tr.getMeta(TIED) as TTie | undefined).find((t) => t != null);
			this.steps.push({ before: SELECTED_KEY.getState(previous) ?? null, after, tie: tie ?? null });
		} else if (depth > 0 && this.steps[depth - 1] != null) {
			// Joined to the last step, such as typing that goes on
			this.steps.length = depth;
			(this.steps[depth - 1] as TStep).after = after;
		}
		this.closeToasts(depth);
		return null;
	}

	// Takes back or does again what a tied step changed outside the page, once the step is applied
	private runTie(tie: TTie, run: 'undo' | 'redo'): void {
		this.tieQueue = this.tieQueue.then(() =>
			tryOrTell(`Couldn't ${run} ${tie.what}`, tie.change[run])
		);
	}

	// Closes the toasts of tied steps no longer the editor's latest at `depth`, whose Undo would take back another
	private closeToasts(depth: number): void {
		const latest = this.steps[depth - 1]?.tie;
		for (const tie of this.toasted) {
			if (tie !== latest) {
				this.toasted.delete(tie);
				if (tie.toast != null) {
					toasts.close(tie.toast);
				}
			}
		}
	}

	/** Whether the toggle at `pos` is open, for the editor's other parts */
	isOpenAt(pos: number): boolean {
		return this.editor != null && isOpen(this.editor.state, pos);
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

interface TLine {
	top: number;
	left: number;
	width: number;
	/** A vertical line's height, for a drop beside a block */
	height?: number;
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

export type TRect = Pick<
	DOMRect,
	'left' | 'top' | 'width' | 'height' | 'right' | 'bottom' | 'x' | 'y'
>;

/** A selection rectangle from where the drag started to the pointer, in viewport coordinates */
export interface TMarquee {
	x0: number;
	y0: number;
	x1: number;
	y1: number;
}

export const GUTTER_WIDTH = 44;
export const GUTTER_HEIGHT = 24;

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

/** No blocks, as files from outside are, so every place in the page takes a drop */
const NO_RANGE: TBlockRange = { from: -1, to: -1 };

const SELECTED_KEY = new PluginKey<TBlockRange[] | null>('kioku-block-selection');

/** The block after a block, or after the nearest block holding it that has one */
function blockAfter(doc: Node, block: TBlock): TBlock | null {
	for (let at: TBlock | null = block; at != null; at = parentBlock(doc, at.pos)) {
		const end = at.pos + at.node.nodeSize;
		const after = doc.resolve(end).nodeAfter;
		if (after?.type.name === 'block') {
			return { pos: end, node: after };
		}
	}
	return null;
}

function isAtom(block: TBlock): boolean {
	return block.node.firstChild?.type.name === 'atom';
}

/** A run of blocks after a change, its start and end mapped inward */
function mapRun(
	mapping: { map: (pos: number, assoc?: number) => number },
	run: TBlockRange
): TBlockRange {
	return { from: mapping.map(run.from, 1), to: mapping.map(run.to, -1) };
}

function sortRuns(runs: TBlockRange[]): TBlockRange[] {
	return [...runs].sort((a, b) => a.from - b.from);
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

/** The meta of a transaction whose step of the history is tied to a change outside the page, see `dispatchTied` */
const TIED = new PluginKey('tied');

/** A step of the editor's history, see `BlockChromeCx.steps` */
interface TStep {
	before: TBlockRange[] | null;
	after: TBlockRange[] | null;
	tie: TTie | null;
}

/** What an action of the editor changed outside its page, which its step takes back and does again */
interface TTie {
	change: TChangeElsewhere;
	/** The toast's title, such as "Moved to Garden plan" */
	title: string;
	/** The action, as "Couldn't undo …" names it */
	what: string;
	/** The toast's id, while it shows */
	toast?: string;
}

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
