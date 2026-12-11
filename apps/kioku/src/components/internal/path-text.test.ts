import { describe, expect, it } from 'vitest';
import { abbreviateHome, truncateMiddle } from './path-text';

// A text fits in `width` characters
const within =
	(width: number) =>
	(shown: string): boolean =>
		shown.length <= width;

describe('abbreviateHome function', () => {
	it('should write the home folder as ~, as Finder does', () => {
		expect(abbreviateHome('/Users/sam/Documents/Notes')).toBe('~/Documents/Notes');
		expect(abbreviateHome('/Users/sam')).toBe('~');
		expect(abbreviateHome('/home/sam/notes')).toBe('~/notes');
	});

	it('should leave a path outside a home folder as it is', () => {
		expect(abbreviateHome('/Volumes/Disk/Notes')).toBe('/Volumes/Disk/Notes');
		expect(abbreviateHome('/Users')).toBe('/Users');
		expect(abbreviateHome('Notes/Garden.md')).toBe('Notes/Garden.md');
	});
});

describe('truncateMiddle function', () => {
	it('should show a text that fits whole', () => {
		expect(truncateMiddle('~/Notes', within(20))).toBe('~/Notes');
	});

	it('should cut the folders first, keeping the last name whole', () => {
		expect(truncateMiddle('/private/var/folders/m2/kioku-e2e-swmpja', within(26))).toBe(
			'/private…/kioku-e2e-swmpja'
		);
	});

	it('should cut the name in its middle once its folders are gone, keeping its end', () => {
		expect(truncateMiddle('Notes/Selling a sailboat abroad.md', within(16))).toBe(
			'Selling …road.md'
		);
	});

	it('should show only … where nothing more fits', () => {
		expect(truncateMiddle('/Users/sam', within(1))).toBe('…');
	});
});
