import { describe, expect, it } from 'vitest';
import { PIECE_TYPES, pieceDefinitions } from '@/modules/simulation';
import { addMenu } from './add-menu';

const titles = (...args: Parameters<typeof addMenu>): string[] => addMenu(...args).map((item) => (item === 'separator' ? '—' : item.title));
const pieces = PIECE_TYPES.map((type) => pieceDefinitions[type].label);

describe('addMenu function', () => {
	// One Add menu like Blender's ⇧A (owner, 8 Nov): the + beside Layers now lists the pieces too, as the menu bar's Insert does
	it('should list from one source, filtered to the workspace and the place, with a separator between kinds', () => {
		expect(titles('layers', 'track')).toEqual(['Song…', '—', 'Marble', ...pieces, '—', 'Shot']);
		expect(titles('timeline', 'track')).toEqual(['Song…', '—', 'Marble', '—', 'Shot']);
		expect(titles('layers', 'film')).toEqual(['Song…', '—', 'Decor…', 'Array', 'Scatter', 'Text', 'Title', 'Light', '—', 'Shot']);
		expect(titles('timeline', 'film')).toEqual(['Song…', '—', 'Title', '—', 'Shot']);
		expect(titles('menuBar')).toEqual(['Marble', ...pieces, '—', 'Decor…', 'Array', 'Scatter', 'Text', 'Title', 'Light', '—', 'Shot']);
	});

	// Blender's words: an Array, in a Line or a Zigzag, and a Scatter, each made where adding lives (owner, 13 Nov)
	it("should list an Array's Layouts in a submenu and Scatter beside it", () => {
		const array = addMenu('layers', 'film').find((item) => item !== 'separator' && item.title === 'Array');
		expect(array !== undefined && array !== 'separator' && 'submenu' in array ? array.submenu : null).toEqual([
			{ command: 'decor.array', title: 'Line' },
			{ command: 'decor.zigzag', title: 'Zigzag' }
		]);
		expect(addMenu('layers', 'film').some((item) => item !== 'separator' && 'command' in item && item.command === 'decor.scatter')).toBe(true);
	});
});
