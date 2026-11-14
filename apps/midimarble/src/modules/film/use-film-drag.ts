import React from 'react';
import type { FilmDragCx, TFilmDropTarget } from './FilmDragCx';
import { isPastDragThreshold, type TFilmDrag } from './film-drag';

/**
 * Press on a tile of Film's Insert or a skin picker: a release in place is the tile's click, a drag past a few pixels
 * takes the item out of its popover and drops it where the pointer is released over the preview. Escape cancels. The
 * popover hides while `isDragging`, and `onEnd` runs after the drop or the cancel.
 */
export function useFilmTileDrag(dragCx: FilmDragCx | undefined, onEnd: () => void): { isDragging: boolean; start: (drag: TFilmDrag, event: React.PointerEvent) => void } {
	const [isDragging, setIsDragging] = React.useState(false);
	const cleanupRef = React.useRef<(() => void) | null>(null);
	const onEndRef = React.useRef(onEnd);
	React.useEffect(() => {
		onEndRef.current = onEnd;
	});

	// A popover that closes mid-drag, such as on Escape, takes its drag with it
	React.useEffect(() => () => cleanupRef.current?.(), []);

	const start = React.useCallback(
		(drag: TFilmDrag, event: React.PointerEvent) => {
			if (dragCx == null || event.button !== 0) return;
			const cx: FilmDragCx = dragCx;
			const origin = { x: event.clientX, y: event.clientY };
			let hasMoved = false;

			function onMove(move: PointerEvent): void {
				const point = { x: move.clientX, y: move.clientY };
				if (!hasMoved) {
					if (!isPastDragThreshold(origin, point)) return;
					hasMoved = true;
					cx.begin(drag);
					setIsDragging(true);
				}
				cx.move(point);
			}
			function onUp(up: PointerEvent): void {
				remove();
				if (!hasMoved) return;
				cx.end({ x: up.clientX, y: up.clientY });
				swallowNextClick();
				finish();
			}
			function onKeyDown(key: KeyboardEvent): void {
				if (key.key !== 'Escape' || !hasMoved) return;
				key.preventDefault();
				cancel();
			}
			function cancel(): void {
				remove();
				if (!hasMoved) return;
				cx.end(null);
				finish();
			}
			function finish(): void {
				setIsDragging(false);
				onEndRef.current();
			}
			function remove(): void {
				window.removeEventListener('pointermove', onMove);
				window.removeEventListener('pointerup', onUp);
				window.removeEventListener('pointercancel', cancel);
				window.removeEventListener('keydown', onKeyDown, true);
				cleanupRef.current = null;
			}

			cleanupRef.current?.();
			window.addEventListener('pointermove', onMove);
			window.addEventListener('pointerup', onUp);
			window.addEventListener('pointercancel', cancel);
			window.addEventListener('keydown', onKeyDown, true);
			cleanupRef.current = () => {
				remove();
				if (hasMoved) cx.end(null);
			};
		},
		[dragCx]
	);

	return { isDragging, start };
}

/** Makes the element a place Film's tile drags drop on while it is mounted */
export function useFilmDropTarget(dragCx: FilmDragCx, target: TFilmDropTarget): void {
	const targetRef = React.useRef(target);
	React.useEffect(() => {
		targetRef.current = target;
	});
	React.useEffect(() => dragCx.addTarget({ element: () => targetRef.current.element(), pieceAt: (at) => targetRef.current.pieceAt(at) }), [dragCx]);
}

/**
 * The browser clicks the nearest element under both the press and the release, which a drop from a popover onto the
 * preview must not reach as a click on the Film view
 */
function swallowNextClick(): void {
	function swallow(event: MouseEvent): void {
		event.stopPropagation();
		event.preventDefault();
	}
	window.addEventListener('click', swallow, { capture: true, once: true });
	setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
}
