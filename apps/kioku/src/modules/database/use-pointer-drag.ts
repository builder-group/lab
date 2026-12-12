import { useEventCallback } from 'feature-react/state';
import React from 'react';
import { isPressOnControl, pressDrag } from '@/lib';

/**
 * Dragging a card with the pointer, as a board moves rows, through `pressDrag`: the drag starts once the pointer has
 * moved a few pixels, so a click still opens the card, and the card then follows the pointer until it is let go
 * or Escape cancels, after which the release's click opens nothing either. `onMove` and `onDrop` get the pointer's position in the window; the views find what is under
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
			const element = event.currentTarget;
			if (
				event.button !== 0 ||
				isPressOnControl(event.target, element, options.isStartedOnItself)
			) {
				return;
			}
			stopRef.current?.();
			const rect = element.getBoundingClientRect();
			const grabX = event.clientX - rect.left;
			const grabY = event.clientY - rect.top;
			const end = (): void => {
				stopRef.current = null;
				setDragging(null);
			};
			const stopPress = pressDrag(event, {
				onStart: () => onStart(item),
				onMove: (e) => {
					setDragging({
						item,
						x: e.clientX,
						y: e.clientY,
						grabX,
						grabY,
						width: rect.width,
						height: rect.height
					});
					onMove(item, e.clientX, e.clientY);
				},
				onDrop: (e) => {
					end();
					droppedAtRef.current = performance.now();
					onDrop(item, e.clientX, e.clientY);
				},
				onCancel: () => {
					end();
					// The click the release causes is the drag's too
					droppedAtRef.current = performance.now();
					onCancel();
				}
			});
			stopRef.current = (): void => {
				stopPress();
				end();
			};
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
	/** Whether a drag just ended, dropped or cancelled, so the click it causes doesn't open the card */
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

const CLICK_AFTER_DROP_MS = 300;
