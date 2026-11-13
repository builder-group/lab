import { songPlayedPart, type TMarker, type TProject } from '@/modules/project';
import { DEFAULT_HIT_VELOCITY } from '@/modules/music';
import type { TSimulationResult } from '@/modules/simulation';
import { CONTACT_MERGE } from './scene-description';

/**
 * Triggers: the film's timing as keyed channels in Blender, so any property, material or Geometry Nodes tree can react
 * without Python. The app computes every key here and the worker only writes them (`triggers.py`), regenerated on every
 * sync. A source is a piece (its hits, or a scenery piece's contacts), a marble (the notes it strikes), a Marker (from it
 * to the next one) and, while a song has a tempo, Every Bar. Each source keys the same few channels, and a reaction's
 * shape lives in what reads them: `exp(-since/0.05)` is a flash, `fmod(count, 2)` alternates.
 *
 * Names are the ones a person reads in Blender's Custom Properties: `Hit · since` on a piece's or marble's holder (and on
 * its skin's objects), `Marker · Drop · on` and `Bar · count` on the Scene.
 */

/** Seconds a pulse lasts: 1 at the hit, decaying as exp(-t / HIT_TAU), 0 after this */
export const HIT_DECAY = 0.25;
export const HIT_TAU = HIT_DECAY / 5;
/** What `since` reads before the first event and `until` after the last: far enough that every decay reads 0 */
export const NEVER = 1000;
// A jump in a linear channel takes this many frames, so a frame and motion blur's sub-frames read either side of it; Blender
// takes keys closer than 0.01 frames for one
const JUMP = 0.02;
// Blender's custom property names hold 63 bytes
const MAX_NAME_BYTES = 63;

export type TTriggerChannelName = 'pulse' | 'since' | 'until' | 'count' | 'velocity' | 'pitch' | 'on' | 'progress';

export interface TTriggerChannel {
	/** The custom property's name, `Hit · since` */
	name: string;
	interpolation: 'linear' | 'constant';
	/** Flat [frame, value, frame, value, …] pairs in frame order; the value holds before the first and after the last */
	keys: number[];
}

/** One point of the Events object per struck note, for Geometry Nodes effects */
export interface TSceneEvent {
	/** Seconds, on the contact frame like the channels */
	time: number;
	/** MIDI pitch, -1 without one */
	pitch: number;
	velocity: number;
	/** Index of the marble in the description's `marbles` */
	marble: number;
	/** Index of the piece in the description's `pieces`, -1 without one */
	piece: number;
	/** Where the marble is at the note, in wall coordinates */
	x: number;
	y: number;
}

export interface TSceneTriggers {
	/** Channels of a piece's or marble's holder, by its ID */
	holders: { id: string; channels: TTriggerChannel[] }[];
	/** Film-wide channels on the Scene: each Marker's and Every Bar's */
	scene: TTriggerChannel[];
	/** Blender timeline markers, one per Marker, on whole frames */
	markers: { name: string; frame: number }[];
	events: TSceneEvent[];
}

interface TTriggerEvent {
	/** Seconds, snapped to the contact grid */
	time: number;
	pitch?: number | undefined;
	velocity?: number | undefined;
}

/**
 * The grid each hit lands on in Blender: contact frames (`contacts.py` `snap_grid`), so a reaction starts on the frame the
 * marble touches its piece
 */
export function contactGrid(fps: number): number {
	return fps >= 30 && Math.abs(fps / 30 - Math.round(fps / 30)) < 1e-6 ? 1 / 30 : 1 / fps;
}

function snapped(time: number, grid: number): number {
	return Math.round(time / grid) * grid;
}

/** Every Trigger of a project and its run, at `fps` over a film of `duration` seconds */
export function sceneTriggers(project: TProject, result: TSimulationResult, options: { fps: number; duration: number }): TSceneTriggers {
	const { fps, duration } = options;
	const grid = contactGrid(fps);
	const notes = new Map(project.marbles.flatMap((marble) => marble.hits.map((hit) => [hit.id, hit] as const)));
	const marbleIndex = new Map(result.marbles.map((track, index) => [track.marbleId, index]));
	const pieceIndex = new Map(result.pieces.map((piece, index) => [piece.pieceId, index]));
	const struck = result.hits
		.flatMap((hit) => {
			if (hit.actualTime == null) return [];
			const note = notes.get(hit.hitId);
			return [{ hit, event: { time: snapped(hit.actualTime, grid), pitch: note?.pitch, velocity: note?.velocity ?? DEFAULT_HIT_VELOCITY } }];
		})
		.sort((a, b) => a.event.time - b.event.time);

	const pieceChannels = result.pieces.map((piece) => {
		const hits = struck.filter((item) => item.hit.pieceId === piece.pieceId).map((item) => item.event);
		// Scenery has no notes: it reacts to each contact start, those closer than CONTACT_MERGE to the last one merged
		const events = hits.length ? hits : contactEvents(result, piece.pieceId, grid);
		return { id: piece.pieceId, channels: eventChannels('Hit', events, fps, duration) };
	});
	const marbleChannels = result.marbles.map((track) => ({
		id: track.marbleId,
		channels: eventChannels(
			'Hit',
			struck.filter((item) => item.hit.marbleId === track.marbleId).map((item) => item.event),
			fps,
			duration
		)
	}));
	// A Marker acts on its whole frame, where Blender's timeline shows it
	const onFrame = (time: number): number => Math.round(time * fps) / fps;
	const markers = markerNames(project.markers);
	const markerSpans = markers.flatMap(({ marker, name }, index) => {
		const next = project.markers[index + 1]?.time ?? Math.max(duration, marker.time);
		return markerChannels(name, onFrame(marker.time), onFrame(next), fps, duration);
	});
	return {
		holders: [...pieceChannels, ...marbleChannels],
		scene: [...markerSpans, ...barChannels(project, fps, duration)],
		markers: markers.map(({ marker, name }) => ({ name, frame: Math.round(marker.time * fps) })),
		events: struck.map(({ hit, event }) => ({
			time: round(event.time),
			pitch: event.pitch ?? -1,
			velocity: round(event.velocity ?? DEFAULT_HIT_VELOCITY),
			marble: marbleIndex.get(hit.marbleId) ?? -1,
			piece: hit.pieceId != null ? (pieceIndex.get(hit.pieceId) ?? -1) : -1,
			x: round(hit.dot?.x ?? 0),
			y: round(hit.dot?.y ?? 0)
		}))
	};
}

function contactEvents(result: TSimulationResult, pieceId: string, grid: number): TTriggerEvent[] {
	const times = result.contacts.flatMap((contact) => (contact.kind === 'piece' && contact.otherId === pieceId ? [contact.time] : [])).sort((a, b) => a - b);
	const merged: number[] = [];
	for (const time of times) {
		const last = merged[merged.length - 1];
		if (last == null || time - last >= CONTACT_MERGE) merged.push(time);
	}
	return merged.map((time) => ({ time: snapped(time, grid) }));
}

/**
 * The channels of a source of events, `<prefix> · <channel>`: `pulse` (1 at each event, decaying to 0 over HIT_DECAY),
 * `since` (seconds since the last event, NEVER before the first), `until` (seconds to the next, NEVER after the last),
 * `count` (events so far) and, when its events carry them, `velocity` and `pitch` of the last event (the first's before it)
 */
export function eventChannels(prefix: string, events: readonly TTriggerEvent[], fps: number, duration: number): TTriggerChannel[] {
	const frames = [...new Set(events.map((event) => round(event.time * fps)))].sort((a, b) => a - b);
	const end = Math.max(duration * fps, frames[frames.length - 1] ?? 0);
	const channels: TTriggerChannel[] = [
		{ name: `${prefix} · pulse`, interpolation: 'linear', keys: pulseKeys(frames, fps) },
		{ name: `${prefix} · since`, interpolation: 'linear', keys: sinceKeys(frames, fps, end) },
		{ name: `${prefix} · until`, interpolation: 'linear', keys: untilKeys(frames, fps) },
		{ name: `${prefix} · count`, interpolation: 'constant', keys: countKeys(frames) }
	];
	for (const field of ['velocity', 'pitch'] as const) {
		if (!events.some((event) => event[field] != null)) continue;
		channels.push({ name: `${prefix} · ${field}`, interpolation: 'constant', keys: lastValueKeys(events, field, fps) });
	}
	return channels;
}

/** A Marker's channels: an event at its time, with `on` (1 from it to the next Marker) and `progress` (0 to 1 over that span) */
export function markerChannels(name: string, time: number, next: number, fps: number, duration: number): TTriggerChannel[] {
	const prefix = `Marker · ${name}`;
	const [pulse, since, until] = eventChannels(prefix, [{ time }], fps, duration);
	const from = round(time * fps);
	const to = round(next * fps);
	const isLast = next >= duration - 1e-9;
	const on = from > 0 ? [0, 0, from, 1] : [from, 1];
	return [
		...[pulse, since, until].flatMap((channel) => (channel != null ? [channel] : [])),
		{ name: `${prefix} · on`, interpolation: 'constant', keys: isLast ? on : [...on, to, 0] },
		{ name: `${prefix} · progress`, interpolation: 'linear', keys: to > from ? [from, 0, to, 1] : [from, 1] }
	];
}

/**
 * Every Bar of the song with a tempo, from its file's 0 on its own grid, over the part it plays and the film: `Bar · pulse`,
 * `since`, `until`, `count` and `progress` (0 to 1 over each bar). None without a tempo.
 */
function barChannels(project: TProject, fps: number, duration: number): TTriggerChannel[] {
	const song = project.songs.find((item) => item.tempo != null);
	if (song?.tempo == null) return [];
	const bar = (song.tempo.beatsPerBar * 60) / song.tempo.bpm;
	// Bars run from the file's 0, or its trimmed start, to the end of what it plays
	const from = Math.max(0, song.start + (song.trimStart ?? 0));
	const to = Math.min(duration, song.start + (songPlayedPart(project, song)?.to ?? duration));
	const times: number[] = [];
	for (let index = Math.ceil((from - song.start) / bar - 1e-9); song.start + index * bar < to - 1e-9; index++) times.push(song.start + index * bar);
	if (!times.length) return [];
	const events = times.map((time) => ({ time }));
	const progress = times.flatMap((time, index) => {
		const next = times[index + 1] ?? Math.min(time + bar, to);
		return [round(time * fps), 0, round(next * fps) - JUMP, 1];
	});
	return [...eventChannels('Bar', events, fps, duration), { name: 'Bar · progress', interpolation: 'linear', keys: progress }];
}

/** `mm_hit`'s shape: 0 on the frame before an event, 1 at it, exp(-t / HIT_TAU) on each frame to HIT_DECAY after */
function pulseKeys(frames: readonly number[], fps: number): number[] {
	if (!frames.length) return [0, 0];
	const keyed = new Set<number>();
	for (const frame of frames) {
		keyed.add(frame);
		keyed.add(Math.floor(frame - 1e-4));
		for (let next = Math.ceil(frame + 1e-4); next <= Math.ceil(frame + HIT_DECAY * fps); next++) keyed.add(next);
	}
	return [...keyed]
		.sort((a, b) => a - b)
		.flatMap((frame) => {
			// The latest event at or before the frame is the strongest
			const last = latestAtOrBefore(frames, frame);
			const elapsed = last == null ? Infinity : (frame - last) / fps;
			return [frame, elapsed < HIT_DECAY - 1e-9 ? round(Math.exp(-Math.max(0, elapsed) / HIT_TAU)) : 0];
		});
}

function sinceKeys(frames: readonly number[], fps: number, end: number): number[] {
	const first = frames[0];
	if (first == null) return [0, NEVER];
	const keys = first > 0 ? [0, NEVER, first - JUMP, NEVER] : [];
	frames.forEach((frame, index) => {
		const next = frames[index + 1];
		keys.push(frame, 0);
		if (next != null) keys.push(next - JUMP, round((next - JUMP - frame) / fps));
	});
	const last = frames[frames.length - 1] ?? first;
	if (end > last) keys.push(end, round((end - last) / fps));
	return keys;
}

function untilKeys(frames: readonly number[], fps: number): number[] {
	const first = frames[0];
	if (first == null) return [0, NEVER];
	const keys = first > 0 ? [0, round(first / fps)] : [];
	frames.forEach((frame, index) => {
		const next = frames[index + 1];
		keys.push(frame, 0, frame + JUMP, next != null ? round((next - frame - JUMP) / fps) : NEVER);
	});
	return keys;
}

function countKeys(frames: readonly number[]): number[] {
	const keys = frames[0] != null && frames[0] > 0 ? [0, 0] : [];
	frames.forEach((frame, index) => keys.push(frame, index + 1));
	return keys.length ? keys : [0, 0];
}

function lastValueKeys(events: readonly TTriggerEvent[], field: 'velocity' | 'pitch', fps: number): number[] {
	const keys: number[] = [];
	let value: number | undefined;
	for (const event of events) {
		const own = event[field];
		if (own == null || own === value) continue;
		value = own;
		// The first value holds before its event too
		keys.push(keys.length ? round(event.time * fps) : 0, round(own));
	}
	return keys;
}

function latestAtOrBefore(frames: readonly number[], frame: number): number | null {
	let found: number | null = null;
	for (const item of frames) {
		if (item > frame + 1e-6) break;
		found = item;
	}
	return found;
}

/**
 * Each Marker's name as a property name: without the characters a Blender path quotes (`"`, `\`, `[`, `]`), short enough
 * for `Marker · <name> · progress` to fit, and a second "Drop" read as "Drop 2"
 */
export function markerNames(markers: readonly TMarker[]): { marker: TMarker; name: string }[] {
	const taken = new Set<string>();
	const room = MAX_NAME_BYTES - utf8Length('Marker ·  · progress');
	return markers.map((marker) => {
		const base = fitBytes(marker.name.replace(/["\\[\]]/g, '').replace(/\s+/g, ' ').trim() || 'Marker', room - 3);
		let name = base;
		for (let copy = 2; taken.has(name); copy++) name = `${base} ${copy}`;
		taken.add(name);
		return { marker, name };
	});
}

function fitBytes(text: string, bytes: number): string {
	let fitted = text;
	while (utf8Length(fitted) > bytes) fitted = fitted.slice(0, -1);
	return fitted.trimEnd();
}

function utf8Length(text: string): number {
	return new TextEncoder().encode(text).length;
}

/** A channel's value at a frame, as Blender evaluates its F-curve: linear or held between keys, held outside them */
export function channelAt(channel: TTriggerChannel, frame: number): number {
	const { keys } = channel;
	if (keys.length < 2) return 0;
	if (frame <= (keys[0] ?? 0)) return keys[1] ?? 0;
	for (let index = 2; index < keys.length; index += 2) {
		const at = keys[index] ?? 0;
		if (frame < at) {
			const before = keys[index - 2] ?? 0;
			const value = keys[index - 1] ?? 0;
			if (channel.interpolation === 'constant') return value;
			return value + ((keys[index + 1] ?? 0) - value) * ((frame - before) / (at - before));
		}
	}
	return keys[keys.length - 1] ?? 0;
}

function round(value: number): number {
	return Math.round(value * 1e5) / 1e5;
}
