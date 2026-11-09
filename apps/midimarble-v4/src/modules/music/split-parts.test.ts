import { describe, expect, it } from 'vitest';
import { MIN_HIT_GAP } from './marble-proposal';
import { namedParts, parseSplitProgress, parseSplitResult, partCountWords, splitDoneNotice, splitFailureKind, splitFailureWords, splitFraction, splitPartDefaults, splitPartMarbles, splitProgressWords, type TSplitPart, type TSplitResult } from './split-parts';

function part(id: string, kind: 'melodic' | 'drums', notes: { time: number; pitch?: number }[], isSilent = false): TSplitPart {
	const name = id.charAt(0).toUpperCase() + id.slice(1);
	return { id, name, kind, audio: `${id}.wav`, levelDb: isSilent ? -60 : -6, isSilent, notes: notes.map((note) => ({ duration: 0.2, ...note })) };
}

function steady(count: number, pitch: number, every = 0.5): { time: number; pitch: number }[] {
	return Array.from({ length: count }, (_, index) => ({ time: index * every, pitch }));
}

const result: TSplitResult = {
	sourceSha256: 'a',
	modelSha256: 'b',
	duration: 10,
	seconds: 48.4,
	parts: [part('vocals', 'melodic', [], true), part('drums', 'drums', steady(20, 0, 0.25).map(({ time }) => ({ time }))), part('bass', 'melodic', steady(16, 40)), part('guitar', 'melodic', [], true), part('piano', 'melodic', steady(16, 72)), part('other', 'melodic', steady(2, 90))]
};

describe('Split into Parts', () => {
	it('should give the highest melodic part a marble, as a MIDI file’s melody, but not stray notes, silence or the drums', () => {
		// Other sits highest but holds 2 stray notes; Piano plays a real share and sits above Bass
		expect(splitPartDefaults(result.parts)).toEqual(['piano']);
		expect(splitPartDefaults([part('drums', 'drums', [{ time: 1 }]), part('vocals', 'melodic', steady(8, 80), true)])).toEqual([]);
	});

	it("should give each chosen part one marble of strikes a marble can play, in the sheet's order and from the song's start", () => {
		const close = part('bass', 'melodic', [{ time: 1, pitch: 40 }, { time: 1.05, pitch: 41 }, { time: 1.5, pitch: 40 }]);
		const { marbles, names } = splitPartMarbles([result.parts[1] as TSplitPart, close, result.parts[0] as TSplitPart], ['bass', 'drums', 'vocals'], 0.5);

		// Vocals are silent, so they get none
		expect(names).toEqual(['Drums', 'Bass']);
		expect(marbles[1]?.map((note) => note.time)).toEqual([1.5, 2]);
		for (const marble of marbles) {
			for (let index = 1; index < marble.length; index++) expect((marble[index]?.time ?? 0) - (marble[index - 1]?.time ?? 0)).toBeGreaterThanOrEqual(MIN_HIT_GAP - 1e-9);
		}
	});

	it('should read what the helper writes and refuse what it does not', () => {
		const [isOk, , parsed] = parseSplitResult(JSON.stringify(result));
		expect(isOk).toBe(true);
		expect(parsed?.parts).toHaveLength(6);
		expect(parseSplitResult('{"parts":3}')[0]).toBe(false);
		expect(parseSplitResult('not json')[0]).toBe(false);
		expect(parseSplitProgress('{"phase":"split","done":3,"total":12}')).toEqual({ phase: 'split', done: 3, total: 12 });
		expect(parseSplitProgress('{"phase":"done"}')).toBeNull();
	});

	it('should say how far it is: the download, then splitting with the notes last', () => {
		expect(splitProgressWords({ phase: 'download', received: 1e6, total: 59_965_825 }, '')).toBe('Downloading the splitter · 60 MB');
		expect(splitProgressWords({ phase: 'split', done: 6, total: 12 }, 'about 20 s left')).toBe('Splitting into parts · 42% · about 20 s left');
		expect(splitFraction({ phase: 'notes', done: 6, total: 6 })).toBe(1);
		expect(splitFraction(null)).toBe(0);
	});

	it('should say what came of it in the words of the sheet', () => {
		expect(splitDoneNotice(result)).toBe('Split into 4 parts · 0:48');
		expect(result.parts.map(partCountWords)).toEqual(['Silent', '20 beats', '16 notes', 'Silent', '16 notes', '2 notes']);
		expect(splitFailureWords('download', 'take.mp3')).toBe("Can't download the splitter. Check the internet connection, then try again.");
		expect(splitFailureWords('read', 'take.mp3')).toBe("take.mp3 couldn't be read as a recording. Choose a .wav, .mp3, .m4a or .mp4 file.");
		expect(splitFailureKind('stopped')).toBe('stopped');
		expect(splitFailureKind('anything')).toBe('split');
	});

	it('should find the parts an agent names, by name or id, and the first it names wrong', () => {
		expect(namedParts(result.parts, ['Piano', 'bass ', 'piano'])).toEqual({ ids: ['piano', 'bass'], missing: null });
		expect(namedParts(result.parts, ['Melody'])).toEqual({ ids: [], missing: 'Melody' });
	});
});
