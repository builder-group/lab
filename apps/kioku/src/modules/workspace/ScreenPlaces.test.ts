import { describe, expect, it } from 'vitest';
import { ScreenPlaces } from './ScreenPlaces';

/** Places with `current` in the tab, `peeked` in the peek, and `Tasks` the one database */
function placesOn(
	current: string | null,
	peeked: string | null = null,
	movedTo: Record<string, string> = {}
): ScreenPlaces {
	return new ScreenPlaces(
		() => current,
		() => peeked,
		() => new Set(['Tasks']),
		// A folder's page as Rust names it
		(folder) => `${folder}.md`,
		(path) => movedTo[path] ?? path
	);
}

describe('ScreenPlaces class', () => {
	it('should count the tab, the peek and the databases views show as on screen', () => {
		// Prepare
		const places = placesOn('Journal.md', 'Tasks/Water plants.md');

		// Act
		const stopFirst = places.showDatabase('Tasks');
		const stopSecond = places.showDatabase('Tasks');
		stopFirst();
		const isShownByOne = places.isShown('Tasks');
		stopSecond();

		// Assert
		expect(places.isShown('Journal.md')).toBe(true);
		expect(places.isShown('Tasks/Water plants.md')).toBe(true);
		expect(isShownByOne).toBe(true);
		expect(places.isShown('Tasks')).toBe(false);
		expect(places.isShown('Ideas.md')).toBe(false);
	});

	it('should count a page renamed since at its new path', () => {
		const places = placesOn('Garden plan.md', null, { 'Ideas.md': 'Garden plan.md' });

		expect(places.isShown('Ideas.md')).toBe(true);
	});

	it('should name the place that lists a page: its database for a row, else the page it is inside', () => {
		const places = placesOn(null);

		expect(places.holderOf('Tasks/Water plants.md')).toBe('Tasks');
		expect(places.holderOf('Trip/Packing.md')).toBe('Trip.md');
		expect(places.holderOf('Ideas.md')).toBeNull();
		expect(places.databaseOfRow('Trip/Packing.md')).toBeNull();
		expect(places.of(['Trip.md', null, ''])).toEqual(['Trip.md', '']);
	});
});
