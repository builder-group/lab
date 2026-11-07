import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { UNFOLD, unfoldOf, unfoldOnOpening } from './unfolding';

function project(overrides: Partial<Record<'parts' | 'placements' | 'runs' | 'joints' | 'frames' | 'notes', object>> = {}): TCore.Project {
	return { parts: {}, placements: {}, runs: {}, joints: {}, frames: {}, notes: {}, ...overrides } as unknown as TCore.Project;
}

function analysis(statuses: TCore.NetworkStatus[]): TCore.Analysis {
	return { flows: { networks: statuses.map((status) => ({ status })) } } as unknown as TCore.Analysis;
}

describe('unfoldOf', () => {
	it('should say what a project has reached', () => {
		expect(unfoldOf(project(), null)).toBe(UNFOLD.empty);
		expect(unfoldOf(project({ placements: { a: {} } }), null)).toBe(UNFOLD.part);
		expect(unfoldOf(project({ parts: { a: {} } }), null)).toBe(UNFOLD.part);
		expect(unfoldOf(project({ placements: { a: {} }, runs: { r: {} } }), analysis(['no-supply']))).toBe(UNFOLD.connection);
		expect(unfoldOf(project({ placements: { a: {} }, joints: { j: {} } }), null)).toBe(UNFOLD.connection);
		expect(unfoldOf(project({ placements: { a: {} }, runs: { r: {} } }), analysis(['no-supply', 'solved']))).toBe(UNFOLD.powered);
	});
});

describe('unfoldOnOpening', () => {
	it('should show everything for a project with something in it, whatever that is', () => {
		expect(unfoldOnOpening(project())).toBe(UNFOLD.empty);
		expect(unfoldOnOpening(project({ notes: { n: {} } }))).toBe(UNFOLD.powered);
		expect(unfoldOnOpening(project({ placements: { a: {} } }))).toBe(UNFOLD.powered);
	});
});
