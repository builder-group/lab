/** A note's text is 13 pixels at true size, and at most this much smaller further out, so it stays readable */
const NOTE_LEAST_SCALE = 0.6;
/** Below this zoom a note hides, as so many would bury the project */
export const NOTE_MIN_ZOOM = 0.28;

/**
 * How large a note is drawn: its own 13 px at true size and beyond, shrinking with the canvas until it would get too small to
 * read, and then one size on screen until it hides.
 */
export function noteScale(zoom: number): number {
	return zoom >= 1 ? 1 : Math.max(zoom, NOTE_LEAST_SCALE);
}
