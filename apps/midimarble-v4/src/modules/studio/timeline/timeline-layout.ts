import { parseGroupKey, parseHitKey, parseRangeKey, tieOf, type TProject } from '@/modules/project';

export const HEADER_WIDTH = 232;
// Room between the Layers column and time 0, so the playhead's head shows whole at 0:00
export const TIME_INSET = 8;
// Where time 0 lies in the timeline's scrolling content; every row's track starts here
export const TIME_ORIGIN = HEADER_WIDTH + TIME_INSET;
export const RULER_HEIGHT = 24;
export const ROW_HEIGHT = 44;
// The slim Pattern strip above a marble's hits in Track; the hits sit in the rest of the row
export const PATTERN_STRIP_HEIGHT = 16;
export const SONG_ROW_HEIGHT = 40;
// The expanded Song piano roll scrolls inside this height, so the canvas and the marble tracks stay in view
export const SONG_ROLL_MAX_HEIGHT = 240;
// One part's lane under an expanded recording, as tall as a marble's row
export const PART_LANE_HEIGHT = 44;
// Transport bar above the ruler
export const TRANSPORT_HEIGHT = 40;
// Camera track, the first row
export const CAMERA_ROW_HEIGHT = 32;
// One semitone of the Song's piano roll
export const NOTE_ROW_HEIGHT = 12;
// Keyboard strip at the right of the expanded Song header
export const KEYBOARD_WIDTH = 40;
// Pixels a hit, a note or a song must move sideways before its time changes, like the drag threshold of Logic's regions
export const TIME_DEAD_ZONE = 5;
// A dragged song lands on this grid in seconds, like a timeline's snapping. It is whole physics steps at the rate pieces wake
// up (6 of 240 Hz), so its marbles' runs stay what they were and only start later.
export const SONG_MOVE_STEP = 0.025;
const MIN_ZOOM = 20;
const MAX_ZOOM = 800;
export const MIN_HEIGHT = 120;

/**
 * Where the rows must scroll for the playhead at `time` to show past the Layers column, or null when it already does.
 * It lands a little in from the left edge, like Logic's playhead paging to the next screen.
 */
export function playheadScroll(time: number, zoom: number, scrollLeft: number, viewWidth: number): number | null {
	const x = TIME_ORIGIN + time * zoom;
	if (x >= scrollLeft + TIME_ORIGIN && x <= scrollLeft + viewWidth) return null;
	return Math.max(0, time * zoom - PLAYHEAD_LEAD);
}

// Pixels of the past kept in view left of a playhead the rows scrolled to
const PLAYHEAD_LEAD = 24;

/**
 * The times a selection covers on a marble's row: its notes, the notes its pieces play or follow, a Group's whole stretch
 * and a rest. Null when nothing selected sits on the rows
 */
export function selectionSpan(project: TProject, selection: readonly string[]): { from: number; to: number } | null {
	const times = selection.flatMap((key): number[] => {
		const range = parseRangeKey(key);
		if (range != null) return [range.from, range.to];
		const hit = parseHitKey(key);
		if (hit != null) return hitTime(project, hit.marbleId, hit.hitId);
		const groupId = parseGroupKey(key);
		const pieceIds = groupId != null ? (project.track.groups.find((group) => group.id === groupId)?.pieceIds ?? []) : [key];
		return pieceIds.flatMap((id) => {
			const tie = tieOf(project.track.pieces.find((piece) => piece.id === id));
			return tie != null ? hitTime(project, tie.marbleId, tie.hitId) : [];
		});
	});
	return times.length > 0 ? { from: Math.min(...times), to: Math.max(...times) } : null;
}

function hitTime(project: TProject, marbleId: string, hitId: string): number[] {
	const time = project.marbles.find((marble) => marble.id === marbleId)?.hits.find((item) => item.id === hitId)?.time;
	return time != null ? [time] : [];
}

/**
 * Where the rows must scroll for a selection's stretch, and the playhead with it when both fit, to show whole past the
 * Layers column, or null when it already does. A stretch wider than the view shows from its start
 */
export function spanScroll(span: { from: number; to: number }, playhead: number, zoom: number, scrollLeft: number, viewWidth: number): number | null {
	const room = viewWidth - TIME_ORIGIN - 2 * PLAYHEAD_LEAD;
	const withPlayhead = { from: Math.min(span.from, playhead), to: Math.max(span.to, playhead) };
	const shown = (withPlayhead.to - withPlayhead.from) * zoom <= room ? withPlayhead : span;
	const left = TIME_ORIGIN + shown.from * zoom;
	const right = TIME_ORIGIN + shown.to * zoom;
	if (left >= scrollLeft + TIME_ORIGIN + PLAYHEAD_LEAD && right <= scrollLeft + viewWidth - PLAYHEAD_LEAD) return null;
	if ((shown.to - shown.from) * zoom > room) return Math.max(0, shown.from * zoom - PLAYHEAD_LEAD);
	// Into the middle, like a selection framed in Final Cut's timeline
	return Math.max(0, ((shown.from + shown.to) / 2) * zoom - (viewWidth - TIME_ORIGIN) / 2);
}

/** The tint of a song's clip and of the line under the hits tied to it: quiet for the first song, then one each */
const SONG_TINTS = ['var(--text-tertiary)', '#2fb5a8', '#a77ce8', '#e0749c'];

export function songTint(index: number): string {
	return SONG_TINTS[Math.max(0, index) % SONG_TINTS.length] ?? 'var(--text-tertiary)';
}

/** The stretches of a marble's hits tied to one song, in time order. A hit of its own or of another song ends a stretch. */
export function tieSpans(hits: readonly { time: number; songId?: string | undefined }[]): TTieSpan[] {
	const spans: TTieSpan[] = [];
	let open = null as TTieSpan | null;
	for (const hit of [...hits].sort((a, b) => a.time - b.time)) {
		if (hit.songId == null) {
			open = null;
		} else if (open?.songId === hit.songId) {
			open.to = hit.time;
		} else {
			open = { songId: hit.songId, from: hit.time, to: hit.time };
			spans.push(open);
		}
	}
	return spans;
}

export interface TTieSpan {
	songId: string;
	from: number;
	to: number;
}

/** Height that shows every track with a little room, like a video editor sizing its timeline to the tracks */
// Share of the window the timeline takes on its own; a drag of its edge can give it more
const MAX_FITTED_SHARE = 0.36;

export function fittedHeight(rowsHeight: number): number {
	const content = TRANSPORT_HEIGHT + RULER_HEIGHT + Math.max(rowsHeight, ROW_HEIGHT) + 20;
	// A window that opens tiny, or hidden, still keeps the transport and a row. More rows scroll, so the wall keeps its room
	return Math.round(Math.max(MIN_HEIGHT, Math.min(Math.max(content, 150), window.innerHeight * MAX_FITTED_SHARE)));
}

export function clampZoom(zoom: number): number {
	return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Zoom slider position from 0 to 1 on a logarithmic scale, so each step feels the same, like Final Cut */
export function zoomToSlider(zoom: number): number {
	return Math.log(clampZoom(zoom) / MIN_ZOOM) / Math.log(MAX_ZOOM / MIN_ZOOM);
}

export function sliderToZoom(position: number): number {
	return MIN_ZOOM * (MAX_ZOOM / MIN_ZOOM) ** Math.min(1, Math.max(0, position));
}

/** Label spacing of at least 56 px, with minor ticks between labels */
export function rulerSteps(zoom: number): { step: number; minor: number } {
	const steps: [number, number][] = [
		[0.1, 2],
		[0.25, 5],
		[0.5, 5],
		[1, 4],
		[2, 4],
		[5, 5],
		[10, 5],
		[15, 3],
		[30, 3],
		[60, 4]
	];
	const [step, divisions] = steps.find(([candidate]) => candidate * zoom >= 56) ?? [60, 4];
	return { step, minor: step / divisions };
}

export function formatRulerTime(seconds: number, step: number): string {
	const minutes = Math.floor(seconds / 60);
	const rest = seconds - minutes * 60;
	const decimals = step < 0.5 ? 2 : step < 1 ? 1 : 0;
	const text = rest.toFixed(decimals);
	return `${minutes}:${text.padStart(decimals > 0 ? decimals + 3 : 2, '0')}`;
}
