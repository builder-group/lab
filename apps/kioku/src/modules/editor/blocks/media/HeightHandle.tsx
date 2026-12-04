import React from 'react';

/**
 * A frame's height that the bar along its bottom edge drags, as a PDF's or a map's: the height while dragged, and
 * the handle, which hands the new height to `onDone`, or `undefined` for the default. A `written` of `null` is a
 * frame whose height its width sets, as a map's until dragged, and a drag starts from its height as drawn.
 */
export function useHeightDrag(
	written: number | null,
	fallback: number,
	onDone: (height: number | undefined) => void
): {
	height: number;
	isDragging: boolean;
	start: (event: React.PointerEvent<HTMLElement>) => void;
} {
	const [dragged, setDragged] = React.useState<number | null>(null);
	const start = (event: React.PointerEvent<HTMLElement>): void => {
		if (event.button !== 0) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		const handle = event.currentTarget;
		handle.setPointerCapture(event.pointerId);
		const startY = event.clientY;
		// The handle sits in the frame it sizes
		const from = written ?? handle.parentElement?.offsetHeight ?? fallback;
		const heightAt = (y: number): number =>
			Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, from + y - startY)));
		const onMove = (move: PointerEvent): void => setDragged(heightAt(move.clientY));
		const onUp = (up: PointerEvent): void => {
			handle.removeEventListener('pointermove', onMove);
			handle.removeEventListener('pointerup', onUp);
			setDragged(null);
			const next = heightAt(up.clientY);
			onDone(next === fallback ? undefined : next);
		};
		handle.addEventListener('pointermove', onMove);
		handle.addEventListener('pointerup', onUp);
	};
	return { height: dragged ?? written ?? fallback, isDragging: dragged != null, start };
}

/** The bar along a frame's bottom edge that drags its height, shown on hover, as the side pills of an image */
export const HeightHandle: React.FC<{
	onPointerDown: React.PointerEventHandler<HTMLDivElement>;
}> = (props) => (
	<div
		role="separator"
		aria-orientation="horizontal"
		aria-label="Resize height"
		className="kioku-height-handle"
		onPointerDown={props.onPointerDown}
	/>
);

const MIN_HEIGHT = 120;
const MAX_HEIGHT = 1600;
