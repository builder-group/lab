import { describe, expect, it } from 'vitest';
import { queryRows, searchPages } from './browser-index';
import type { TRowQuery } from './types';

// The same rows and expectations as the tests in src-tauri/src/index.rs, so both hosts behave alike
const FILES = new Map([
	['Books/database.yaml', 'properties: []\n'],
	[
		'Books/Piranesi.md',
		'---\nStatus: Done\nAuthor: Susanna Clarke\nRating: 5\nFinished: 2026-10-12\nOwned: true\n---\nThe house is infinite.\n'
	],
	[
		'Books/The Dispossessed.md',
		'---\nStatus: Reading\nAuthor: Ursula K. Le Guin\nRating: 4\n---\nAnarres and Urras.\n'
	],
	['Books/Ödön.md', '---\nStatus: To read\nAuthor: ÖDÖN Horváth\n---\n'],
	['Books/Untitled.md', 'No frontmatter at all\n'],
	['Journal/2026-11-27.md', '## What happened\n\nRe-read the house chapter.\n'],
	['.hidden/Secret.md', 'infinite\n']
]);

const titles = (query: Partial<TRowQuery>): string[] =>
	queryRows(FILES, { folder: 'Books', filters: [], sorts: [], limit: 100, ...query }).rows.map(
		(r) => r.title
	);

describe('browser index', () => {
	it('sorts by title, select option order and puts empty values last', () => {
		expect(titles({})).toEqual(['Ödön', 'Piranesi', 'The Dispossessed', 'Untitled']);
		expect(
			titles({
				sorts: [{ property: 'Status', descending: false, options: ['To read', 'Reading', 'Done'] }]
			})
		).toEqual(['Ödön', 'The Dispossessed', 'Piranesi', 'Untitled']);
		expect(titles({ sorts: [{ property: 'Rating', descending: true, options: null }] })).toEqual([
			'Piranesi',
			'The Dispossessed',
			'Ödön',
			'Untitled'
		]);
	});

	it('filters like the index', () => {
		const only = (filter: TRowQuery['filters'][number]): string[] => titles({ filters: [filter] });
		expect(only({ property: 'Status', op: 'is', value: 'done' })).toEqual(['Piranesi']);
		expect(only({ property: 'Status', op: 'is_not', value: 'Done' })).toEqual([
			'Ödön',
			'The Dispossessed',
			'Untitled'
		]);
		expect(only({ property: 'Author', op: 'contains', value: 'odon' })).toEqual(['Ödön']);
		expect(only({ property: 'Rating', op: 'above', value: 4 })).toEqual(['Piranesi']);
		expect(only({ property: 'Finished', op: 'below', value: '2026-11-01' })).toEqual(['Piranesi']);
		expect(only({ property: 'Owned', op: 'is', value: true })).toEqual(['Piranesi']);
		expect(only({ property: 'Owned', op: 'is', value: false })).toHaveLength(3);
		expect(only({ property: 'Rating', op: 'is_empty', value: null })).toHaveLength(2);
		const page = queryRows(FILES, {
			folder: 'Books',
			filters: [{ property: null, op: 'contains', value: 'dis' }],
			sorts: [],
			limit: 100
		});
		expect([page.rows.map((r) => r.title), page.matching, page.total]).toEqual([
			['The Dispossessed'],
			1,
			4
		]);
	});

	it('searches words by prefix in text and properties', () => {
		const hits = searchPages(FILES, 'infin', 10);
		expect(hits.map((h) => h.path)).toEqual(['Books/Piranesi.md']);
		expect(hits[0]?.snippet).toContain('\u0002infinite.\u0003');
		expect(searchPages(FILES, 'le guin', 10)[0]?.title).toBe('The Dispossessed');
		expect(searchPages(FILES, 'odon', 10)[0]?.title).toBe('Ödön');
		expect(searchPages(FILES, 'house', 10)).toHaveLength(2);
		expect(searchPages(FILES, '  "  ', 10)).toEqual([]);
	});
});
