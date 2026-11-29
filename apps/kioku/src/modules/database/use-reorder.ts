import React from 'react';

/**
 * Dragging rows of a short list by their handle to reorder them, such as sorts or options: rows are `rowHeight`
 * apart, the dragged one moves with the pointer, and letting go calls `onReorder` when it moved
 */
export function useReorder(
	count: number,
	rowHeight: number,
	onReorder: (from: number, to: number) => void
): TReorder {
	const [drag, setDrag] = React.useState<{ from: number; to: number; startY: number } | null>(null);
	const order = Array.from({ length: count }, (_value, i) => i);
	if (drag != null) {
		const [moved] = order.splice(drag.from, 1);
		if (moved != null) {
			order.splice(drag.to, 0, moved);
		}
	}
	return {
		order,
		target: drag?.to ?? null,
		handle: (index) => ({
			onPointerDown: (e) => {
				e.currentTarget.setPointerCapture(e.pointerId);
				setDrag({ from: index, to: index, startY: e.clientY });
			},
			onPointerMove: (e) => {
				if (drag == null) {
					return;
				}
				const offset = Math.round((e.clientY - drag.startY) / rowHeight);
				const to = Math.max(0, Math.min(count - 1, drag.from + offset));
				if (to !== drag.to) {
					setDrag({ ...drag, to });
				}
			},
			onPointerUp: () => {
				if (drag != null && drag.to !== drag.from) {
					onReorder(drag.from, drag.to);
				}
				setDrag(null);
			},
			onPointerCancel: () => setDrag(null)
		})
	};
}

export interface TReorder {
	/** Indexes in their shown order while a row is dragged */
	order: number[];
	/** Where the dragged row would land */
	target: number | null;
	/** Props for the drag handle of the row at `index` in the list as it is */
	handle: (
		index: number
	) => Pick<
		React.HTMLAttributes<HTMLElement>,
		'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel'
	>;
}

/** `list` with the item at `from` moved to `to` */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
	const next = [...list];
	const [item] = next.splice(from, 1);
	if (item !== undefined) {
		next.splice(to, 0, item);
	}
	return next;
}
