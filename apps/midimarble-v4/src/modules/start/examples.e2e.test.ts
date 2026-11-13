import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NO_BLENDER_OBJECTS, checkRun } from '@/modules/building';
import type { TProject } from '@/modules/project';
import { createSimulator, type TSimulator } from '@/modules/simulation';
import { examples, loadExample } from './examples';

const MINUTES = 60_000;
let simulator: TSimulator;

beforeAll(async () => {
	simulator = await createSimulator();
});
afterAll(() => simulator.dispose());

async function loaded(id: string): Promise<TProject> {
	const found = examples.find((item) => item.id === id);
	if (found == null) throw new Error(`${id} is not an example`);
	const [isLoadedOk, loadedErr, example] = await loadExample(found);
	if (!isLoadedOk) throw loadedErr;
	return example.project;
}

// Every example opens finished, like Logic's demo songs: built, every note on time, nothing to fix
const NOTES: Record<string, number> = { 'first-notes': 11, zigzag: 12, rest: 10, 'two-marbles': 13, recording: 16, christmas: 115 };

describe('examples', () => {
	it('should list every example checked here', () => {
		expect(examples.map((item) => item.id).sort()).toEqual(Object.keys(NOTES).sort());
	});

	it.each(Object.entries(NOTES))('%s should open built, its %i notes on time, with no Problems or tips', async (id, count) => {
		const project = await loaded(id);
		const result = simulator.simulate(project);

		expect(result.hits).toHaveLength(count);
		expect(result.hits.every((hit) => hit.status === 'onTime')).toBe(true);
		expect(checkRun(project, result, NO_BLENDER_OBJECTS).issues.map((issue) => issue.title)).toEqual([]);
	}, 2 * MINUTES);
});
