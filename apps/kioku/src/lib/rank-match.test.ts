import { describe, expect, it } from 'vitest';
import { rankMatch } from './rank-match';

function rank(titles: string[], query: string): string[] {
	return titles
		.flatMap((title) => {
			const found = rankMatch(title, query, { scattered: true });
			return found == null ? [] : [{ title, score: found.score }];
		})
		.sort((a, b) => b.score - a.score)
		.map((s) => s.title);
}

describe('rankMatch function', () => {
	it('should rank a prefix, then a word prefix, then a substring, then scattered letters', () => {
		const titles = [
			'Progressive overload',
			'Rapid pilot',
			'Pillars',
			'Spill notes',
			'Pilates class'
		];

		expect(rank(titles, 'pil')).toEqual(['Pillars', 'Pilates class', 'Rapid pilot', 'Spill notes']);
		expect(rank([...titles, 'Prologue'], 'prol')).toEqual(['Prologue', 'Progressive overload']);
	});

	it('should match scattered letters only when asked, for queries of 4 or more characters', () => {
		expect(rankMatch('Progressive overload', 'pil', { scattered: true })).toBeNull();
		expect(rankMatch('Progressive overload', 'prol', { scattered: true })?.positions).toEqual([
			0, 1, 2, 16
		]);
		expect(rankMatch('Progressive overload', 'prol')).toBeNull();
	});

	it('should start words after spaces, dashes, slashes and brackets', () => {
		expect(rankMatch('Garden plan', 'plan')).toMatchObject({
			kind: 'word',
			positions: [7, 8, 9, 10]
		});
		expect(rankMatch('Read-later list', 'later')?.kind).toBe('word');
		expect(rankMatch('Notes (draft)', 'draft')?.kind).toBe('word');
		expect(rankMatch('Explanation', 'plan')?.kind).toBe('substring');
	});

	it('should match without case or accents and mark the characters as written', () => {
		expect(rankMatch('Café plans', 'cafe')).toMatchObject({
			kind: 'prefix',
			positions: [0, 1, 2, 3]
		});
		expect(rankMatch('Crème brûlée', 'BRULEE')?.kind).toBe('word');
		expect(rankMatch('Résumé', 'resume')?.kind).toBe('prefix');
		// A decomposed é, as macOS can write file names, marks the letter with its accent
		expect(rankMatch('Cafe\u0301 notes', 'cafe')?.positions).toEqual([0, 1, 2, 3, 4]);
		expect(rankMatch('Big café', 'cafe')?.positions).toEqual([4, 5, 6, 7]);
	});
});
