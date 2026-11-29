import { describe, expect, it } from 'vitest';
import { readFavorites, withFavorite } from './favorites';

const SETTINGS = `# Synced with the team's settings
theme: dark # by hand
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

	it('should refuse to rewrite a file that does not parse', () => {
		expect(() => withFavorite('theme: [unclosed', 'A.md', true)).toThrow(/syntax error/);
		expect(readFavorites('theme: [unclosed')).toEqual([]);
	});
});
