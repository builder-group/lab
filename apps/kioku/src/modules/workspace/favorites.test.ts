import { describe, expect, it } from 'vitest';
import { readFavorites, withFavorite, withFavoritesRenamed, withJournal } from './favorites';

const SETTINGS = `# Today opens pages in this database
journal:
  daily: Daily # by date
`;

describe('favorites', () => {
	it('should add favourites after the other settings, keeping their comments', () => {
		const once = withFavorite(SETTINGS, 'LifeOS.md', true);
		const twice = withFavorite(once, 'Projects', true);
		expect(twice).toBe(`${SETTINGS}favorites:\n  - LifeOS.md\n  - Projects\n`);
		expect(readFavorites(twice)).toEqual(['LifeOS.md', 'Projects']);
	});

	it('should start a file that is empty or missing', () => {
		expect(withFavorite('', 'Ideas.md', true)).toBe('favorites:\n  - Ideas.md\n');
	});

	it('should remove a favourite, and the key with the last one', () => {
		const text = withFavorite(withFavorite(SETTINGS, 'A.md', true), 'B.md', true);
		expect(readFavorites(withFavorite(text, 'A.md', false))).toEqual(['B.md']);
		expect(withFavorite(withFavorite(text, 'A.md', false), 'B.md', false)).toBe(SETTINGS);
	});

	it('should leave a file without settings empty, keeping its comments', () => {
		expect(withFavorite('favorites:\n  - A.md\n', 'A.md', false)).toBe('');
		expect(withFavorite('# Starred pages\nfavorites:\n  - A.md\n', 'A.md', false)).toBe(
			'# Starred pages\n'
		);
	});

	it('should follow a renamed page and the pages inside a moved folder', () => {
		const text = 'favorites:\n  - Trips.md\n  - Trips/Lisbon.md\n  - Other.md\n';
		expect(readFavorites(withFavoritesRenamed(text, 'Trips.md', 'Travel.md'))).toEqual([
			'Travel.md',
			'Trips/Lisbon.md',
			'Other.md'
		]);
		expect(readFavorites(withFavoritesRenamed(text, 'Trips', 'Travel'))).toEqual([
			'Trips.md',
			'Travel/Lisbon.md',
			'Other.md'
		]);
		expect(withFavoritesRenamed(text, 'Nope.md', 'Yes.md')).toBe(text);
	});

	it('should set the daily journal, keeping the other settings', () => {
		expect(withJournal('', 'daily', 'Journal')).toBe('journal:\n  daily: Journal\n');
		const text = withFavorite('', 'A.md', true);
		expect(withJournal(text, 'daily', 'Daily')).toBe(`${text}journal:\n  daily: Daily\n`);
		expect(withJournal(SETTINGS, 'daily', 'Days')).toBe(
			'# Today opens pages in this database\njournal:\n  daily: Days # by date\n'
		);
	});

	it('should refuse to rewrite a file that does not parse', () => {
		expect(() => withFavorite('journal: [unclosed', 'A.md', true)).toThrow(/syntax error/);
		expect(readFavorites('journal: [unclosed')).toEqual([]);
	});
});
