import { useEventCallback } from 'feature-react/state';
import React from 'react';
import { holdSelection } from '@/lib';

/**
 * Dragging a card with the pointer, as a board moves rows: the drag starts once the pointer has
 * moved a few pixels, so a click still opens the card, and the card then follows the pointer until it is let go
 * or Escape cancels. `onMove` and `onDrop` get the pointer's position in the window; the views find what is under
 * it with `dropTarget`.
 */
export function usePointerDrag<T>(options: TPointerDragOptions<T>): TPointerDrag<T> {
	const [dragging, setDragging] = React.useState<TDragging<T> | null>(null);
	// The latest callbacks, so a drag started before a render calls the current ones
	const onStart = useEventCallback((item: T) => options.onStart?.(item));
	const onMove = useEventCallback((item: T, x: number, y: number) => options.onMove?.(item, x, y));
	const onDrop = useEventCallback((item: T, x: number, y: number) => options.onDrop(item, x, y));
	const onCancel = useEventCallback(() => options.onCancel?.());
	// A click right after a drop is the drop's, not one that opens the card
	const droppedAtRef = React.useRef(-Infinity);
	const stopRef = React.useRef<(() => void) | null>(null);

	React.useEffect(() => () => stopRef.current?.(), []);

	const start = React.useCallback(
		(item: T, event: React.PointerEvent<HTMLElement>): void => {
			const control = (event.target as Element).closest('button, input, a, [role="button"]');
			if (
				event.button !== 0 ||
				(control != null &&
					!(options.isStartedOnItself === true && control === event.currentTarget))
			) {
				return;
			}
			stopRef.current?.();
			const element = event.currentTarget;
			const rect = element.getBoundingClientRect();
			const from = { x: event.clientX, y: event.clientY };
			let isActive = false;

			const move = (e: PointerEvent): void => {
				if (!isActive && Math.hypot(e.clientX - from.x, e.clientY - from.y) < DRAG_DISTANCE) {
					return;
				}
				if (!isActive) {
					selection.carry();
					onStart(item);
				}
				isActive = true;
				e.preventDefault();
				setDragging({
					item,
					x: e.clientX,
					y: e.clientY,
					grabX: from.x - rect.left,
					grabY: from.y - rect.top,
					width: rect.width,
					height: rect.height
				});
				onMove(item, e.clientX, e.clientY);
			};
			const up = (e: PointerEvent): void => {
				stop();
				if (isActive) {
					droppedAtRef.current = performance.now();
					onDrop(item, e.clientX, e.clientY);
				}
			};
			const key = (e: KeyboardEvent): void => {
				if (e.key === 'Escape' && isActive) {
					e.preventDefault();
					// The drag's alone, rather than also what Escape does where the keys are
					e.stopPropagation();
					stop();
					onCancel();
				}
			};
			const stop = (): void => {
				window.removeEventListener('pointermove', move);
				window.removeEventListener('pointerup', up);
				window.removeEventListener('pointercancel', cancel);
				window.removeEventListener('keydown', key, true);
				selection.release();
				stopRef.current = null;
				setDragging(null);
			};
			const cancel = (): void => {
				stop();
				onCancel();
			};
			window.addEventListener('pointermove', move);
			window.addEventListener('pointerup', up);
			window.addEventListener('pointercancel', cancel);
			window.addEventListener('keydown', key, true);
			// No text selection while a card is carried
			const selection = holdSelection();
			stopRef.current = stop;
		},
		[onStart, onMove, onDrop, onCancel, options.isStartedOnItself]
	);

	const wasDropped = React.useCallback(
		(): boolean => performance.now() - droppedAtRef.current < CLICK_AFTER_DROP_MS,
		[]
	);

	return { dragging, start, wasDropped };
}

export interface TPointerDragOptions<T> {
	/**
	 * Whether a press on the dragged element starts a drag when it is a button itself, as a column's header is, whose
	 * click opens its menu; a press on a control inside it never does
	 */
	isStartedOnItself?: boolean;
	/** The press became a drag */
	onStart?: (item: T) => void;
	onMove?: (item: T, x: number, y: number) => void;
	onDrop: (item: T, x: number, y: number) => void;
	onCancel?: () => void;
}

export interface TPointerDrag<T> {
	/** The card being carried and where, `null` while none is */
	dragging: TDragging<T> | null;
	/** Call from the card's `onPointerDown` */
	start: (item: T, event: React.PointerEvent<HTMLElement>) => void;
	/** Whether a drop just ended, so the click it causes doesn't open the card */
	wasDropped: () => boolean;
}

export interface TDragging<T> {
	item: T;
	x: number;
	y: number;
	/** Where the card was grabbed, from its top left corner */
	grabX: number;
	grabY: number;
	width: number;
	height: number;
}

/** The nearest element under the point that has the data attribute `attribute`, below the carried card */
export function dropTarget(x: number, y: number, attribute: string): HTMLElement | null {
	for (const element of document.elementsFromPoint(x, y)) {
		const found = element.closest<HTMLElement>(`[${attribute}]`);
		if (found != null) {
			return found;
		}
	}
	return null;
}

/** The style that keeps a carried card's copy under the pointer where it was grabbed */
export function carriedStyle(dragging: TDragging<unknown>): React.CSSProperties {
	return {
		position: 'fixed',
		left: dragging.x - dragging.grabX,
		top: dragging.y - dragging.grabY,
		width: dragging.width,
		zIndex: 'var(--z-drag)',
		pointerEvents: 'none'
	};
}

// Pixels the pointer moves before a press becomes a drag
const DRAG_DISTANCE = 4;
const CLICK_AFTER_DROP_MS = 300;
