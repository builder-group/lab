import { createState } from 'feature-state';
import type { TCore } from '@/environment/core';

/**
 * What a panel hands over when a part is dragged out of it. `list-part` is already on the parts list, `catalog-part`
 * joins it on drop.
 */
export type TPartDragPayload = { type: 'list-part'; partId: string } | { type: 'catalog-part'; pack: TCore.Pack; definition: TCore.PartDefinition };

export interface TPartDrag {
	payload: TPartDragPayload;
	/** The part's definition, so a target can show a true-size ghost */
	definition: TCore.PartDefinition;
	x: number;
	y: number;
}

/** A place a part can land. The canvas is one: it shows its own ghost at true size while the part is over it. */
export interface TPartDropTarget {
	contains: (x: number, y: number) => boolean;
	over: (drag: TPartDrag) => void;
	leave: () => void;
	drop: (drag: TPartDrag) => void;
}

const DRAG_THRESHOLD = 4;

/**
 * The drag of a part from any panel to any target, with pointer events so it behaves the same in the desktop app and a
 * browser. A panel calls `begin` from `onPointerDown`, and that's all. A press that doesn't travel stays a click.
 */
export class PartDragCx {
	readonly $drag = createState<TPartDrag | null>(null);
	/** True while the pointer is over a target, which then draws the part itself */
	readonly $isOverTarget = createState(false);

	private target: TPartDropTarget | null = null;
	private isTargetHovered = false;

	/** The canvas registers itself while it is showing. Returns how to unregister. */
	setTarget(target: TPartDropTarget): () => void {
		this.target = target;
		return () => {
			if (this.target === target) {
				this.target = null;
				this.isTargetHovered = false;
			}
		};
	}

	begin(event: { clientX: number; clientY: number; button: number; pointerId: number }, payload: TPartDragPayload, definition: TCore.PartDefinition): void {
		if (event.button !== 0) {
			return;
		}
		const startX = event.clientX;
		const startY = event.clientY;
		const pointerId = event.pointerId;

		const onMove = (moved: PointerEvent): void => {
			if (moved.pointerId !== pointerId) {
				return;
			}
			const isDragging = this.$drag.value != null;
			if (!isDragging && Math.hypot(moved.clientX - startX, moved.clientY - startY) < DRAG_THRESHOLD) {
				return;
			}
			const drag: TPartDrag = { payload, definition, x: moved.clientX, y: moved.clientY };
			this.$drag.set(drag);
			this.updateTarget(drag);
		};
		const stop = (): void => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('pointercancel', onCancel);
			window.removeEventListener('keydown', onKey, true);
		};
		const onUp = (released: PointerEvent): void => {
			if (released.pointerId !== pointerId) {
				return;
			}
			stop();
			const drag = this.$drag.value;
			if (drag != null && this.target != null && this.isTargetHovered) {
				this.target.drop({ ...drag, x: released.clientX, y: released.clientY });
			}
			this.finish();
		};
		const onCancel = (): void => {
			stop();
			this.cancel();
		};
		const onKey = (key: KeyboardEvent): void => {
			if (key.key === 'Escape' && this.$drag.value != null) {
				key.stopPropagation();
				onCancel();
			}
		};
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onCancel);
		window.addEventListener('keydown', onKey, true);
	}

	private updateTarget(drag: TPartDrag): void {
		const isInside = this.target?.contains(drag.x, drag.y) ?? false;
		if (isInside) {
			this.isTargetHovered = true;
			this.target?.over(drag);
		} else if (this.isTargetHovered) {
			this.isTargetHovered = false;
			this.target?.leave();
		}
		this.$isOverTarget.set(isInside);
	}

	private cancel(): void {
		if (this.isTargetHovered) {
			this.target?.leave();
		}
		this.finish();
	}

	private finish(): void {
		this.isTargetHovered = false;
		this.$isOverTarget.set(false);
		this.$drag.set(null);
	}
}
