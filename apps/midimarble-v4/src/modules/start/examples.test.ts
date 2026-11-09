import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { host } from '@/environment';
import { NO_BLENDER_OBJECTS, checkRun } from '@/modules/building';
import { createSimulator, type TSimulator } from '@/modules/simulation';
import { copyExampleFiles, examples, loadExample, type TExample } from './examples';

function example(id: string): TExample {
	const found = examples.find((item) => item.id === id);
	if (found == null) throw new Error(`${id} is not an example`);
	return found;
}

let simulator: TSimulator;

beforeAll(async () => {
	simulator = await createSimulator();
});
afterAll(() => simulator.dispose());

describe('examples', () => {
	it('should list the playgrounds, then the show-off', () => {
		expect(examples.map((item) => item.title)).toEqual(['First Notes', 'Zigzag', 'A Rest', 'Two Marbles', 'From a Recording', 'Christmas']);
	});

	it('should open the playgrounds on Pegboard, as a new project, and Two Marbles on Studio, the example that teaches the look', async () => {
		const bases: Record<string, string> = {};
		for (const item of examples) {
			const [isLoadedOk, loadedErr, loaded] = await loadExample(item);
			if (!isLoadedOk) throw loadedErr;
			bases[item.id] = loaded.project.film.theme.base;
		}
		expect(bases).toEqual({ 'first-notes': 'pegboard', zigzag: 'pegboard', rest: 'pegboard', 'two-marbles': 'studio', recording: 'pegboard', christmas: 'studio' });
		expect(example('two-marbles').detail).toContain('Theme');
	});

	// Christmas is a whole song, so its run is checked in examples.e2e.test.ts
	it.each(['zigzag', 'rest', 'two-marbles'])('%s should open built, every note on time, with no Problems or tips', async (id) => {
		const [isLoadedOk, loadedErr, loaded] = await loadExample(example(id));
		if (!isLoadedOk) throw loadedErr;
		const result = simulator.simulate(loaded.project);

		expect(result.hits.length).toBeGreaterThan(0);
		expect(result.hits.every((hit) => hit.status === 'onTime')).toBe(true);
		expect(checkRun(loaded.project, result, NO_BLENDER_OBJECTS).issues).toEqual([]);
	});

	it('should open First Notes with its song and nothing built, every note still open', async () => {
		const [isLoadedOk, loadedErr, loaded] = await loadExample(example('first-notes'));
		if (!isLoadedOk) throw loadedErr;
		const result = simulator.simulate(loaded.project);
		const preflight = checkRun(loaded.project, result, NO_BLENDER_OBJECTS);

		expect(loaded.project.track.pieces).toEqual([]);
		expect(result.hits.every((hit) => hit.status === 'open')).toBe(true);
		// The open notes are what the bar offers to build, the one issue a song with nothing built has
		expect(preflight.issues.map((issue) => issue.kind)).toEqual(['open']);
	});

	it('should open From a Recording with its recording and a marble, before any note', async () => {
		const [isLoadedOk, loadedErr, loaded] = await loadExample(example('recording'));
		if (!isLoadedOk) throw loadedErr;

		expect(loaded.project.songs.map((song) => song.kind)).toEqual(['audio']);
		expect(loaded.project.marbles.map((marble) => marble.hits.length)).toEqual([0]);
		expect(checkRun(loaded.project, simulator.simulate(loaded.project), NO_BLENDER_OBJECTS).issues).toEqual([]);
	});
});

describe('loadExample function', () => {
	it('should give the copy a fresh id and the example title', async () => {
		const [isLoadedOk, , first] = await loadExample(example('zigzag'));
		const [, , second] = await loadExample(example('zigzag'));

		expect(isLoadedOk).toBe(true);
		expect(first?.project.id).not.toBe(second?.project.id);
		expect(first?.project.title).toBe('Zigzag');
		expect(first?.files).toEqual([]);
	});

	it('should list the song file each song of the example points at', async () => {
		const [isAudioOk, , recording] = await loadExample(example('recording'));

		expect(isAudioOk).toBe(true);
		expect(recording?.files).toEqual([{ path: 'audio/tap-along.wav', url: expect.stringContaining('tap-along.wav') }]);
		expect(recording?.project.songs[0]?.path).toBe('audio/tap-along.wav');
	});
});

describe('copyExampleFiles function', () => {
	it('should copy the song files into the package, where the song resolves', async () => {
		// Prepare
		const [, , loaded] = await loadExample(example('recording'));
		if (loaded == null) throw new Error('From a Recording did not load');
		const packagePath = '/browser/Copy Test.marble';
		expect(host.sourceUrl(packagePath, 'audio/tap-along.wav')).toBeNull();

		// Act
		const [isCopiedOk] = await copyExampleFiles(packagePath, loaded.files);

		// Assert
		expect(isCopiedOk).toBe(true);
		expect(host.sourceUrl(packagePath, 'audio/tap-along.wav')).toBe(loaded.files[0]?.url);
	});
});
