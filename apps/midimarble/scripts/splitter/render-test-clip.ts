// Renders the split test clip: the first seconds of Jingle Bells (public domain) from `examples/jingle-bells.mid` as a
// piano melody, an electric bass an octave down and a rock beat, with SpessaSynth and GeneralUser GS, mixed and encoded
// as MP3 with FFmpeg. Writes `src-tauri/tests/fixtures/jingle-bells-split.mp3` and the notes of each part beside it
// (`jingle-bells-split.json`), which `tests/split_parts.rs` checks the split against.
// From the app folder: npx tsx scripts/splitter/render-test-clip.ts
import * as toneMidi from '@tonejs/midi';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SoundBankLoader, SpessaLog, SpessaSynthProcessor, SPESSA_BUFSIZE } from 'spessasynth_core';

// Node loads the package's CommonJS build, whose exports sit on `default`
const { Midi } = (toneMidi as unknown as { default?: typeof toneMidi }).default ?? toneMidi;
const APP = new URL('../../', import.meta.url);
const OUT = new URL('src-tauri/tests/fixtures/', APP);
const SAMPLE_RATE = 44100;
// Notes starting before this are in the clip, which runs on long enough for the last one to ring
const NOTES_UNTIL = 6;
const LENGTH = 6.5;

interface TNote {
	pitch: number;
	start: number;
	end: number;
	velocity: number;
}

const midi = new Midi(readFileSync(new URL('examples/jingle-bells.mid', APP)));
const bank = SoundBankLoader.fromArrayBuffer(new Uint8Array(readFileSync(new URL('../midimarble/public/audio/general-user-gs.sf2', APP))).buffer);
SpessaLog.setLogLevel(false, false, false);

const inClip = (note: TNote): boolean => note.start < NOTES_UNTIL;
const melody = (midi.tracks[0]?.notes ?? []).map((note) => ({ pitch: note.midi, start: note.time, end: note.time + note.duration, velocity: 100 })).filter(inClip);
const bass = (midi.tracks[1]?.notes ?? []).map((note) => ({ pitch: note.midi - 12, start: note.time, end: note.time + note.duration, velocity: 110 })).filter(inClip);
// Rock beat at 120 BPM: kick on 1 and 3, snare on 2 and 4, closed hi-hat on eighths
const drums: TNote[] = [];
for (let time = 0; time < NOTES_UNTIL - 0.01; time += 0.25) {
	const beat = Math.round(time / 0.5);
	const isOnBeat = Math.abs(time - beat * 0.5) < 1e-6;
	drums.push({ pitch: 42, start: time, end: time + 0.1, velocity: 70 });
	if (isOnBeat && beat % 2 === 0) drums.push({ pitch: 36, start: time, end: time + 0.2, velocity: 120 });
	if (isOnBeat && beat % 2 === 1) drums.push({ pitch: 38, start: time, end: time + 0.2, velocity: 110 });
}

function render(notes: TNote[], program: number, isDrums: boolean): [Float32Array, Float32Array] {
	const length = Math.ceil(LENGTH * SAMPLE_RATE);
	const left = new Float32Array(length);
	const right = new Float32Array(length);
	const synth = new SpessaSynthProcessor(SAMPLE_RATE, { eventsEnabled: false, effectsEnabled: true });
	synth.soundBankManager.addSoundBank(bank, 'gs');
	const channel = isDrums ? 9 : 0;
	while (synth.midiChannels.length <= channel) synth.createMIDIChannel();
	synth.midiChannels[channel]?.setDrums(isDrums);
	synth.programChange(channel, program);
	const events = notes
		.flatMap((note) => [
			{ at: Math.round(note.start * SAMPLE_RATE), isOn: true, note },
			{ at: Math.min(length - 1, Math.round(note.end * SAMPLE_RATE)), isOn: false, note }
		])
		.sort((a, b) => a.at - b.at || Number(a.isOn) - Number(b.isOn));
	let cursor = 0;
	let next = 0;
	while (cursor < length) {
		while (next < events.length && (events[next]?.at ?? length) <= cursor) {
			const event = events[next++];
			if (event == null) break;
			if (event.isOn) synth.noteOn(channel, event.note.pitch, event.note.velocity);
			else synth.noteOff(channel, event.note.pitch);
		}
		const until = events[next]?.at ?? length;
		const count = Math.min(SPESSA_BUFSIZE, length - cursor, Math.max(1, until - cursor));
		synth.process(left, right, cursor, count);
		cursor += count;
	}
	return [left, right];
}

const parts = [render(melody, 0, false), render(bass, 33, false), render(drums, 0, true)];
const length = parts[0]?.[0].length ?? 0;
const mix = [new Float32Array(length), new Float32Array(length)];
let peak = 0;
for (const part of parts) {
	for (const [channel, samples] of mix.entries()) {
		for (let index = 0; index < length; index++) {
			const value = (samples[index] ?? 0) + (part[channel]?.[index] ?? 0);
			samples[index] = value;
			peak = Math.max(peak, Math.abs(value));
		}
	}
}
const gain = peak > 0.9 ? 0.9 / peak : 1;
const wav = Buffer.alloc(44 + length * 4);
wav.write('RIFF', 0);
wav.writeUInt32LE(36 + length * 4, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(2, 22);
wav.writeUInt32LE(SAMPLE_RATE, 24);
wav.writeUInt32LE(SAMPLE_RATE * 4, 28);
wav.writeUInt16LE(4, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(length * 4, 40);
for (let index = 0; index < length; index++) {
	for (const [channel, samples] of mix.entries()) {
		const value = Math.max(-1, Math.min(1, (samples[index] ?? 0) * gain));
		wav.writeInt16LE(Math.round(value * 32767), 44 + index * 4 + channel * 2);
	}
}
const work = mkdtempSync(join(tmpdir(), 'mm-clip-'));
try {
	writeFileSync(join(work, 'mix.wav'), wav);
	execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', join(work, 'mix.wav'), '-codec:a', 'libmp3lame', '-b:a', '128k', new URL('jingle-bells-split.mp3', OUT).pathname]);
} finally {
	rmSync(work, { recursive: true, force: true });
}
const round = (seconds: number): number => Math.round(seconds * 10000) / 10000;
const notes = (list: TNote[]): { pitch: number; start: number }[] => list.map((note) => ({ pitch: note.pitch, start: round(note.start) }));
writeFileSync(new URL('jingle-bells-split.json', OUT), `${JSON.stringify({ seconds: LENGTH, melody: notes(melody), bass: notes(bass), drums: [...new Set(drums.map((note) => round(note.start)))] }, null, '\t')}\n`);
console.log(`melody ${melody.length}, bass ${bass.length}, drum hits ${new Set(drums.map((note) => note.start)).size}, gain ${gain.toFixed(3)}`);
