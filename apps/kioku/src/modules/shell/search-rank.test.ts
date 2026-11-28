import { describe, expect, it } from 'vitest';
import { matchText, snippetText } from './search-rank';

function rank(titles: string[], query: string): string[] {
	return titles
		.flatMap((title) => {
			const found = matchText(title, query);
			return found == null ? [] : [{ title, score: found.score }];
		})
		.sort((a, b) => b.score - a.score)
		.map((s) => s.title);
}

describe('matchText function', () => {
	it('should rank a title prefix, then a word prefix, then a substring, then scattered letters', () => {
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

	it('should match scattered letters only for queries of 4 or more characters', () => {
		expect(matchText('Progressive overload', 'pil')).toBeNull();
		expect(matchText('Progressive overload', 'prol')?.positions).toEqual([0, 1, 2, 16]);
	});

	it('should mark the matched run', () => {
		expect(matchText('Garden plan', 'plan')?.positions).toEqual([7, 8, 9, 10]);
	});
});

describe('snippetText function', () => {
	it('should join blocks with a middle dot instead of running them together', () => {
		expect(
			snippetText(
				'> [!note] Pillars, pipelines and vaults\n> Everything links up to a \u0002pillar\u0003.'
			)
		).toBe('Pillars, pipelines and vaults · Everything links up to a \u0002pillar\u0003.');
	});

	it('should drop Markdown symbols and show page links by their text', () => {
		expect(snippetText('## Plan\n\n- [ ] Call [[People/Ana|Ana]] about **tomatoes**')).toBe(
			'Plan · Call Ana about tomatoes'
		);
	});
});
