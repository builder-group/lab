import type { TProject } from '@/modules/project';
import { parseTime } from '@/modules/project';
import { filmSize, type TRenderPreset } from './export-estimate';

/** Anything shown over a stretch of the film: a title, a decoration */
type TTimed = object & { in?: number; out?: number };

/** When a title shows: its In and Out times with the defaults filled in, the start and the end of the film */
export function titleSpan(text: TTimed, end: number): { start: number; end: number } {
	return { start: Math.max(0, text.in ?? 0), end: Math.min(end, text.out ?? end) };
}

/**
 * The title with a typed In or Out time (`m:ss.cc`, `m:ss` or seconds), or null when the text is not a time or would
 * end the title before it starts. A time at the start or the end of the film removes the field, so the title keeps
 * following the film's length.
 */
export function withTitleTime<GTimed extends TTimed>(text: GTimed, field: 'in' | 'out', typed: string, filmEnd: number): GTimed | null {
	const parsed = parseTime(typed);
	if (parsed == null) return null;
	const time = Math.round(Math.min(Math.max(parsed, 0), filmEnd) * 100) / 100;
	const span = titleSpan(text, filmEnd);
	if (field === 'in' ? time >= span.end : time <= span.start) return null;
	const { in: start, out, ...rest } = text;
	const next = { ...rest } as GTimed;
	const nextIn = field === 'in' ? time : start;
	const nextOut = field === 'out' ? time : out;
	if (nextIn != null && nextIn > 0) next.in = nextIn;
	if (nextOut != null && nextOut < filmEnd) next.out = nextOut;
	return next;
}

/** Titles as clips for the Titles track: their piece, text and span, by start time */
export function titleClips(project: TProject): { titleId: string; text: string; start: number; end: number }[] {
	return project.film.titles.map((title) => ({ titleId: title.id, text: title.text, ...titleSpan(title, project.length) })).sort((a, b) => a.start - b.start);
}

/**
 * The song's name as a Song Name title reads it: the song file's name as words in Title Case ("jingle-bells.mid"
 * reads "Jingle Bells"), else the project's title unless it is still "Untitled", else null
 */
export function songDisplayName(project: {
	title: string;
	songs: readonly { name: string; path?: string | undefined }[];
}): string | null {
	const file = project.songs.find((song) => song.path != null)?.name;
	const fromFile = file != null ? prettifyName(file.replace(/\.[^./]+$/, '')) : '';
	if (fromFile !== '') return fromFile;
	const title = project.title.trim();
	return title !== '' && !/^untitled(\s+\d+)?$/i.test(title) ? title : null;
}

/** File name words in Title Case: dashes and underscores become spaces, lower-case words get a capital, "ABBA" stays */
function prettifyName(name: string): string {
	return name
		.replace(/[-_]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.split(' ')
		.map((word) =>
			word === word.toLowerCase() ? word.charAt(0).toUpperCase() + word.slice(1) : word
		)
		.join(' ');
}

/** Seconds a timed title takes to fade, the same as `FADE` in walltext.py */
export const TITLE_FADE = 0.25;

/**
 * Height of a screen title's center above the frame center, as a fraction of the half frame height: the same as
 * `SCREEN_HEIGHTS` in walltext.py and `SCREEN_TITLE_HEIGHTS` in render.py
 */
export const SCREEN_TITLE_HEIGHT: Record<'caption' | 'songName' | 'endCard', number> = { caption: 0.8, songName: 0.3, endCard: 0 };
/** Outline width and shadow offset over the font size of a screen title without a plate, `SCREEN_TITLE_OUTLINE` and `SCREEN_TITLE_DROP` in render.py */
const SCREEN_TITLE_OUTLINE = 1 / 18;
const SCREEN_TITLE_DROP = 1 / 14;
/** Font size over letter height of a screen title, `SCREEN_TITLE_FONT_SCALE` in render.py */
const SCREEN_TITLE_FONT_SCALE = 1.4;
/** The encoder's font for screen titles, `SCREEN_TITLE_FONTS` in render.py */
export const SCREEN_TITLE_FONT = '"Arial Rounded MT Bold", "Arial", sans-serif';

/** A screen title as the encoder draws it, in pixels of a frame of `height`: font size, backing padding and shadow */
export interface TScreenTitleLayout {
	center: { x: number; y: number };
	fontSize: number;
	/** The backing box extends this far around the text */
	padding: number;
	/** Downward offset of the text's shadow */
	shadow: number;
	/** Width of the dark outline and offset of the soft shadow of a title without a plate */
	outline: number;
	drop: number;
}

/**
 * Where and how big a Caption, Song Name or End Card sits in a frame of `width` by `height` CSS pixels, scaled from
 * `screen_title_filters` in render.py at the film's `filmHeight`; a title with a plate gets a soft dark box `padding`
 * around the text and a shadow `shadow` below it, one without a thin dark `outline` and a soft shadow `drop` below
 */
export function screenTitleLayout(style: keyof typeof SCREEN_TITLE_HEIGHT, size: number, frame: { width: number; height: number }, filmHeight: number): TScreenTitleLayout {
	const scale = frame.height / Math.max(1, filmHeight);
	// The encoder rounds to whole film pixels; the preview keeps the fractions
	const filmFont = Math.max(8, size * filmHeight * SCREEN_TITLE_FONT_SCALE);
	return {
		center: { x: frame.width / 2, y: (frame.height / 2) * (1 - SCREEN_TITLE_HEIGHT[style]) },
		fontSize: filmFont * scale,
		padding: Math.max(4, filmFont / 3) * scale,
		shadow: Math.max(1, filmFont / 24) * scale,
		outline: Math.max(1, filmFont * SCREEN_TITLE_OUTLINE) * scale,
		drop: Math.max(1, filmFont * SCREEN_TITLE_DROP) * scale
	};
}

/**
 * A screen title in the Draft Preview frame of `frame` CSS pixels. The project frame is only an aspect (9 by 16), so
 * the encoder's whole-pixel rounding and minimum sizes use the pixel height of the film the preset exports
 */
export function previewScreenTitleLayout(
	style: keyof typeof SCREEN_TITLE_HEIGHT,
	size: number,
	frame: { width: number; height: number },
	projectFrame: { width: number; height: number },
	preset: TRenderPreset
): TScreenTitleLayout {
	return screenTitleLayout(style, size, frame, filmSize(projectFrame, preset).height);
}

/** A title's plate in the encoder: black at 28 %, shadow black at 35 %; without a plate, its outline black at 55 % */
export const SCREEN_TITLE_BACKING = 'rgb(0 0 0 / 0.28)';
export const SCREEN_TITLE_SHADOW = 'rgb(0 0 0 / 0.35)';
export const SCREEN_TITLE_OUTLINE_COLOR = 'rgb(0 0 0 / 0.55)';

/**
 * Opacity of a title at `time` for its optional In and Out times, fading like the Blender worker: up over
 * `TITLE_FADE` after In, down over the `TITLE_FADE` before Out
 */
export function titleOpacity(time: number, range: { in?: number; out?: number }): number {
	const start = Math.max(0, range.in ?? 0);
	const end = range.out ?? Infinity;
	if (time < start || time >= end) return 0;
	const fade = Number.isFinite(end) ? Math.min(TITLE_FADE, (end - start) / 2) : TITLE_FADE;
	let opacity = 1;
	if (start > 0) opacity = Math.min(opacity, (time - start) / fade);
	if (Number.isFinite(end)) opacity = Math.min(opacity, (end - time) / fade);
	return Math.max(0, Math.min(1, opacity));
}
