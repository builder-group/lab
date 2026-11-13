import { describe, expect, it } from 'vitest';
import { problemsInTimeOrder } from './hit-status';

describe('problemsInTimeOrder', () => {
	it('should order problems by time, a framing span by its start, and keep untimed ones last', () => {
		const problems = [
			{ id: 'framing', span: { from: 4, to: 6 }, target: null },
			{ id: 'step', target: null },
			{ id: 'blocked', time: 2, target: { time: 2 } },
			{ id: 'collision', target: { time: 3 } },
			{ id: 'song', target: null }
		];
		expect(problemsInTimeOrder(problems).map((problem) => problem.id)).toEqual(['blocked', 'collision', 'framing', 'step', 'song']);
	});
});
