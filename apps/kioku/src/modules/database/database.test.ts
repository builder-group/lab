import { describe, expect, it } from 'vitest';
import { parseInput, parseRow, parseSchema } from './database';

describe('databases', () => {
	it('reads property types and falls back to text', () => {
		const schema = parseSchema(
			'properties:\n  - name: Status\n    type: select\n    options: [A, B]\n  - name: Note\n    type: weird\n'
		);
		expect(schema.properties).toEqual([
			{ name: 'Status', type: 'select', options: ['A', 'B'] },
			{ name: 'Note', type: 'text', options: undefined }
		]);
	});

	it('reads a row from its page frontmatter', () => {
		expect(parseRow('Reading list/Dune.md', '---\nRating: 5\n---\nGreat\n')).toEqual({
			path: 'Reading list/Dune.md',
			title: 'Dune',
			properties: { Rating: 5 }
		});
	});

	it('stores numbers as numbers and empty input as nothing', () => {
		expect(parseInput('number', ' 4 ')).toBe(4);
		expect(parseInput('text', '  ')).toBeNull();
	});
});
