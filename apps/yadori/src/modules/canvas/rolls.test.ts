import { describe, expect, it } from 'vitest';
import { growsRoll, rollOut, type TRoll } from './rolls';

function roll(overrides: Partial<TRoll>): TRoll {
	return { materialId: 'cable', name: 'Cable', shortName: 'Cable', definition: null, look: { color: '', tint: '', pattern: 'solid', stripes: [] }, lengths: [5, 10, 25], rollLength: 5, left: 0.1, demands: [4.9], used: 0, rollCount: 1, isEstimate: false, ...overrides };
}

describe('rollOut', () => {
	it('should say when drawing runs a roll out and moves up to the next size', () => {
		const out = rollOut(roll({}), 5);
		expect(growsRoll(roll({}), out)).toBe(true);
		expect(out.opensNewRoll).toBe(false);
		expect(out.rollLength).toBe(10);
	});

	it('should say nothing while the roll that is on still holds it', () => {
		const out = rollOut(roll({ left: 3, demands: [2] }), 1);
		expect(growsRoll(roll({}), out)).toBe(false);
		expect(out.rollLength).toBe(5);
	});

	it('should open a new roll rather than grow one, when no size holds it all', () => {
		const big = roll({ rollLength: 25, left: 1, demands: [24] });
		const out = rollOut(big, 5);
		expect(out.opensNewRoll).toBe(true);
		expect(growsRoll(big, out)).toBe(false);
	});
});
