import type { WheelDevice } from './viewSettings';

const WHEEL_GAP_MS = 100;
const WHEEL_TICK = 120;
const WHEEL_NOTCH_DELTA = 100;
const ZOOM_LIMIT = 1.25;
const MOUSE_ZOOM_RATE = 0.002;
const TRACKPAD_ZOOM_RATE = 0.01;

type WheelSample = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey'> & { wheelDeltaY?: number };

function looksLikeNotch(event: WheelSample): boolean {
	return Math.abs(event.deltaY) >= WHEEL_NOTCH_DELTA && event.deltaX === 0 && Math.abs(event.deltaY) % 20 === 0;
}

function hasWheelTicks(event: WheelSample): boolean {
	const { wheelDeltaY: tick } = event;
	return !(
		typeof tick !== 'number' ||
		!Number.isFinite(tick) ||
		tick === 0 ||
		Math.abs(tick) % WHEEL_TICK !== 0 ||
		event.deltaX !== 0 ||
		event.deltaY === 0 ||
		Math.abs(Math.abs(tick) - 3 * Math.abs(event.deltaY)) < 0.5 ||
		4 * Math.abs(event.deltaY) < Math.abs(tick)
	);
}

/** Guesses from a stream of wheel events whether they come from a mouse wheel. */
export function createWheelClassifier(): (event: WheelSample, now?: number) => boolean {
	let lastTime = Number.NEGATIVE_INFINITY;
	let lastWasMouse = false;
	return (event, now = performance.now()) => {
		const inBurst = now - lastTime < WHEEL_GAP_MS;
		const isMouse =
			event.deltaMode === 1 || looksLikeNotch(event) ? true : hasWheelTicks(event) && !(inBurst && !lastWasMouse);
		lastTime = now;
		lastWasMouse = isMouse;
		return isMouse;
	};
}

function deltaInPixels(delta: number, mode: number): number {
	if (mode === 1) return delta * (WHEEL_NOTCH_DELTA / 3);
	return mode === 2 ? delta * 800 : delta;
}

export type WheelAction = { kind: 'pan'; dx: number; dy: number } | { kind: 'zoom'; factor: number };

/** A mouse wheel zooms. Two fingers on a trackpad pan, and pinching (which reports ctrl) zooms. */
export function wheelAction(event: WheelSample, isMouse: boolean, override: WheelDevice | null): WheelAction {
	const device = override ?? (isMouse ? 'mouse' : 'trackpad');
	const dx = deltaInPixels(event.deltaX, event.deltaMode);
	const dy = deltaInPixels(event.deltaY, event.deltaMode);
	if (device === 'trackpad' && !(event.ctrlKey || event.metaKey)) return { kind: 'pan', dx, dy };
	const amount =
		isMouse && event.deltaMode === 0 && hasWheelTicks(event)
			? (((event.wheelDeltaY as number) / WHEEL_TICK) * WHEEL_NOTCH_DELTA) * MOUSE_ZOOM_RATE
			: -dy * (isMouse ? MOUSE_ZOOM_RATE : TRACKPAD_ZOOM_RATE);
	const limit = Math.log(ZOOM_LIMIT);
	return { kind: 'zoom', factor: Math.exp(Math.max(-limit, Math.min(limit, amount))) };
}
