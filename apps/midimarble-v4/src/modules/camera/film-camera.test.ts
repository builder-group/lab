import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMarble, createProject, type TProject } from '@/modules/project';
import { createSimulator, type TSimulator } from '@/modules/simulation';
import { FilmCameraCache } from './film-camera';

let simulator: TSimulator;
beforeAll(async () => {
	simulator = await createSimulator();
});
afterAll(() => simulator.dispose());

function released(x: number): TProject {
	const marble = createMarble(0, { x, y: 0.6 }, 'marble');
	return { ...createProject({ title: 'Camera' }), marbles: [{ ...marble, hits: [{ id: 'hit-0', time: 0.5 }] }], length: 1 };
}

describe('FilmCameraCache class', () => {
	it('should follow each run of a drag, though every preview carries the same revision', () => {
		const project = released(0);
		const cache = new FilmCameraCache();
		const first = { ...simulator.simulate(project), revision: -1 };
		const second = { ...simulator.simulate(released(0.3)), revision: -1 };

		const before = cache.at(project, first, null);

		expect(cache.at(project, first, null)).toBe(before);
		expect(cache.at(project, second, null)).not.toBe(before);
	});
});
