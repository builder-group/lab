import { createState } from 'feature-state';
import type { EditorView } from 'prosemirror-view';
import {
	copyRuns,
	moveRuns,
	rangeBlocks,
	type TBlockRange,
	type TDropTarget
} from '../../ops/blocks';
import { dropBeside, tidyColumns, type TBesideTarget } from '../../ops/columns';
import type { BlockRegistry } from '../../spec/registry';
import type { TAttached } from './attached';
import { besideAt, dropAt, NO_RANGE, type TDrop, type TLine } from './block-drop';
import { ViewLayout } from './block-layout';
import type { BlockSelection } from './BlockSelection';
import type { TBlockContext } from './context';

/**
 * Dragging blocks by their handle, and files from outside, such as from Finder, over the page: the one owner of where
 * a drop lands and the line that shows it, by the rules of `block-drop.ts`. Blocks drop here, moved or, with Option
 * held, copied; files drop through the editor's own handler, which asks `fileDropAt` where they go. `BlockGutter`
 * draws `$drag` and `$fileDrop`.
 */
export class BlockDragCx {
	readonly $drag = createState<TDrag | null>(null);
	/** The drop line while files from outside, such as from Finder, are dragged over the page */
	readonly $fileDrop = createState<TLine | null>(null);
	// Where the dragged blocks land, which `$drag` shows only as its line
	private target: TDropTarget | TBesideTarget | null = null;
	// The pointer's x where the drag started, so a column left of a block takes a pointer that came from aside
	private startX = 0;

	private readonly attached: TAttached;
	private readonly registry: BlockRegistry;
	private readonly selection: BlockSelection;

	constructor(
		context: TBlockContext,
		/** Whether files dropped on the page are saved beside it, so a drag of files shows where they land */
		private readonly acceptsFiles: () => boolean
	) {
		({ attached: this.attached, registry: this.registry, selection: this.selection } = context);
	}

	/**
	 * Follows a press on the handle of `range`'s first block: once the pointer moves a few pixels it drags the blocks
	 * until a drop, Escape or a cancel, calling `on.start` as it starts; a release before that is a click, `on.click`
	 */
	press(
		event: PointerEvent,
		range: TBlockRange,
		on: { start: () => void; click: () => void }
	): void {
		if (this.attached.view == null || event.button !== 0) {
			return;
		}
		event.preventDefault();
		const start = { x: event.clientX, y: event.clientY };
		let isDragging = false;
		// Option held at the drop duplicates the blocks there, as in Notion
		let isCopy = event.altKey;
		const onMove = (e: PointerEvent): void => {
			isCopy = e.altKey;
			if (!isDragging && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) {
				isDragging = true;
				on.start();
				this.start(range, start);
			}
			if (isDragging) {
				this.moveTo(e.clientX, e.clientY);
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
				this.drop(isCopy);
			} else {
				on.click();
			}
		};
		const onCancel = (): void => {
			stop();
			this.stop();
		};
		const onKey = (e: KeyboardEvent): void => {
			if (e.key === 'Escape' && isDragging) {
				e.preventDefault();
				e.stopPropagation();
				stop();
				this.stop();
			}
		};
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onCancel);
		window.addEventListener('keydown', onKey, true);
	}

	/**
	 * Where files dropped at the pointer land and the line that shows it: the same places blocks dragged by their
	 * handle land, between blocks or into one that holds blocks
	 */
	fileDropAt(x: number, y: number): TDrop<TDropTarget> | null {
		const view = this.attached.view;
		const frame = this.attached.frame;
		if (view == null || frame == null) {
			return null;
		}
		const layout = new ViewLayout(view, this.registry);
		return dropAt(layout, this.registry, NO_RANGE, x, y, frame.getBoundingClientRect());
	}

	/** Files dragged over the page show where they land, while files can be saved there */
	followFiles(view: EditorView, event: DragEvent): void {
		const isFiles = event.dataTransfer?.types.includes('Files') === true;
		if (!isFiles || !view.editable || !this.acceptsFiles()) {
			return;
		}
		this.$fileDrop.set(this.fileDropAt(event.clientX, event.clientY)?.line ?? null);
	}

	/** Files dragged off the page show no line */
	leaveFiles(view: EditorView, event: DragEvent): void {
		const to = event.relatedTarget;
		if (!(to instanceof globalThis.Node) || !view.dom.contains(to)) {
			this.$fileDrop.set(null);
		}
	}

	/** Files dropped, by the editor's own handler, show no line */
	endFiles(): void {
		this.$fileDrop.set(null);
	}

	/** Ends a drag without a drop, as when the editor goes */
	stop(): void {
		this.$drag.set(null);
		this.target = null;
		document.body.classList.remove('kioku-block-dragging');
	}

	private start(range: TBlockRange, start: { x: number; y: number }): void {
		const view = this.attached.view;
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
		this.target = null;
		this.startX = start.x;
		document.body.classList.add('kioku-block-dragging');
	}

	private moveTo(x: number, y: number): void {
		const drag = this.$drag.get();
		if (drag == null) {
			return;
		}
		const drop = this.dropAtPointer(drag.range, x, y);
		this.target = drop?.target ?? null;
		this.$drag.set({ ...drag, x, y, target: drop != null ? 0 : null, line: drop?.line ?? null });
	}

	private dropAtPointer(
		range: TBlockRange,
		x: number,
		y: number
	): TDrop<TDropTarget | TBesideTarget> | null {
		const view = this.attached.view;
		const frame = this.attached.frame;
		if (view == null || frame == null) {
			return null;
		}
		const layout = new ViewLayout(view, this.registry);
		const box = frame.getBoundingClientRect();
		const isFromAside = Math.abs(x - this.startX) > 40;
		return (
			besideAt(layout, this.registry, range, x, y, box, isFromAside) ??
			dropAt(layout, this.registry, range, x, y, box)
		);
	}

	private drop(isCopy: boolean): void {
		const view = this.attached.view;
		const drag = this.$drag.get();
		const target = this.target;
		this.stop();
		if (view == null || drag == null || target == null) {
			return;
		}
		const tr = view.state.tr;
		const runs = this.selection.runsFor(drag.range);
		if ('beside' in target) {
			const moved = dropBeside(tr, runs, target, isCopy, this.registry);
			if (moved != null) {
				this.selection.dispatch(tr, moved);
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
		this.selection.dispatch(tr, { from: map.map(moved.from, 1), to: map.map(moved.to, -1) });
	}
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
