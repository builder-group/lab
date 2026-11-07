import { describe, expect, it } from 'vitest';
import { stepHints, type THintFacts, type THintState } from './HintsCx';

const empty: THintState = { open: null, seen: [] };

function facts(overrides: Partial<THintFacts> = {}): THintFacts {
	return { hasSong: true, hasHits: true, workspace: 'track', editCount: 0, isAllOnTime: false, ...overrides };
}

describe('stepHints function', () => {
	it('should open nothing on an imported song, whose first note opens with the bar', () => {
		expect(stepHints(empty, facts()).open).toBeNull();
	});

	it('should not offer tapping without a song', () => {
		expect(stepHints(empty, facts({ hasSong: false, hasHits: false })).open).toBeNull();
	});

	it('should open the tap hint for a song without hits and close it once a marble has a hit', () => {
		// Act
		const opened = stepHints(empty, facts({ hasSong: true, hasHits: false }));
		const tapped = stepHints(opened, facts({ hasSong: true, hasHits: true, editCount: 1 }));

		// Assert
		expect(opened.open).toBe('tap');
		expect(tapped.seen).toContain('tap');
		expect(tapped.open).toBeNull();
	});

	it('should offer Film only after an edit leaves every hit on time and close it in Film', () => {
		// Act
		const untouched = stepHints(empty, facts({ isAllOnTime: true }));
		const opened = stepHints(empty, facts({ isAllOnTime: true, editCount: 2 }));
		const inFilm = stepHints(opened, facts({ isAllOnTime: true, editCount: 2, workspace: 'film' }));

		// Assert
		expect(untouched.open).toBeNull();
		expect(opened.open).toBe('film');
		expect(inFilm.open).toBeNull();
		expect(inFilm.seen).toContain('film');
	});

	it('should never open a hint again once seen', () => {
		const state: THintState = { ...empty, seen: ['film'] };
		expect(stepHints(state, facts({ isAllOnTime: true, editCount: 4 })).open).toBeNull();
	});

	it('should not open hints in Film', () => {
		expect(stepHints(empty, facts({ workspace: 'film', hasHits: false })).open).toBeNull();
	});
});
