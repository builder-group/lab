import { Err, Ok, type TResult } from 'tuple-result';
import { formatTime } from '@/modules/project';

/** A stretch of the film in seconds of its timeline, 0 being its first frame */
export interface TFilmRange {
	from: number;
	to: number;
}

/** The shortest stretch an export or a clip takes: three frames at 30 fps */
export const MIN_FILM_RANGE = 0.1;
/** A `to` this close past the end is the end: an agent rounding the length up still means the whole stretch */
const END_SLACK = 0.05;

/**
 * A stretch of the film checked against where it ends: `from` defaults to 0 and `to` to the end. A stretch covering the
 * whole film is the whole film, null; one outside it, backward or too short says why in words
 */
export function checkFilmRange(asked: { from?: number | undefined; to?: number | undefined }, end: number): TResult<TFilmRange | null, Error> {
	if (asked.from == null && asked.to == null) return Ok(null);
	const from = asked.from ?? 0;
	const to = asked.to ?? end;
	if (from < 0) return Err(new Error(`from is ${formatTime(from)}, before the film starts at 0:00.00.`));
	if (from >= end) return Err(new Error(`from is ${formatTime(from)}, at or past the film's end at ${formatTime(end)}.`));
	if (to > end + END_SLACK) return Err(new Error(`to is ${formatTime(to)}, past the film's end at ${formatTime(end)}. Use to: ${roundTime(end)} or less.`));
	if (to <= from) return Err(new Error(`to (${formatTime(to)}) must come after from (${formatTime(from)}).`));
	const range = { from, to: Math.min(to, end) };
	if (range.to - range.from < MIN_FILM_RANGE) return Err(new Error(`${formatTime(range.from)} to ${formatTime(range.to)} is shorter than ${MIN_FILM_RANGE} s. Widen it.`));
	return Ok(range.from <= 0 && range.to >= end ? null : range);
}

/** A stretch on whole frames at `fps`, as the render takes it; null stays the whole film */
export function snapFilmRange(range: TFilmRange | null, fps: number): TFilmRange | null {
	if (range == null) return null;
	return { from: Math.round(range.from * fps) / fps, to: Math.round(range.to * fps) / fps };
}

/** Frames of a stretch at `fps`, as the render counts them: from the frame showing `from` up to the one showing `to` */
export function rangeFrameCount(range: TFilmRange, fps: number): number {
	return Math.max(1, Math.round(range.to * fps) - Math.round(range.from * fps));
}

/** A stretch in words, as a chip or a reply reads it: `0:12.00–0:16.00` */
export function formatFilmRange(range: TFilmRange): string {
	return `${formatTime(range.from)}–${formatTime(range.to)}`;
}

/**
 * The film's file name for a stretch of it, so it never replaces the whole film's, `Song 12-16.5s.mp4`, or for the
 * whole film without a stretch's ending
 */
export function rangeFileName(fileName: string, range: TFilmRange | null): string {
	const base = fileName.replace(/\.mp4$/i, '').replace(/ \d+(\.\d)?-\d+(\.\d)?s$/, '');
	return range == null ? `${base}.mp4` : `${base} ${roundTime(range.from)}-${roundTime(range.to)}s.mp4`;
}

/** Seconds with a tenth at most and no trailing zero: 12, 12.5 */
function roundTime(seconds: number): string {
	return String(Math.round(seconds * 10) / 10);
}
