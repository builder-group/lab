import React from 'react';
import { useCanvasCx } from './CanvasProvider';

/** How close the pointer comes before words over the work step aside, in pixels */
const CLEAR_PIXELS = 64;

/**
 * For words that float over the work, such as a hint. As the pointer comes near they fade out of its way, as whatever is under
 * them is what it's about to touch, and they come back when it leaves. It sets the style itself, so it never renders React.
 */
export function useClearOfPointer(): (element: HTMLElement | null) => void {
	const cx = useCanvasCx();
	const stopRef = React.useRef<(() => void) | null>(null);

	return React.useCallback(
		(element: HTMLElement | null) => {
			stopRef.current?.();
			stopRef.current = null;
			const stage = cx.dom.stage;
			if (element == null || stage == null) {
				return;
			}
			const onMove = (event: PointerEvent): void => {
				const box = element.getBoundingClientRect();
				const dx = Math.max(box.left - event.clientX, 0, event.clientX - box.right);
				const dy = Math.max(box.top - event.clientY, 0, event.clientY - box.bottom);
				element.style.opacity = Math.hypot(dx, dy) < CLEAR_PIXELS ? '0' : '';
			};
			stage.addEventListener('pointermove', onMove, { passive: true });
			stopRef.current = () => {
				stage.removeEventListener('pointermove', onMove);
			};
		},
		[cx]
	);
}
