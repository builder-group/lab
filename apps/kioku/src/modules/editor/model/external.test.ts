import { describe, expect, it } from 'vitest';
import { planExternal, type TOursBlock } from './external';

/** The editor's blocks as the base's, untouched, with `changed` holding the indexes the person typed into */
function ours(count: number, changed: number[] = []): TOursBlock[] {
	return Array.from({ length: count }, (_, i) => ({ base: i, isChanged: changed.includes(i) }));
}

describe('planExternal function', () => {
	it('should replace only the block the new text changed and keep the rest', () => {
		// Act
		const plan = planExternal(['A', 'B', 'C'], ['A', 'B2', 'C'], ours(3));

		// Assert
		expect(plan.replace).toEqual([{ from: 1, to: 2, theirs: [1, 2] }]);
		expect(plan.kept).toEqual([
			{ ours: 0, theirs: 0 },
			{ ours: 2, theirs: 2 }
		]);
		expect(plan.conflicts).toBe(0);
	});

	it('should keep a block the person typed into while the new text changed another', () => {
		// Act
		const plan = planExternal(['A', 'B', 'C'], ['A', 'B', 'C2'], ours(3, [0]));

		// Assert
		expect(plan.replace).toEqual([{ from: 2, to: 3, theirs: [2, 3] }]);
		expect(plan.kept).toContainEqual({ ours: 0, theirs: 0 });
		expect(plan.conflicts).toBe(0);
	});

	it('should keep the person’s block and count a conflict when the new text changed it too', () => {
		// Act
		const plan = planExternal(['A', 'B', 'C'], ['A', 'B2', 'C'], ours(3, [1]));

		// Assert
		expect(plan.replace).toEqual([]);
		expect(plan.conflicts).toBe(1);
	});

	it('should still change the block next to one the person changed when both changed', () => {
		// Act
		const plan = planExternal(['A', 'B', 'C'], ['A', 'B2', 'C2'], ours(3, [1]));

		// Assert
		expect(plan.replace).toEqual([{ from: 2, to: 3, theirs: [2, 3] }]);
		expect(plan.conflicts).toBe(1);
	});

	it('should add blocks the new text inserts above, before the block they stand before', () => {
		// Act
		const plan = planExternal(['A', 'B'], ['New', 'Also new', 'A', 'B'], ours(2));

		// Assert
		expect(plan.replace).toEqual([{ from: 0, to: 0, theirs: [0, 2] }]);
		expect(plan.kept).toEqual([
			{ ours: 0, theirs: 2 },
			{ ours: 1, theirs: 3 }
		]);
	});

	it('should leave out a block the person removed when the new text kept it', () => {
		// Prepare: the person removed B
		const editor = [
			{ base: 0, isChanged: false },
			{ base: 2, isChanged: false }
		];

		// Act
		const plan = planExternal(['A', 'B', 'C'], ['A', 'B', 'C', 'D'], editor);

		// Assert
		expect(plan.replace).toEqual([{ from: 2, to: 2, theirs: [3, 4] }]);
		expect(plan.conflicts).toBe(0);
	});

	it('should count a conflict when the new text changed a block the person removed', () => {
		// Act
		const plan = planExternal(
			['A', 'B', 'C'],
			['A', 'B2', 'C'],
			[
				{ base: 0, isChanged: false },
				{ base: 2, isChanged: false }
			]
		);

		// Assert
		expect(plan.replace).toEqual([]);
		expect(plan.conflicts).toBe(1);
	});

	it('should keep blocks the person added and place new ones by the base blocks around them', () => {
		// Prepare: the person added a block after A
		const editor = [
			{ base: 0, isChanged: false },
			{ base: null, isChanged: true },
			{ base: 1, isChanged: false }
		];

		// Act
		const plan = planExternal(['A', 'B'], ['A', 'B', 'C'], editor);

		// Assert
		expect(plan.replace).toEqual([{ from: 3, to: 3, theirs: [2, 3] }]);
		expect(plan.kept).toEqual([
			{ ours: 0, theirs: 0 },
			{ ours: 2, theirs: 1 }
		]);
	});

	it('should treat a block shown twice as the person’s change', () => {
		// Prepare: a copy of B, not saved yet
		const editor = [
			{ base: 0, isChanged: false },
			{ base: 1, isChanged: false },
			{ base: 1, isChanged: false }
		];

		// Act
		const plan = planExternal(['A', 'B'], ['A', 'B2'], editor);

		// Assert
		expect(plan.conflicts).toBe(1);
	});
});
