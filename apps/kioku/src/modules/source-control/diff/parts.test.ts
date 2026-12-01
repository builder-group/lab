import { describe, expect, it } from 'vitest';
import type { ChangePart, Piece } from '@/environment';
import { partIds, partsOf, partsText, propertyChanges } from './parts';

describe('partsOf', () => {
	const change = (id: string, part: Partial<ChangePart>): Piece => ({
		kind: 'change',
		part: {
			id,
			beforeLines: { start: 0, end: 0 },
			afterLines: { start: 0, end: 0 },
			before: '',
			after: '',
			isProperties: false,
			isView: false,
			kind: 'yours',
			authors: [{ kind: 'you' }],
			...part
		}
	});
	const pieces: Piece[] = [
		change('p', {
			before: '---\nA: 1\n---\n',
			after: '---\nA: 2\n---\n',
			isProperties: true
		}),
		{ kind: 'same', text: 'One\n', isFrontmatter: false },
		change('t', {
			before: 'Two\n',
			after: 'Two by agent\n',
			kind: 'agent',
			authors: [{ kind: 'agent', agent: 'Claude Code', session: 's1' }, { kind: 'you' }]
		})
	];

	it("should render Rust's pieces with each part's id and first author", () => {
		const parts = partsOf(pieces, 'Ada');
		expect(parts.map((p) => p.kind)).toEqual(['properties', 'same', 'change']);
		expect(parts[2]).toMatchObject({
			index: 1,
			id: 't',
			author: { kind: 'agent', name: 'Claude Code', session: 's1' }
		});
		expect(parts[0]).toMatchObject({ index: 0, author: { kind: 'you', name: 'Ada' } });
		expect(partsText(parts, 'before')).toBe('---\nA: 1\n---\nOne\nTwo\n');
		expect(partsText(parts, 'after')).toBe('---\nA: 2\n---\nOne\nTwo by agent\n');
		expect(partIds(parts, [1])).toEqual(['t']);
	});
});

describe('propertyChanges', () => {
	it('should read both sides of a frontmatter change as property changes', () => {
		expect(
			propertyChanges('---\nStatus: Reading\n---\n', '---\nStatus: Done\nRating: 5\n---\n')
		).toEqual([
			{ name: 'Status', before: 'Reading', after: 'Done' },
			{ name: 'Rating', before: null, after: '5' }
		]);
		expect(propertyChanges('---\nPillar: "[[Health]]"\n---\n', '')).toEqual([
			{ name: 'Pillar', before: 'Health', after: null }
		]);
	});

	it('should read links, dates and the page’s own keys as the page shows them', () => {
		const changes = propertyChanges(
			'---\norder: [B, A]\n---\n',
			'---\nicon: ☀️\norder: [A, B]\n"*Daily Tracking": "[[Daily Tracking/2026-11-30]]"\n"*Date": 2026-11-30\n---\n'
		);

		expect(changes).toEqual([
			{ name: 'Sidebar order', before: null, after: null, summary: 'Sidebar order changed' },
			{ name: 'Icon', before: null, after: '☀️' },
			{ name: '*Daily Tracking', before: null, after: 'Monday, 30 November 2026' },
			{ name: '*Date', before: null, after: '30 Nov 2026' }
		]);
	});

	it('should say the page’s own settings in words, never as their YAML', () => {
		const summaries = (before: string, after: string): (string | undefined)[] =>
			propertyChanges(before, after).map((change) => change.summary);

		expect(
			summaries('', '---\nfull_width: true\nlocked: true\ncover: Images/van.jpg\n---\n')
		).toEqual(['Full width on', 'Locked', 'Cover added']);
		expect(
			summaries(
				'---\nfull_width: true\nlocked: true\ncover: Images/van.jpg\n---\n',
				'---\ncover: Images/sea.jpg\n---\n'
			)
		).toEqual(['Full width off', 'Unlocked', 'Cover changed']);
		expect(summaries('---\ncover: Images/van.jpg\n---\n', '')).toEqual(['Cover removed']);
	});
});
