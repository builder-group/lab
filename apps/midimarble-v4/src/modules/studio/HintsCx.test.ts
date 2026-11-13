import { describe, expect, it } from 'vitest';
import { stepHints, type THintFacts, type THintState } from './HintsCx';

const empty: THintState = { open: null, seen: [] };

function facts(overrides: Partial<THintFacts> = {}): THintFacts {
	return { hasSong: true, hasRecordingToSplit: false, hasParts: false, hasHits: true, workspace: 'track', editCount: 0, isAllOnTime: false, ...overrides };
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

	it('should point a fresh recording to Split into Parts once and close it when the song is split', () => {
		// Act
		const fresh = facts({ hasHits: false, hasRecordingToSplit: true });
		const opened = stepHints(empty, fresh);
		const stillOpen = stepHints(opened, fresh);
		const split = stepHints(opened, facts({ hasHits: false, hasParts: true }));

		// Assert
		expect(opened.open).toBe('split');
		expect(stillOpen.open).toBe('split');
		expect(split.open).toBeNull();
		expect(split.seen).toContain('split');
		// A split song's next step is handing notes over, not tapping
		expect(stepHints(split, facts({ hasHits: false, hasParts: true })).open).toBeNull();
	});

	it('should not point to splitting again once seen, and leave it once notes are on a marble', () => {
		const fresh = facts({ hasHits: false, hasRecordingToSplit: true });
		// Seen in an earlier session: the tap hint comes instead, and goes once the song is split
		const tapping = stepHints({ open: null, seen: ['split'] }, fresh);
		expect(tapping.open).toBe('tap');
		expect(stepHints(tapping, facts({ hasHits: false, hasParts: true })).open).toBeNull();
		const tapped = stepHints(stepHints(empty, fresh), facts({ hasRecordingToSplit: true, editCount: 1 }));
		expect(tapped.open).toBeNull();
		expect(tapped.seen).toContain('split');
	});

	it('should not open hints in Film', () => {
		expect(stepHints(empty, facts({ workspace: 'film', hasHits: false })).open).toBeNull();
	});
});
