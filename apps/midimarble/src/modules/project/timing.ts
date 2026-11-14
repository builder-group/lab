import { Err, Ok, type TResult } from 'tuple-result';
import { roundStored } from './format';
import type { TFilm, TProject, TShot, TTime, TTimeAnchor } from './schema';

// One timing for everything timed in the film: Decor's In and Out, an object made in Blender's, a Shot's time. A time is
// seconds, or an anchor: a note or a Marker and an offset. Anchors are read here and nowhere else, so whatever moves a note
// or a Marker (moving a song, trimming its start, dragging the Marker) takes what is anchored to it along.

type TTimedProject = Pick<TProject, 'marbles' | 'songs' | 'markers'>;

/** Anything shown over a stretch of the film */
export interface TTimed {
	in?: TTime | undefined;
	out?: TTime | undefined;
}

/** A Shot with its time in seconds, as the camera and the timeline read it; `at` is the time as stored */
export type TTimedShot = Omit<TShot, 'time'> & { time: number; at: TTime };

export function isTimeAnchor(time: TTime | null | undefined): time is TTimeAnchor {
	return time != null && typeof time !== 'number';
}

/** The seconds a time stands at now, or null when its note or Marker doesn't exist */
export function resolveTime(project: TTimedProject, time: TTime): number | null {
	if (typeof time === 'number') return time;
	const base = 'markerId' in time ? project.markers.find((marker) => marker.id === time.markerId)?.time : hitTime(project, time.hitId);
	return base == null ? null : roundStored(base + (time.offset ?? 0));
}

function hitTime(project: TTimedProject, hitId: string): number | undefined {
	for (const marble of project.marbles) {
		const hit = marble.hits.find((item) => item.id === hitId);
		if (hit != null) return hit.time;
	}
	for (const song of project.songs) {
		const hit = song.backing.find((item) => item.id === hitId);
		if (hit != null) return hit.time;
	}
	return undefined;
}

/**
 * When something shows, in seconds: its In and Out with the defaults filled in, the start and the end of the film. An
 * anchored Out that moved before its In shows nothing.
 */
export function timedSpan(project: TTimedProject & Pick<TProject, 'length'>, item: TTimed): { start: number; end: number } {
	const start = Math.min(project.length, Math.max(0, (item.in != null ? resolveTime(project, item.in) : null) ?? 0));
	const end = Math.min(project.length, (item.out != null ? resolveTime(project, item.out) : null) ?? project.length);
	return { start, end: Math.max(start, end) };
}

/** `in` and `out` in seconds for whoever writes the film; a time at the film's start or end is left out, as when absent */
export function resolvedTiming(project: TTimedProject & Pick<TProject, 'length'>, item: TTimed): { in?: number; out?: number } {
	const span = timedSpan(project, item);
	return { ...(item.in != null && span.start > 0 ? { in: span.start } : {}), ...(item.out != null && span.end < project.length ? { out: span.end } : {}) };
}

/** The Shots in time order with their times in seconds, never before 0 */
export function timedShots(project: TTimedProject & { film: Pick<TFilm, 'camera'> }): TTimedShot[] {
	return project.film.camera.shots.map((shot) => ({ ...shot, time: Math.max(0, resolveTime(project, shot.time) ?? 0), at: shot.time })).sort((a, b) => a.time - b.time);
}

/** What an anchor reads as: "Drop + 0.20 s", "Note at 0:12.50 − 0.10 s"; null for plain seconds or a missing anchor */
export function anchorLabel(project: TTimedProject, time: TTime | undefined, formatTime: (seconds: number) => string): string | null {
	if (!isTimeAnchor(time)) return null;
	const offset = time.offset ?? 0;
	const suffix = Math.abs(offset) < 0.005 ? '' : ` ${offset > 0 ? '+' : '−'} ${Math.abs(offset).toFixed(2)} s`;
	if ('markerId' in time) {
		const marker = project.markers.find((item) => item.id === time.markerId);
		return marker == null ? null : `${marker.name}${suffix}`;
	}
	const at = hitTime(project, time.hitId);
	return at == null ? null : `Note at ${formatTime(at)}${suffix}`;
}

/** The same anchor with the offset that puts it at `seconds` now, or the seconds when the anchor is gone */
export function anchoredAt(project: TTimedProject, anchor: TTimeAnchor, seconds: number): TTime {
	const base = resolveTime(project, { ...anchor, offset: 0 });
	if (base == null) return roundStored(seconds);
	const offset = roundStored(seconds - base);
	const { offset: _offset, ...target } = anchor;
	return offset === 0 ? target : { ...target, offset };
}

/**
 * The item with its In or Out at `time`, or null when the time's note or Marker doesn't exist or the item would end before
 * it starts. Seconds are kept inside the film; at its start for In, or its end for Out, the field goes, so the item keeps
 * following the film's length.
 */
export function withTimedField<GTimed extends TTimed>(project: TTimedProject & Pick<TProject, 'length'>, item: GTimed, field: 'in' | 'out', time: TTime): GTimed | null {
	const resolved = resolveTime(project, time);
	if (resolved == null) return null;
	const seconds = Math.round(Math.min(Math.max(resolved, 0), project.length) * 100) / 100;
	const span = timedSpan(project, item);
	if (field === 'in' ? seconds >= span.end : seconds <= span.start) return null;
	const next = { ...item };
	if (isTimeAnchor(time)) next[field] = time;
	else if (field === 'in' ? seconds > 0 : seconds < project.length) next[field] = seconds;
	else if (field === 'in') delete next.in;
	else delete next.out;
	return next;
}

/**
 * The project with every anchored time whose note or Marker this edit removed turned into the seconds it stood at, so
 * nothing timed is ever deleted or jumps. An anchor that never existed is an error. The same project when nothing changes.
 */
export function withTimesKept(before: TProject, next: TProject): TResult<TProject, Error> {
	if (next.markers === before.markers && next.marbles === before.marbles && next.songs === before.songs && next.film === before.film) return Ok(next);
	let missing: TTimeAnchor | null = null;
	const kept = (time: TTime): TTime => {
		if (!isTimeAnchor(time) || resolveTime(next, time) != null) return time;
		const stood = resolveTime(before, time);
		if (stood == null) missing = time;
		return roundStored(Math.max(0, stood ?? 0));
	};
	const timed = <GItem extends TTimed>(item: GItem): GItem => {
		const start = item.in != null ? kept(item.in) : undefined;
		const end = item.out != null ? kept(item.out) : undefined;
		if (start === item.in && end === item.out) return item;
		return { ...item, ...(start != null ? { in: start } : {}), ...(end != null ? { out: end } : {}) };
	};
	const film = next.film;
	const decor = mapKept(film.decor, timed);
	const madeInBlender = mapKept(film.madeInBlender, timed);
	const shots = mapKept(film.camera.shots, (shot) => {
		const time = kept(shot.time);
		return time === shot.time ? shot : { ...shot, time };
	});
	const anchor = missing as TTimeAnchor | null;
	if (anchor != null) {
		return Err(new Error('markerId' in anchor ? `Marker ${anchor.markerId} does not exist, so nothing can be timed to it` : `Note ${anchor.hitId} does not exist, so nothing can be timed to it`));
	}
	if (decor === film.decor && madeInBlender === film.madeInBlender && shots === film.camera.shots) return Ok(next);
	return Ok({ ...next, film: { ...film, decor, madeInBlender, camera: { ...film.camera, shots } } });
}

/** A time of `before` that is plain seconds in `after` because its note or Marker went: whose it is and which */
export interface TTimeTurnedPlain {
	/** The Decor's or Blender object's name, or "A Shot" */
	name: string;
	field: 'In' | 'Out' | 'Time';
	/** Where it stood, and stays */
	seconds: number;
}

/** The anchored times of `before` whose note or Marker is gone in `after`, for the notice */
export function timesTurnedPlain(before: TProject, after: TProject): TTimeTurnedPlain[] {
	if (after.markers === before.markers && after.marbles === before.marbles && after.songs === before.songs) return [];
	const lost = (name: string, field: TTimeTurnedPlain['field'], time: TTime | undefined): TTimeTurnedPlain[] => {
		if (!isTimeAnchor(time) || resolveTime(after, time) != null) return [];
		const seconds = resolveTime(before, time);
		return seconds == null ? [] : [{ name, field, seconds: Math.max(0, seconds) }];
	};
	return [
		...[...before.film.decor, ...before.film.madeInBlender].flatMap((item) => [...lost(item.name, 'In', item.in), ...lost(item.name, 'Out', item.out)]),
		...before.film.camera.shots.flatMap((shot) => lost('A Shot', 'Time', shot.time))
	];
}

/** The notice for times that lost their note or Marker: one by name, "Jingle Bells: Out stays at 0:04.20", more by count */
export function timesTurnedPlainNotice(times: readonly TTimeTurnedPlain[], formatTime: (seconds: number) => string): string {
	const [first] = times;
	if (first != null && times.length === 1) return `${first.name}: ${first.field} was at a note or Marker that is gone. It stays at ${formatTime(first.seconds)}.`;
	return `${times.length} times were at a note or Marker that is gone. They stay where they were, in seconds.`;
}

function mapKept<GItem>(items: GItem[], map: (item: GItem) => GItem): GItem[] {
	let isChanged = false;
	const mapped = items.map((item) => {
		const next = map(item);
		if (next !== item) isChanged = true;
		return next;
	});
	return isChanged ? mapped : items;
}
