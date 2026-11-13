// Changing inspector section with the scroll wheel:
// a horizontal swipe or shift-scroll moves a section on, and so do a few mouse-wheel notches past
// the end of the panel. A trackpad's inertia must not carry on into the next section.

const AXIS_THRESHOLD = 10;
const STEP_DISTANCE = 40;
const COOLDOWN_MS = 200;
const RESUME_STRENGTH = 5;
const RISE_MARGIN = 2;
const RISES_TO_RESUME = 2;
const RESUME_FLOOR = 2;
const NEW_GESTURE_MS = 200;
const FRESH_SWIPE_MS = 40;
const EDGE_SETTLE_MS = 300;
const EDGE_NOTCHES = 2;
const EDGE_PUSH_THROUGH_NOTCHES = 6;

/** A mouse wheel moves in fixed notches, which is how it's told from a trackpad's vertical scroll. */
export function isWheelNotch(event: Pick<WheelEvent, 'deltaMode'> & { wheelDeltaY?: number }): boolean {
	if (event.deltaMode === 1 || event.deltaMode === 2) return true;
	const delta = event.wheelDeltaY;
	return typeof delta === 'number' && delta !== 0 && Math.abs(delta) % 120 === 0;
}

/** Counts notches at the panel's end. Scrolling up to the end takes more of a push than starting there. */
export function edgeScroll(): (input: { dy: number; atEnd: boolean; gapMs: number }) => number {
	let startedAtEnd = false;
	let hasFired = false;
	let notches = 0;
	let lastDirection = 1;
	return ({ dy, atEnd, gapMs }) => {
		if (dy === 0) return 0;
		if (gapMs >= EDGE_SETTLE_MS) {
			startedAtEnd = atEnd;
			hasFired = false;
			notches = 0;
		}
		if (!atEnd) {
			startedAtEnd = false;
			notches = 0;
			return 0;
		}
		if (hasFired) return 0;
		const direction = dy > 0 ? 1 : -1;
		if (notches !== 0 && direction !== lastDirection) notches = 0;
		lastDirection = direction;
		notches += 1;
		const needed = startedAtEnd ? EDGE_NOTCHES : EDGE_PUSH_THROUGH_NOTCHES;
		if (needed <= 0 || notches < needed) return 0;
		hasFired = true;
		notches = 0;
		return direction;
	};
}

export interface PanelWheelEvent {
	deltaX: number;
	deltaY: number;
	deltaMode: number;
	shiftKey: boolean;
	timeStamp: number;
	wheelDeltaY?: number;
}

/**
 * Follows wheel events and says when to move a section. `move` returns whether it moved;
 * `shouldPreventDefault` in the result means the wheel was used for this, not for scrolling.
 */
export function panelWheelGesture(panel: { height: () => number; isAtEnd: (direction: number) => boolean }, move: (direction: number) => boolean): (event: PanelWheelEvent) => boolean {
	let axis: 'x' | 'y' | null = null;
	let totalX = 0;
	let totalY = 0;
	let carried = 0;
	let isArmed = true;
	let lastStrength = 0;
	let rises = 0;
	let lastMoveAt = -Infinity;
	let lastEventAt = 0;
	const edge = edgeScroll();
	return (event) => {
		const isShiftScroll = event.shiftKey && event.deltaX === 0;
		const scale = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? panel.height() : 1;
		const dx = (isShiftScroll ? event.deltaY : event.deltaX) * scale;
		const dy = (isShiftScroll ? 0 : event.deltaY) * scale;
		const now = event.timeStamp;
		const gap = now - lastEventAt;
		const isFresh = gap > FRESH_SWIPE_MS;
		if (now - lastEventAt > NEW_GESTURE_MS) {
			axis = null;
			totalX = 0;
			totalY = 0;
			carried = 0;
			isArmed = true;
			lastStrength = 0;
			rises = 0;
		}
		lastEventAt = now;
		if (!isShiftScroll && dx === 0 && dy !== 0) {
			if (!isWheelNotch(event)) return false;
			const direction = edge({ dy, atEnd: panel.isAtEnd(dy), gapMs: gap });
			if (direction !== 0 && move(direction)) {
				lastMoveAt = now;
				carried = 0;
				isArmed = false;
				return true;
			}
			return false;
		}
		totalX += dx;
		totalY += dy;
		if (axis === null) {
			if (isShiftScroll) axis = 'x';
			else if (Math.max(Math.abs(totalX), Math.abs(totalY)) >= AXIS_THRESHOLD) axis = Math.abs(totalX) > Math.abs(totalY) ? 'x' : 'y';
			else return false;
		}
		if (axis !== 'x') return false;
		const strength = Math.abs(dx);
		if (isFresh) {
			isArmed = true;
			rises = 0;
		}
		if (!isFresh && now - lastMoveAt < COOLDOWN_MS) {
			lastStrength = strength;
			carried = 0;
			rises = 0;
			return true;
		}
		rises = strength > lastStrength + RISE_MARGIN ? rises + 1 : 0;
		lastStrength = strength;
		if (!isArmed && (strength <= RESUME_FLOOR || (rises >= RISES_TO_RESUME && strength >= RESUME_STRENGTH))) {
			isArmed = true;
			carried = 0;
		}
		if (carried !== 0 && Math.sign(dx) !== Math.sign(carried)) carried = 0;
		carried += dx;
		if (!isArmed || Math.abs(carried) < STEP_DISTANCE) return true;
		const direction = carried > 0 ? 1 : -1;
		carried = 0;
		rises = 0;
		if (move(direction)) {
			isArmed = false;
			lastMoveAt = now;
		}
		return true;
	};
}

/** Moves the panel to the next or previous section, opening it if it's collapsed. False at either end. */
export function moveInspectorSection(panel: HTMLElement, direction: number): boolean {
	const sections = [...panel.querySelectorAll<HTMLElement>('[data-inspector-section]')];
	if (sections.length < 2) return false;
	const top = panel.getBoundingClientRect().top;
	const current = sections.findIndex((section) => section.getBoundingClientRect().bottom > top + 8);
	const next = sections[Math.max(0, current) + direction];
	if (!next) return false;
	const details = next.querySelector('details');
	if (details && !details.open) details.open = true;
	next.scrollIntoView({ block: 'start' });
	return true;
}
