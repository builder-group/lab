import {
	SPESSA_BUFSIZE,
	SpessaLog,
	SpessaSynthProcessor,
	type BasicSoundBank
} from 'spessasynth_core';
import { isHitOutsideSong, playedBacking, type THit, type TMarble, type TProject } from '@/modules/project';

export const DEFAULT_HIT_VELOCITY = 0.8;
export const MAX_NOTE_LENGTH = 0.6;
/** Longest Backing note; held notes of a MIDI file end here so a stuck note cannot ring through the film */
export const MAX_BACKING_NOTE_LENGTH = 4;
/** General MIDI program of Backing when the project names none: Acoustic Grand Piano */
export const DEFAULT_BACKING_INSTRUMENT = 0;

// Longest stretch of synthesis between yields, so a render of a whole song never holds up a frame or a press
const SLICE_MS = 8;

/**
 * Renders marbles as short strikes, one channel each, and each song's Backing on its own channel with the notes' own
 * lengths. It yields to the event loop every `SLICE_MS`: a minute of song is about half a second of synthesis.
 */
export async function renderMarbles(marbles: TMarble[], options: TRenderMarblesOptions): Promise<TStereoAudio> {
	const { sampleRate, duration, bank, backing = [] } = options;
	const length = Math.max(1, Math.ceil(duration * sampleRate));
	const left = new Float32Array(length);
	const right = new Float32Array(length);
	const voices = backing.map((voice, index) => ({ ...voice, channel: marbleChannel(marbles.length + index) }));
	const events = [...createMarbleEvents(marbles, sampleRate), ...voices.flatMap((voice) => createBackingEvents(voice.hits, voice.channel, sampleRate))].sort(compareEvents);
	if (!events.length) return { sampleRate, left, right };

	SpessaLog.setLogLevel(false, false, false);
	const synth = new SpessaSynthProcessor(sampleRate, {
		eventsEnabled: false,
		effectsEnabled: true
	});
	synth.soundBankManager.addSoundBank(bank, 'marble-instruments');
	for (const [index, marble] of marbles.entries()) {
		const channel = marbleChannel(index);
		while (synth.midiChannels.length <= channel) synth.createMIDIChannel();
		synth.midiChannels[channel]?.setDrums(false);
		synth.programChange(channel, marble.sound);
	}
	for (const voice of voices) {
		while (synth.midiChannels.length <= voice.channel) synth.createMIDIChannel();
		synth.midiChannels[voice.channel]?.setDrums(false);
		synth.programChange(voice.channel, voice.instrument);
	}

	let cursor = 0;
	let eventIndex = 0;
	let sliceStart = performance.now();
	while (cursor < length) {
		if (performance.now() - sliceStart > SLICE_MS) {
			await nextTask();
			sliceStart = performance.now();
		}
		while (eventIndex < events.length) {
			const event = events[eventIndex];
			if (event == null || event.sample > cursor) break;
			eventIndex++;
			if (event.kind === 'on') synth.noteOn(event.channel, event.pitch, event.velocity);
			else synth.noteOff(event.channel, event.pitch);
		}
		const nextEventSample = events[eventIndex]?.sample ?? length;
		const count = Math.min(SPESSA_BUFSIZE, length - cursor, Math.max(1, nextEventSample - cursor));
		synth.process(left, right, cursor, count);
		cursor += count;
	}
	// The bank is shared across renders; destroying the processor would destroy its presets
	synth.stopAll(true);
	return { sampleRate, left, right };
}

export interface TRenderMarblesOptions {
	sampleRate: number;
	duration: number;
	bank: BasicSoundBank;
	backing?: TBackingVoice[];
}

/** The notes no marble plays and the program they play with */
export interface TBackingVoice {
	instrument: number;
	hits: THit[];
	/** The Level a person set, in dB; absent is automatic */
	level?: number;
}

/**
 * Each song's Backing for rendering, for the songs that have notes. A recording's Backing, such as copies of a part's
 * notes handed there, stays silent: the recording already plays it, as it does the marbles' notes tied to it. A trimmed
 * song plays only the Backing inside its trim (`playedBacking`).
 */
export function backingVoices(project: Pick<TProject, 'songs'>): TBackingVoice[] {
	return project.songs.flatMap((song) => {
		const hits = playedBacking(song);
		return hits.length > 0 && !isRecording(song) ? [{ instrument: song.backingSound ?? DEFAULT_BACKING_INSTRUMENT, hits, ...(song.backingLevel != null ? { level: song.backingLevel } : {}) }] : [];
	});
}

function isRecording(song: TProject['songs'][number]): boolean {
	return song.kind === 'audio' && song.path != null;
}

/**
 * What the marbles play: a hit with a pitch plays with its marble's Sound, except one tied to a recording, which already
 * holds it, and one outside its song's trim, which the song doesn't play. A hit without a pitch plays nothing.
 */
export function soundingMarbles(project: Pick<TProject, 'songs' | 'marbles'>): TMarble[] {
	const recordings = new Set(project.songs.filter(isRecording).map((song) => song.id));
	return project.marbles.map((marble) => {
		const hits = marble.hits.filter((hit) => hit.pitch != null && (hit.songId == null || !recordings.has(hit.songId)) && !isHitOutsideSong(project.songs, hit));
		return hits.length === marble.hits.length ? marble : { ...marble, hits };
	});
}

export interface TStereoAudio {
	sampleRate: number;
	left: Float32Array;
	right: Float32Array;
}

/**
 * Note events sorted by sample; at equal samples note-offs come first so a repeated pitch retriggers. Only hits
 * from a MIDI note sound: a tapped hit has no pitch and plays nothing, and does not shorten the note before it.
 */
export function createMarbleEvents(marbles: TMarble[], sampleRate: number): TMarbleEvent[] {
	const events: TMarbleEvent[] = [];
	for (const [index, marble] of marbles.entries()) {
		const channel = marbleChannel(index);
		const hits = marble.hits.filter(hasPitch).sort((a, b) => a.time - b.time);
		for (const [hitIndex, hit] of hits.entries()) {
			const length = marbleNoteLength(hit, hits[hitIndex + 1]);
			const { pitch } = hit;
			const velocity = Math.round(1 + (hit.velocity ?? DEFAULT_HIT_VELOCITY) * 126);
			const onSample = Math.round(hit.time * sampleRate);
			events.push({ kind: 'on', sample: onSample, channel, pitch, velocity });
			events.push({
				kind: 'off',
				sample: Math.round((hit.time + length) * sampleRate),
				channel,
				pitch,
				velocity: 0
			});
		}
	}
	return events.sort(compareEvents);
}

/**
 * Backing note events on one channel. A note lasts its MIDI length, up to `MAX_BACKING_NOTE_LENGTH`, and ends
 * before the next note of the same pitch so that note sounds in full.
 */
export function createBackingEvents(hits: THit[], channel: number, sampleRate: number): TMarbleEvent[] {
	const events: TMarbleEvent[] = [];
	const sorted = hits.filter(hasPitch).sort((a, b) => a.time - b.time);
	for (const [index, hit] of sorted.entries()) {
		const { pitch } = hit;
		const next = sorted.slice(index + 1).find((item) => item.pitch === pitch);
		const length = backingNoteLength(hit, next);
		const velocity = Math.round(1 + (hit.velocity ?? DEFAULT_HIT_VELOCITY) * 126);
		events.push({ kind: 'on', sample: Math.round(hit.time * sampleRate), channel, pitch, velocity });
		events.push({ kind: 'off', sample: Math.round((hit.time + Math.max(0, length)) * sampleRate), channel, pitch, velocity: 0 });
	}
	return events.sort(compareEvents);
}

/** How long a marble's note sounds: its own length up to `MAX_NOTE_LENGTH`, and only until the marble's next note */
export function marbleNoteLength(hit: THit, next: THit | undefined): number {
	return Math.min(hit.duration ?? MAX_NOTE_LENGTH, MAX_NOTE_LENGTH, next == null ? MAX_NOTE_LENGTH : next.time - hit.time);
}

/** How long a Backing note sounds: its MIDI length up to `MAX_BACKING_NOTE_LENGTH`, and only until the next note of the same pitch */
export function backingNoteLength(hit: THit, nextSamePitch: THit | undefined): number {
	return Math.min(hit.duration ?? MAX_NOTE_LENGTH, MAX_BACKING_NOTE_LENGTH, nextSamePitch == null ? Infinity : nextSamePitch.time - hit.time);
}

function hasPitch(hit: THit): hit is THit & { pitch: number } {
	return hit.pitch != null;
}

function compareEvents(a: TMarbleEvent, b: TMarbleEvent): number {
	return a.sample - b.sample || (a.kind === b.kind ? 0 : a.kind === 'off' ? -1 : 1);
}

export interface TMarbleEvent {
	kind: 'on' | 'off';
	sample: number;
	channel: number;
	pitch: number;
	velocity: number;
}

/** A new task after whatever waits, such as input and a frame; unlike a timer it isn't slowed in a covered window */
function nextTask(): Promise<void> {
	return new Promise((resolve) => {
		const channel = new MessageChannel();
		channel.port1.onmessage = () => {
			channel.port1.close();
			resolve();
		};
		channel.port2.postMessage(null);
	});
}

// Skips channel 10, which General MIDI reserves for drums
function marbleChannel(index: number): number {
	return index >= 9 ? index + 1 : index;
}

/**
 * Adds a decoded source into `target` with its 0 at `offsetSeconds`, resampling linearly when rates differ. `part` is the
 * stretch of the source that plays, in its own seconds, as a trimmed song's: the rest stays silent.
 */
export function mixAudioSource(
	target: TStereoAudio,
	decoded: TDecodedAudio,
	offsetSeconds: number,
	part: { from: number; to: number } = { from: 0, to: Infinity }
): void {
	const sourceLeft = decoded.channels[0];
	if (sourceLeft == null) return;
	const sourceRight = decoded.channels[1] ?? sourceLeft;
	const ratio = decoded.sampleRate / target.sampleRate;
	const offset = Math.round(offsetSeconds * target.sampleRate);
	const sourceLength = sourceLeft.length;
	const partStart = Math.round((offsetSeconds + part.from) * target.sampleRate);
	const partEnd = Number.isFinite(part.to) ? Math.round((offsetSeconds + part.to) * target.sampleRate) : Infinity;
	const start = Math.max(0, offset, partStart);
	const end = Math.min(target.left.length, offset + Math.ceil(sourceLength / ratio), partEnd);
	// A trimmed edge cuts mid-sound, so it comes in and goes out over a few milliseconds instead of clicking
	const fade = Math.max(1, Math.round(TRIM_FADE * target.sampleRate));
	const fadesIn = part.from > 0;
	const fadesOut = Number.isFinite(partEnd);
	for (let index = start; index < end; index++) {
		const position = (index - offset) * ratio;
		const base = Math.floor(position);
		if (base >= sourceLength) break;
		const fraction = position - base;
		const nextIndex = Math.min(base + 1, sourceLength - 1);
		const gain = Math.min(1, fadesIn ? (index - partStart) / fade : 1, fadesOut ? (partEnd - index) / fade : 1);
		target.left[index] =
			(target.left[index] ?? 0) +
			((sourceLeft[base] ?? 0) * (1 - fraction) + (sourceLeft[nextIndex] ?? 0) * fraction) * gain;
		target.right[index] =
			(target.right[index] ?? 0) +
			((sourceRight[base] ?? 0) * (1 - fraction) + (sourceRight[nextIndex] ?? 0) * fraction) * gain;
	}
}

// Seconds a trimmed recording fades in and out over at its edges
const TRIM_FADE = 0.005;

export interface TDecodedAudio {
	sampleRate: number;
	channels: Float32Array[];
}
