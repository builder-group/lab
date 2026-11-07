import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { showsFirstConnectionHint } from './next-step';

function project(placements: number, runs = 0): TCore.Project {
	return {
		placements: Object.fromEntries(Array.from({ length: placements }, (_, index) => [`p${String(index)}`, {}])),
		runs: Object.fromEntries(Array.from({ length: runs }, (_, index) => [`r${String(index)}`, {}])),
		joints: {}
	} as unknown as TCore.Project;
}

describe('showsFirstConnectionHint', () => {
	it('should say nothing on an empty canvas, which has its own hint', () => {
		expect(showsFirstConnectionHint(project(0), false)).toBe(false);
	});

	it('should say how to connect until something is connected, and once ever', () => {
		expect(showsFirstConnectionHint(project(2), false)).toBe(true);
		expect(showsFirstConnectionHint(project(2, 1), false)).toBe(false);
		expect(showsFirstConnectionHint(project(2), true)).toBe(false);
	});

	it('should say nothing on a real project', () => {
		expect(showsFirstConnectionHint(project(40), false)).toBe(false);
	});
});
