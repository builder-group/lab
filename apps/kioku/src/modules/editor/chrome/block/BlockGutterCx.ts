import { createState } from 'feature-state';
import { blockAt, type TBlock, type TBlockRange } from '../../ops/blocks';
import type { BlockRegistry } from '../../spec/registry';
import type { TAttached } from './attached';
import { gutterAt, ViewLayout, type TGutter, type TRect } from './block-layout';
import type { TBlockContext } from './context';

/**
 * The hover gutter, Notion's `+` and drag handle beside the block under the mouse, which `BlockGutter` draws from
 * `$gutter`. It follows the mouse once a frame, stays put while `isPaused`, such as during a drag or with the block
 * menu open, and hides while the person types until the mouse moves again.
 */
export class BlockGutterCx {
	readonly $gutter = createState<TGutter | null>(null);
	private mouse: { x: number; y: number } | null = null;
	private hoverRequest = 0;
	private isTypingNow = false;

	private readonly attached: TAttached;
	private readonly registry: BlockRegistry;

	constructor(
		context: TBlockContext,
		private readonly isPaused: () => boolean
	) {
		({ attached: this.attached, registry: this.registry } = context);
	}

	mount(): () => void {
		const onMove = (event: MouseEvent): void => this.followMouse(event);
		document.addEventListener('mousemove', onMove, { passive: true });
		return () => {
			document.removeEventListener('mousemove', onMove);
			cancelAnimationFrame(this.hoverRequest);
			// Or a page hidden with a frame on its way would wait for it when it shows again
			this.hoverRequest = 0;
		};
	}

	/** The block the gutter shows beside */
	block(): TBlock | null {
		const gutter = this.$gutter.get();
		const doc = this.attached.view?.state.doc;
		return gutter != null && doc != null ? blockAt(doc, gutter.pos) : null;
	}

	/** A key other than a modifier hides the gutter until the mouse moves again */
	noteKey(event: KeyboardEvent): void {
		if (!['Shift', 'Meta', 'Control', 'Alt'].includes(event.key)) {
			this.isTypingNow = true;
			this.hide();
		}
	}

	hide(): void {
		if (this.$gutter.get() != null) {
			this.$gutter.set(null);
		}
	}

	/** Places a showing gutter again, as when the page changed under it */
	follow(): void {
		if (this.$gutter.get() != null) {
			this.place();
		}
	}

	/**
	 * Where the block menu of `range` opens from: the handle while the gutter shows beside its first block, else where
	 * the handle would be
	 */
	anchorOf(range: TBlockRange): Element | TRect {
		const gutter = this.$gutter.get();
		const handle = this.attached.frame?.querySelector('[data-block-handle]');
		if (gutter != null && gutter.pos === range.from && handle != null) {
			return handle;
		}
		const view = this.attached.view;
		const dom = view?.nodeDOM(range.from);
		const rect = dom instanceof HTMLElement ? dom.getBoundingClientRect() : new DOMRect();
		const height = view != null ? new ViewLayout(view, this.registry).handleHeight() : 0;
		return new DOMRect(rect.left - 22, rect.top, 18, height);
	}

	private followMouse(event: MouseEvent): void {
		const isSame = this.mouse?.x === event.clientX && this.mouse.y === event.clientY;
		if (isSame && this.isTypingNow) {
			return;
		}
		this.isTypingNow = false;
		this.mouse = { x: event.clientX, y: event.clientY };
		if (this.isPaused() || this.hoverRequest !== 0) {
			return;
		}
		this.hoverRequest = requestAnimationFrame(() => {
			this.hoverRequest = 0;
			this.place();
		});
	}

	private place(): void {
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
}
