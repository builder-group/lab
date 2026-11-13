import { describe, expect, it } from 'vitest';
import { summaryWords } from './hit-summary';

// Two tiers, Problems and tips, like Xcode's errors and warnings (owner, 8 Nov): notes that need attention and other
// problems are one count, where "2 need attention · 1 other problem" was three tiers for one question
describe('summaryWords function', () => {
	it('should count built notes, so notes still to build never read as failures', () => {
		expect(summaryWords({ hitProblems: 0, otherProblems: 0, onTime: 11, total: 51 }, 11)).toBe('11 built · all on time');
		// Never "all on time" beside a problem
		expect(summaryWords({ hitProblems: 0, otherProblems: 1, onTime: 16, total: 51 }, 16)).toBe('16 of 16 on time · 1 problem');
	});

	it('should count every Problem as one, whether it is about a note or not', () => {
		expect(summaryWords({ hitProblems: 2, otherProblems: 1, onTime: 9, total: 51 }, 11)).toBe('9 of 11 on time · 3 problems');
	});

	it('should count tips last, so a tip the bar and Layers show is never missing from the summary', () => {
		expect(summaryWords({ hitProblems: 0, otherProblems: 0, onTime: 11, total: 51 }, 11, 1)).toBe('11 built · all on time · 1 tip');
		expect(summaryWords({ hitProblems: 0, otherProblems: 1, onTime: 16, total: 51 }, 16, 2)).toBe('16 of 16 on time · 1 problem · 2 tips');
	});

	it('should say nothing is built yet on a new track', () => {
		expect(summaryWords({ hitProblems: 0, otherProblems: 0, onTime: 0, total: 51 }, 0)).toBe('Nothing built yet');
		expect(summaryWords({ hitProblems: 0, otherProblems: 2, onTime: 0, total: 0 }, 0)).toBe('2 problems');
	});
});
