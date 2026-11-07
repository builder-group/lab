/** A note's text is 12 pixels at true size, and at most this much smaller further out: the smallest text anywhere is 10 */
const NOTE_LEAST_SCALE = 0.84;
/** Further out than this a note is no longer in words, as so many would bury the project */
export const NOTE_WORDS_ZOOM = 0.2;
/** A note this short is a word or two beside something, and goes with its words. Anything longer leaves a mark. */
export const NOTE_SHORT_LENGTH = 48;
/** Words a note says of itself when it has no room for all of them */
const EXCERPT_LENGTH = 34;

/**
 * How a note shows at a zoom. `full` is all its words. `excerpt` is its first words with a small mark, where the rest would
 * cover parts. `mark` is the small mark alone. `none` is a short note, far out. A press on a mark or an excerpt opens the note.
 */
export type TNoteForm = 'full' | 'excerpt' | 'mark' | 'none';

/**
 * How large a note is drawn: its own size at true size and beyond, shrinking with the canvas until it would get too small to
 * read, and then one size on screen.
 */
export function noteScale(zoom: number): number {
	return zoom >= 1 ? 1 : Math.max(zoom, NOTE_LEAST_SCALE);
}

/** The first line of a note, as far as an excerpt goes */
export function noteExcerpt(text: string, room = EXCERPT_LENGTH): string {
	const [line = ''] = text.split('\n');
	const most = Math.min(room, EXCERPT_LENGTH);
	return line.length > most ? `${line.slice(0, most - 1).trimEnd()}…` : line;
}

/** A note's size on screen in pixels when shown as this form, leaving aside `full`, which is measured from its lines */
export const NOTE_MARK_PIXELS = 16;
export const NOTE_EXCERPT_HEIGHT = 20;
export const NOTE_EXCERPT_CHARACTER = 6;
export const NOTE_EXCERPT_LEAD = 24;
/** With room for fewer letters than this, an excerpt says nothing and it's only the mark */
export const NOTE_LEAST_EXCERPT = 10;
