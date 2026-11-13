import { describe, expect, it } from 'vitest';
import { createMarble, type TSong } from '@/modules/project';
import { songPhrases } from './mcp-state';

describe('songPhrases function', () => {
	it("should give 4-bar phrases from the song's start, with the marbles' notes in each", () => {
		// Prepare: Jingle Bells' opening at 120 BPM in 4/4, bars of 2 s from 0.5 s, a note played a touch early
		const song: TSong = { id: 'song', name: 'Jingle Bells', kind: 'midi', path: 'audio/jingle.mid', start: 0.5, tempo: { bpm: 120, beatsPerBar: 4 }, backing: [{ id: 'b1', time: 10 }] };
		const times = [0.5, 1, 1.5, 2.5, 3, 3.5, 4.5, 5, 5.5, 6.25, 6.5, 8.48, 9];
		const marble = { ...createMarble(0, { x: 0, y: 0 }), hits: [...times.map((time, index) => ({ id: `hit${index}`, time, songId: 'song' })), { id: 'own', time: 2 }] };

		// Act
		const answer = songPhrases({ marbles: [marble] }, song);

		// Assert
		expect(answer).toEqual({ barSeconds: 2, phrases: [{ from: 0.5, to: 8.5, notes: 11 }, { from: 8.5, to: 16.5, notes: 2 }] });
		expect(songPhrases({ marbles: [marble] }, { ...song, tempo: undefined })).toEqual({});
	});
});
