import { describe, expect, it } from 'vitest';
import { orderAfterDrop, type TRowRun } from './row-order';

function whole(titles: string[]): TRowRun {
	return { titles, isFromStart: true, isToEnd: true };
}

function window(titles: string[], isFromStart = false): TRowRun {
	return { titles, isFromStart, isToEnd: false };
}

describe('orderAfterDrop function', () => {
	it('should write a group shown whole in its new order', () => {
		expect(orderAfterDrop([], whole(['A', 'B', 'C']), ['C'], 0)).toEqual(['C', 'A', 'B']);
		expect(orderAfterDrop(['B', 'A'], whole(['B', 'A', 'C']), ['B'], 3)).toEqual(['A', 'C', 'B']);
	});

	it('should keep the titles of other groups where they are', () => {
		expect(orderAfterDrop(['X', 'A', 'Y'], whole(['A', 'B']), ['B'], 0)).toEqual([
			'X',
			'Y',
			'B',
			'A'
		]);
	});

	it('should take rows from another group into the one they land in', () => {
		expect(orderAfterDrop(['X', 'A'], whole(['A', 'B']), ['X'], 1)).toEqual(['A', 'X', 'B']);
	});

	it('should move several rows together, in the order given', () => {
		expect(orderAfterDrop([], whole(['A', 'B', 'C', 'D']), ['A', 'C'], 4)).toEqual([
			'B',
			'D',
			'A',
			'C'
		]);
	});

	it('should place rows after the named row above them in a window', () => {
		expect(orderAfterDrop(['A', 'B', 'C'], window(['B', 'C', 'D']), ['D'], 1)).toEqual([
			'A',
			'B',
			'D',
			'C'
		]);
	});

	it('should name the rows between the last named row and the drop, so they stay in place', () => {
		// C and D follow the named rows by title; the drop after D names them before the moved row
		expect(orderAfterDrop(['A', 'B'], window(['B', 'C', 'D', 'E', 'F']), ['F'], 3)).toEqual([
			'A',
			'B',
			'C',
			'D',
			'F'
		]);
	});

	it('should place rows before the named row below them at a window’s top', () => {
		expect(orderAfterDrop(['A', 'B', 'C'], window(['B', 'C']), ['X'], 0)).toEqual([
			'A',
			'X',
			'B',
			'C'
		]);
	});

	it('should name the rows above the drop from the group’s first row when none is named', () => {
		expect(orderAfterDrop([], window(['A', 'B', 'C', 'D'], true), ['D'], 1)).toEqual(['A', 'D']);
		expect(orderAfterDrop(['X'], window(['A', 'B'], true), ['B'], 0)).toEqual(['X', 'B']);
	});

	it('should not place rows a window can’t, deep among rows the order doesn’t name', () => {
		expect(orderAfterDrop([], window(['M', 'N', 'O']), ['O'], 1)).toBeNull();
		expect(orderAfterDrop(['A'], window(['M', 'N', 'O']), ['O'], 1)).toBeNull();
	});

	it('should add a new row at a group’s end as a drop there', () => {
		expect(orderAfterDrop(['A'], whole(['A', 'B', 'New']), ['New'], 3)).toEqual(['A', 'B', 'New']);
		expect(orderAfterDrop(['A', 'B'], window(['A', 'B', 'C']), ['New'], 3)).toEqual([
			'A',
			'B',
			'C',
			'New'
		]);
	});
});
