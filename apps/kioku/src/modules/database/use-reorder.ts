import React from 'react';
import { useHeld } from './use-held';

/**
 * Dragging rows of a short list by their handle to reorder them, such as sorts or options, the list's rows named by
 * `names`: each row, marked `data-reorder-row` or a list's option, is as tall as the one dragged, which moves with the pointer, and letting
 * go calls `onReorder` when it moved. The rows' pitch is read from the dragged row, so a list sized by its place needs
 * no number of its own, and a row lands only where `canLand` says it can. The rows stay in the order they were let go in until `names` shows it, see `useHeld`.
 */
export function useReorder(
	names: readonly string[],
	onReorder: (from: number, to: number) => void,
	canLand: (from: number, to: number) => boolean = () => true
): TReorder {
	const count = names.length;
	const listed = names.join(SEPARATOR);
	const [shown, hold] = useHeld(listed);
	const isHeld = shown !== listed;
	const [drag, setDrag] = React.useState<{
		from: number;
		to: number;
		startY: number;
		pitch: number;
	} | null>(null);
	const order = isHeld
		? shown.split(SEPARATOR).map((name) => names.indexOf(name))
		: Array.from({ length: count }, (_value, i) => i);
	if (drag != null) {
		const [dragged] = order.splice(drag.from, 1);
		if (dragged != null) {
			order.splice(drag.to, 0, dragged);
		}
	}
	return {
		order,
		target: drag?.to ?? null,
		handle: (index) => ({
			onPointerDown: (e) => {
				// The list catches up with the last drop first
				if (isHeld) {
					return;
				}
				e.currentTarget.setPointerCapture(e.pointerId);
				const row = e.currentTarget.closest<HTMLElement>('[data-reorder-row], [role="option"]');
				setDrag({ from: index, to: index, startY: e.clientY, pitch: row?.offsetHeight || 1 });
			},
			onPointerMove: (e) => {
				if (drag == null) {
					return;
				}
				const offset = Math.round((e.clientY - drag.startY) / drag.pitch);
				const to = Math.max(0, Math.min(count - 1, drag.from + offset));
				if (to !== drag.to && canLand(drag.from, to)) {
					setDrag({ ...drag, to });
				}
			},
			onPointerUp: () => {
				if (drag != null && drag.to !== drag.from) {
					hold(moved(names, drag.from, drag.to).join(SEPARATOR));
					onReorder(drag.from, drag.to);
				}
				setDrag(null);
			},
			onPointerCancel: () => setDrag(null)
		})
	};
}

// Between names in the key of a list, a character no name holds
const SEPARATOR = '\u0000';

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
