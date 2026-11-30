import { describe, expect, it } from 'vitest';
import { rankMatch } from './rank-match';

function rank(titles: string[], query: string): string[] {
	return titles
		.flatMap((title) => {
			const found = rankMatch(title, query, { wordStarts: true });
			return found == null ? [] : [{ title, score: found.score }];
		})
		.sort((a, b) => b.score - a.score)
		.map((s) => s.title);
}

describe('rankMatch function', () => {
	it('should rank a prefix, then a word prefix, then every word, then a substring, then word starts', () => {
		const titles = [
			'Progressive overload',
			'Rapid pilot',
			'Pillars',
			'Spill notes',
			'Pilates class'
		];

		expect(rank(titles, 'pil')).toEqual(['Pillars', 'Pilates class', 'Rapid pilot', 'Spill notes']);
		expect(rank([...titles, 'Prologue', 'Overload in a progress plan'], 'pro ov')).toEqual([
			'Progressive overload',
			'Overload in a progress plan'
		]);
		expect(rank([...titles, 'Proverbs'], 'prov')).toEqual(['Proverbs', 'Progressive overload']);
	});

	it('should match parts that start words in order only when asked, never letters scattered in a word', () => {
		expect(rankMatch('Progressive overload', 'prov', { wordStarts: true })?.positions).toEqual([
			0, 1, 12, 13
		]);
		expect(rankMatch('Weekly Review & Retro', 'wrr', { wordStarts: true })?.kind).toBe(
			'wordStarts'
		);
		expect(rankMatch('Progressive overload', 'prov')).toBeNull();
		// The letters of "lifeos" are all in the title, but "os" starts no word
		expect(rankMatch('Rotating Acres The Life Podcast', 'lifeos', { wordStarts: true })).toBeNull();
		expect(rankMatch('Progressive overload', 'prol', { wordStarts: true })).toBeNull();
		// Each part starts the word after the one before, not any later word
		expect(rankMatch('Life Operating System', 'lifeos', { wordStarts: true })?.kind).toBe(
			'wordStarts'
		);
		expect(
			rankMatch('Life moves on, something returns', 'lifeos', { wordStarts: true })
		).toBeNull();
	});

	it('should match every word of the query at the start of a word, in any order', () => {
		expect(rankMatch('Weekly Review & Retro', 'review week')).toMatchObject({
			kind: 'words',
			positions: [0, 1, 2, 3, 7, 8, 9, 10, 11, 12]
		});
		// One word of the title can't stand for two of the query
		expect(rankMatch('Weekly notes', 'we week')).toBeNull();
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
