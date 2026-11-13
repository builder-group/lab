import { describe, expect, it } from 'vitest';
import { createImportCommands, type TMidiFile } from '@/modules/music';
import { applyProjectCommands, backingOf, createMarble, createProject, type THit, type TProject, type TSong } from '@/modules/project';
import { importDefaults, previewMidiImport, type TMidiImport } from './SourcesCx';
import type { StudioCx } from './StudioCx';
import { suggestedHitChoices, suggestedHits } from './suggested-hits';

const FIRST: TSong = { id: 'first', kind: 'midi', path: 'a.mid', name: 'a.mid', start: 1, backing: [{ id: 'kept', time: 2, pitch: 40 }] };
const note = (time: number) => ({ time, pitch: 60, velocity: 0.8, duration: 0.2, trackId: 'melody' });

function project(songs: TSong[], hits: THit[] = []): TProject {
	return { ...createProject({ title: 'Songs' }), songs, marbles: [{ ...createMarble(0, { x: 0, y: 0 }, 'melody'), hits }] };
}

function midiImport(start?: number): TMidiImport {
	const midi = { tracks: [{ id: 'melody', name: 'Melody', program: 9, isDrums: false, notes: [note(2), note(3)] }] } as unknown as TMidiFile;
	return { file: { name: 'b.mid', path: 'b.mid' }, midi, trackIds: ['melody'], options: { strategy: 'split', maxMarbles: 1 }, ...(start != null ? { start } : {}) };
}

function studio(from: TProject, onsets: Record<string, number[]>): StudioCx {
	const $analysis = { get: () => Object.fromEntries(Object.entries(onsets).map(([id, list]) => [id, { onsets: list }])) };
	return { project: from, sources: { $analysis } } as unknown as StudioCx;
}

describe('adding a second song', () => {
	it('should start its first note where it is asked, by default so its marble is released at 0', () => {
		expect(previewMidiImport(midiImport()).marbles[0]?.map((item) => item.time)).toEqual([0.5, 1.5]);
		expect(previewMidiImport(midiImport(8)).marbles[0]?.map((item) => item.time)).toEqual([8, 9]);
	});

	it("should release the marble 0.5 s before its own first note, as a part given a marble is, when another part starts first", () => {
		const midi = { tracks: [{ id: 'pad', name: 'Pad', program: 0, isDrums: false, notes: [note(0)] }, { id: 'melody', name: 'Melody', program: 9, isDrums: false, notes: [note(0.8), note(1.3)] }] } as unknown as TMidiFile;
		const preview = previewMidiImport({ file: { name: 'c.mid', path: 'c.mid' }, midi, trackIds: ['melody'], options: { strategy: 'split', maxMarbles: 1 } });
		const empty = createProject({ title: 'Empty' });

		const [isOk, error, next] = applyProjectCommands(empty, createImportCommands(empty, { marbles: preview.marbles, backing: preview.backing }));
		if (!isOk) throw error;

		expect(next.marbles[0]?.hits[0]?.time).toBe(1.3);
		expect(next.marbles[0]?.start.time).toBe(0.8);
	});

	it('should leave the first song, its Backing and the marbles alone, and tie the new hits to the new song', () => {
		const from = project([FIRST], [{ id: 'old', time: 1, pitch: 60, songId: 'first' }]);
		const second: TSong = { id: 'second', kind: 'midi', path: 'b.mid', name: 'b.mid', start: 8, backing: [] };

		const [isOk, error, next] = applyProjectCommands(from, createImportCommands(from, { marbles: [[note(8), note(9)]], source: second, keepsBacking: true }));
		if (!isOk) throw error;

		expect(next.songs.map((song) => song.id)).toEqual(['first', 'second']);
		expect(backingOf(next).map((hit) => hit.id)).toEqual(['kept']);
		expect(next.marbles.map((marble) => marble.hits.map((hit) => hit.songId))).toEqual([['first'], ['second', 'second']]);
	});

	it("should keep another song's Backing when the marbles have no hits yet", () => {
		const from = project([FIRST]);
		const second: TSong = { id: 'second', kind: 'midi', path: 'b.mid', name: 'b.mid', start: 8, backing: [] };

		const [isOk, error, next] = applyProjectCommands(from, createImportCommands(from, { marbles: [[note(8)]], source: second, keepsBacking: true }));
		if (!isOk) throw error;

		expect(backingOf(next).map((hit) => hit.id)).toEqual(['kept']);
	});
});

describe('suggestedHits function with several recordings', () => {
	const a: TSong = { id: 'a', kind: 'audio', path: 'a.wav', name: 'a.wav', start: 1, backing: [] };
	const b: TSong = { id: 'b', kind: 'audio', path: 'b.wav', name: 'b.wav', start: 10, backing: [] };

	it("should tie each suggestion to the recording it came from, at that recording's start", () => {
		const marble = project([a, b]).marbles[0];
		if (marble == null) throw new Error('No marble');

		expect(suggestedHits(studio(project([a, b]), { a: [0.5], b: [0.5] }), marble)).toEqual([
			{ time: 1.5, songId: 'a' },
			{ time: 10.5, songId: 'b' }
		]);
	});

	it('should offer one choice per recording, naming it once there are several', () => {
		const several = project([a, b]);
		const one = project([a]);
		const marble = several.marbles[0];
		if (marble == null) throw new Error('No marble');

		expect(suggestedHitChoices(studio(several, { a: [0.5], b: [0.5, 1] }), marble).map((choice) => choice.label)).toEqual(['Add 1 Suggested Note from a.wav', 'Add 2 Suggested Notes from b.wav']);
		expect(suggestedHitChoices(studio(one, { a: [0.5] }), marble).map((choice) => choice.label)).toEqual(['Add 1 Suggested Note']);
	});
});

describe('importDefaults', () => {
	it('opens with one marble for the melody, the highest melodic track, and the rest as Backing', () => {
		const low = (time: number) => ({ ...note(time), pitch: 40, trackId: 'bass' });
		const midi = {
			tracks: [
				{ id: 'bass', name: 'Bass', program: 33, isDrums: false, notes: [low(2), low(3)] },
				{ id: 'melody', name: 'Melody', program: 9, isDrums: false, notes: [note(2), note(3)] },
				{ id: 'drums', name: 'Drums', program: 0, isDrums: true, notes: [{ ...note(2), pitch: 90 }] }
			]
		} as unknown as TMidiFile;
		const defaults = importDefaults(midi);
		expect(defaults).toEqual({ trackIds: ['melody'], options: { strategy: 'split', maxMarbles: 1 } });
		const preview = previewMidiImport({ file: { name: 'b.mid', path: 'b.mid' }, midi, ...defaults });
		expect(preview.marbles).toHaveLength(1);
		expect(preview.backing.map((item) => item.pitch)).toEqual([40, 40]);
	});
});
