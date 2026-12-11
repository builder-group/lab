/**
 * Follows a press on `event.currentTarget`, such as a handle that resizes, until it is let go or the system takes the
 * pointer away, also outside the element and the window. `onEnd` gets where the pointer was last.
 */
export function followPointer(
	event: TPointerPress,
	onMove: (at: TPointerPlace) => void,
	onEnd: (at: TPointerPlace) => void
): void {
	const target = event.currentTarget as HTMLElement;
	target.setPointerCapture(event.pointerId);
	let last: TPointerPlace = { clientX: event.clientX, clientY: event.clientY };
	const move = (e: PointerEvent): void => {
		last = e;
		onMove(e);
	};
	const end = (e: PointerEvent): void => {
		target.removeEventListener('pointermove', move);
		target.removeEventListener('pointerup', end);
		target.removeEventListener('pointercancel', end);
		// Taken away, the event holds no place
		onEnd(e.type === 'pointerup' ? e : last);
	};
	target.addEventListener('pointermove', move);
	target.addEventListener('pointerup', end);
	target.addEventListener('pointercancel', end);
}

/** A place in the window */
interface TPointerPlace {
	clientX: number;
	clientY: number;
}

/** A pointerdown event, React's or the window's own */
interface TPointerPress extends TPointerPlace {
	currentTarget: EventTarget | null;
	pointerId: number;
}
