import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NO_BLENDER_OBJECTS, buildTrack, checkRun, localBuildDeps } from '@/modules/building';
import type { TProject } from '@/modules/project';
import { createSimulator, type TSimulator } from '@/modules/simulation';
import { examples, loadExample } from './examples';
import { calmIssues } from './test-helpers';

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

describe('examples', () => {
	it('Christmas: every note on time, with no Problems or tips', async () => {
		const project = await loaded('christmas');
		const result = simulator.simulate(project);

		expect(result.hits).toHaveLength(115);
		expect(result.hits.every((hit) => hit.status === 'onTime')).toBe(true);
		expect(calmIssues(checkRun(project, result, NO_BLENDER_OBJECTS)).map((issue) => issue.title)).toEqual([]);
	}, 2 * MINUTES);

	it('First Notes: Build Entire Track plays every note on time, with no Problems', async () => {
		const project = await loaded('first-notes');
		const outcome = await buildTrack(project, localBuildDeps(simulator));
		const issues = calmIssues(checkRun(outcome.project, outcome.result, NO_BLENDER_OBJECTS));

		expect(outcome.attention).toEqual([]);
		expect(outcome.result.hits).toHaveLength(11);
		expect(outcome.result.hits.every((hit) => hit.status === 'onTime')).toBe(true);
		// Melody bouncing back onto a Curved Rail after a half note is a tip Build doesn't avoid yet
		expect(issues.filter((issue) => !issue.id.startsWith('return:')).map((issue) => issue.title)).toEqual([]);
	}, 3 * MINUTES);
});
