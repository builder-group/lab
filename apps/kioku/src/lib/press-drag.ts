import { holdSelection } from './hold-selection';

/**
 * Follows a press that becomes a drag once the pointer moves a few pixels, so a click still clicks, as a board's card,
 * a table's row or column and a sidebar row are dragged: from then on `onMove` follows the pointer until it is let go,
 * which `onDrop` gets, or Escape or the system ends it, which `onCancel` gets. No text is selected from the press on,
 * see `holdSelection`. A press that never moved far enough calls nothing. Answers how to stop following it at once,
 * such as when its element goes, which calls nothing either.
 *
 * Call from the element's `onPointerDown` after checking the press is the element's own, see `isPressOnControl`.
 */
export function pressDrag(from: TPress, handlers: TPressDragHandlers): () => void {
	let isActive = false;
	const move = (e: PointerEvent): void => {
		if (
			!isActive &&
			Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) < DRAG_DISTANCE
		) {
			return;
		}
		if (!isActive) {
			isActive = true;
			selection.carry();
			handlers.onStart?.();
		}
		e.preventDefault();
		handlers.onMove(e);
	};
	const up = (e: PointerEvent): void => {
		stop();
		if (isActive) {
			handlers.onDrop(e);
		}
	};
	const cancel = (): void => {
		stop();
		if (isActive) {
			handlers.onCancel?.();
		}
	};
	const key = (e: KeyboardEvent): void => {
		if (e.key === 'Escape' && isActive) {
			e.preventDefault();
			// The drag's alone, rather than also what Escape does where the keys are
			e.stopPropagation();
			cancel();
		}
	};
	const stop = (): void => {
		window.removeEventListener('pointermove', move);
		window.removeEventListener('pointerup', up);
		window.removeEventListener('pointercancel', cancel);
		window.removeEventListener('keydown', key, true);
		selection.release();
	};
	window.addEventListener('pointermove', move);
	window.addEventListener('pointerup', up);
	window.addEventListener('pointercancel', cancel);
	window.addEventListener('keydown', key, true);
	const selection = holdSelection();
	return stop;
}

/**
 * Whether a press on `element` is on a control inside it, such as a row's ⋯ or a card's checkbox, whose own click it
 * is rather than a drag's; `element` itself counts when `isStartedOnItself` is false, see `TPointerDragOptions`
 */
export function isPressOnControl(
	target: EventTarget | null,
	element: Element,
	isStartedOnItself = false
): boolean {
	const control = (target as Element | null)?.closest(CONTROLS) ?? null;
	return control != null && !(isStartedOnItself && control === element);
}

export interface TPressDragHandlers {
	/** The press became a drag */
	onStart?: () => void;
	/** The pointer moved while dragging */
	onMove: (event: PointerEvent) => void;
	/** The drag was let go */
	onDrop: (event: PointerEvent) => void;
	/** Escape or the system ended the drag */
	onCancel?: () => void;
}

/** Where a press went down */
interface TPress {
	clientX: number;
	clientY: number;
}

// Pixels the pointer moves before a press becomes a drag
const DRAG_DISTANCE = 4;
// What a press inside a dragged element is on when it is a control's, not the drag's
const CONTROLS = 'button, input, a, [role="button"]';
