import React from 'react';

/**
 * A box's width that the pills on its side edges drag, as an image's or an embed's: the width while dragged, and the
 * start of a drag, which hands the new width to `onDone`, or `undefined` once it is as wide as the page. A centered box
 * grows on both sides, so it stays centered; an aligned one from its free edge.
 */
export function useWidthDrag(
	boxRef: React.RefObject<HTMLElement | null>,
	isCentered: boolean,
	minWidth: number,
	onDone: (width: number | undefined) => void
): {
	/** The width while a pill is dragged, `null` otherwise */
	width: number | null;
	start: (event: React.PointerEvent<HTMLElement>, side: -1 | 1) => void;
} {
	const [dragged, setDragged] = React.useState<number | null>(null);
	const start = (event: React.PointerEvent<HTMLElement>, side: -1 | 1): void => {
		const box = boxRef.current;
		const room = box?.parentElement?.getBoundingClientRect().width ?? 0;
		if (box == null || event.button !== 0) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		const handle = event.currentTarget;
		handle.setPointerCapture(event.pointerId);
		const startX = event.clientX;
		const startWidth = box.getBoundingClientRect().width;
		const factor = isCentered ? 2 : 1;
		const widthAt = (x: number): number =>
			Math.round(Math.min(room, Math.max(minWidth, startWidth + side * factor * (x - startX))));
		const onMove = (move: PointerEvent): void => setDragged(widthAt(move.clientX));
		const onUp = (up: PointerEvent): void => {
			handle.removeEventListener('pointermove', onMove);
			handle.removeEventListener('pointerup', onUp);
			setDragged(null);
			const next = widthAt(up.clientX);
			// As wide as the page is no width of its own
			onDone(next >= room ? undefined : next);
		};
		handle.addEventListener('pointermove', onMove);
		handle.addEventListener('pointerup', onUp);
	};
	return { width: dragged, start };
}

/** The dark pills on a box's side edges that drag its width, shown on hover, see `image.css` */
export const WidthHandles: React.FC<{
	onPointerDown: (event: React.PointerEvent<HTMLDivElement>, side: -1 | 1) => void;
}> = (props) => {
	const { onPointerDown } = props;
	return (
		<>
			<div
				role="separator"
				aria-orientation="vertical"
				aria-label="Resize from the left"
				className="kioku-media-resize"
				data-side="left"
				onPointerDown={(event) => onPointerDown(event, -1)}
			/>
			<div
				role="separator"
				aria-orientation="vertical"
				aria-label="Resize from the right"
				className="kioku-media-resize"
				data-side="right"
				onPointerDown={(event) => onPointerDown(event, 1)}
			/>
		</>
	);
};
