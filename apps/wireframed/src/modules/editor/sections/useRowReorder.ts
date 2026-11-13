import React from 'react';

export interface RowDrag {
	from: number;
	/** The gap the row would land in: 0 is above the first row, and the row count below the last. */
	to: number;
}

/** Where a row ends up after being dropped in a gap, as the rows close up behind it. */
export const landingIndex = (drag: RowDrag): number => (drag.to > drag.from ? drag.to - 1 : drag.to);

/** The gaps either side of a row don't move it, so they show no marker. */
export const showsGap = (drag: RowDrag | null, gap: number): boolean => !!drag && drag.to === gap && gap !== drag.from && gap !== drag.from + 1;

/** Dragging rows by a grip, or moving them with the arrow keys on it. Rows carry `data-reorder-row`. */
export function useRowReorder(count: number, onMove: (from: number, to: number) => void) {
	const listRef = React.useRef<HTMLDivElement>(null);
	const [drag, setDrag] = React.useState<RowDrag | null>(null);
	const gapAtY = (clientY: number): number => {
		const rows = [...(listRef.current?.querySelectorAll('[data-reorder-row]') ?? [])];
		const index = rows.findIndex((row) => {
			const box = row.getBoundingClientRect();
			return clientY < box.top + box.height / 2;
		});
		return index < 0 ? rows.length : index;
	};
	const handleProps = (index: number) => ({
		onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
			if (event.button !== 0) return;
			event.preventDefault();
			event.currentTarget.setPointerCapture(event.pointerId);
			setDrag({ from: index, to: index });
		},
		onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
			if (drag) setDrag({ ...drag, to: gapAtY(event.clientY) });
		},
		onPointerUp: () => {
			if (!drag) return;
			setDrag(null);
			const landing = landingIndex(drag);
			if (landing !== drag.from) onMove(drag.from, landing);
		},
		onPointerCancel: () => setDrag(null),
		onKeyDown: (event: React.KeyboardEvent) => {
			const target = event.key === 'ArrowUp' ? index - 1 : event.key === 'ArrowDown' ? index + 1 : -1;
			if (target < 0 || target >= count) return;
			event.preventDefault();
			onMove(index, target);
		}
	});
	return { listRef, dragging: drag?.from ?? null, handleProps, gapAt: (gap: number) => showsGap(drag, gap) };
}
