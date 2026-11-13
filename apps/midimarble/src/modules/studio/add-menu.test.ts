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
		expect(titles('layers', 'film')).toEqual(['Song…', '—', 'Decor…', 'Decor Pattern', 'Text', 'Title', 'Light', '—', 'Shot']);
		expect(titles('timeline', 'film')).toEqual(['Song…', '—', 'Title', '—', 'Shot']);
		expect(titles('menuBar')).toEqual(['Marble', ...pieces, '—', 'Decor…', 'Decor Pattern', 'Text', 'Title', 'Light', '—', 'Shot']);
	});

	// Scatter is one Layout of a Decor Pattern, so it is made where adding lives, beside Row and Zigzag (owner, 9 Nov)
	it('should list the Decor Pattern Layouts in a submenu', () => {
		const pattern = addMenu('layers', 'film').find((item) => item !== 'separator' && item.title === 'Decor Pattern');
		expect(pattern !== undefined && pattern !== 'separator' && 'submenu' in pattern ? pattern.submenu : null).toEqual([
			{ command: 'decor.row', title: 'Row' },
			{ command: 'decor.zigzag', title: 'Zigzag' },
			{ command: 'decor.scatter', title: 'Scatter' }
		]);
	});
});
