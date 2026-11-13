import { timedSpan, type TProject, type TScreenTextStyle } from '@/modules/project';
import { isScreenText } from './decor-catalog';
import { filmSize, type TRenderPreset } from './export-estimate';

// Text on the screen: where its Style puts it in the frame, how the app's look frame draws it, and how it fades. Blender
// lays the same Text over the film in `screen.py`.

/** Text on the screen as clips for the Text track: their Decor, letters and span, by start time */
export function screenTextClips(project: TProject): { decorId: string; text: string; start: number; end: number }[] {
	return project.film.decor
		.flatMap((item) => (isScreenText(item) && item.hidden !== true ? [{ decorId: item.id, text: item.text.body, ...timedSpan(project, item) }] : []))
		.sort((a, b) => a.start - b.start);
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

/** Seconds a timed Text or Decor takes to fade, the same as `FADE` in walltext.py */
export const TITLE_FADE = 0.25;

/** Height of a screen Text's center above the frame center, as a fraction of the half frame height: `HEIGHTS` in screen.py */
export const SCREEN_TITLE_HEIGHT: Record<TScreenTextStyle, number> = { caption: 0.8, songName: 0.3, endCard: 0 };
/** Outline width and shadow offset over the font size of a screen Text without a plate, `OUTLINE` and `DROP` in screen.py */
const SCREEN_TITLE_OUTLINE = 1 / 18;
const SCREEN_TITLE_DROP = 1 / 14;
/** Font size over letter height of a screen Text, `FONT_SCALE` in screen.py */
const SCREEN_TITLE_FONT_SCALE = 1.4;
/** The bold rounded font Blender draws a Text in (`BOLD_FONTS` in walltext.py) */
export const SCREEN_TITLE_FONT = '"Arial Rounded MT Bold", "Arial", sans-serif';

/** A screen Text as Blender draws it, in pixels of a frame of `height`: font size, backing padding and shadow */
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
 * `screen.py` at the film's `filmHeight`; a title with a plate gets a soft dark box `padding`
 * around the text and a shadow `shadow` below it, one without a thin dark `outline` and a soft shadow `drop` below
 */
export function screenTitleLayout(style: keyof typeof SCREEN_TITLE_HEIGHT, size: number, frame: { width: number; height: number }, filmHeight: number): TScreenTitleLayout {
	const scale = frame.height / Math.max(1, filmHeight);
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
 * A screen title in the app's look frame of `frame` CSS pixels. The project frame is only an aspect (9 by 16), so
 * the minimum sizes use the pixel height of the film the preset exports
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

/** A screen Text's plate: black at 28 %, shadow black at 35 %; without a plate, its outline black at 55 % */
export const SCREEN_TITLE_BACKING = 'rgb(0 0 0 / 0.28)';
export const SCREEN_TITLE_SHADOW = 'rgb(0 0 0 / 0.35)';
export const SCREEN_TITLE_OUTLINE_COLOR = 'rgb(0 0 0 / 0.55)';

/**
 * Opacity at `time` of something that shows from `start` to `end` seconds (`timedSpan`) in a film of `length`, fading
 * like the Blender worker: up over `TITLE_FADE` after a start past 0, down over the `TITLE_FADE` before an end ahead of
 * the film's
 */
export function titleOpacity(time: number, span: { start: number; end: number }, length: number): number {
	const { start, end } = span;
	const isEnding = end < length;
	if (time < start || (isEnding && time >= end)) return 0;
	const fade = isEnding ? Math.min(TITLE_FADE, (end - start) / 2) : TITLE_FADE;
	let opacity = 1;
	if (start > 0) opacity = Math.min(opacity, (time - start) / fade);
	if (isEnding) opacity = Math.min(opacity, (end - time) / fade);
	return Math.max(0, Math.min(1, opacity));
}
