import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { nextStep } from './next-step';

function project(placements: number, runs: (string | null)[] = []): TCore.Project {
	return {
		placements: Object.fromEntries(Array.from({ length: placements }, (_, index) => [`p${String(index)}`, {}])),
		runs: Object.fromEntries(runs.map((materialId, index) => [`r${String(index)}`, { materialId }])),
		joints: {}
	} as unknown as TCore.Project;
}

describe('nextStep', () => {
	it('should say nothing on an empty canvas, which has its own hint', () => {
		expect(nextStep(project(0), 0, false)).toBeNull();
	});

	it('should follow the project and go once each step is done', () => {
		expect(nextStep(project(1), 0, false)).toBe('add-another');
		expect(nextStep(project(2), 0, false)).toBe('connect');
		expect(nextStep(project(2, [null]), 3, false)).toBe('choose-material');
		expect(nextStep(project(2, ['cable']), 3, false)).toBe('see-checks');
		expect(nextStep(project(2, ['cable']), 3, true)).toBeNull();
		expect(nextStep(project(2, ['cable']), 0, false)).toBeNull();
	});

	it('should say nothing on a real project', () => {
		expect(nextStep(project(40), 3, false)).toBeNull();
	});
});
