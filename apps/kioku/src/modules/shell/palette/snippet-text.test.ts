import { describe, expect, it } from 'vitest';
import { snippetRuns } from './snippet-text';

describe('snippetRuns function', () => {
	it('should mark the words found and join blocks with a middle dot instead of running them together', () => {
		expect(snippetRuns('Pillars\n\nup to a \u0002pillar\u0003 of snake_case.', 'Page')).toEqual([
			{ text: 'Pillars · up to a ', isMatch: false },
			{ text: 'pillar', isMatch: true },
			{ text: ' of snake_case.', isMatch: false }
		]);
	});

	it('should cut a long start to its last words, so the match shows in a short line', () => {
		expect(
			snippetRuns('What to sow early in spring and when to \u0002plant\u0003 it out', 'Page')
		).toEqual([
			{ text: '…early in spring and when to ', isMatch: false },
			{ text: 'plant', isMatch: true },
			{ text: ' it out', isMatch: false }
		]);
	});

	it('should leave out a snippet that is only the title', () => {
		expect(snippetRuns('Garden \u0002plan\u0003', 'Garden plan')).toBeNull();
	});
});
