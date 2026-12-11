import { describe, expect, it } from 'vitest';
import type { ChangePart, Piece } from '@/environment';
import { partIds, partsOf, partsText, propertyChanges, type TPropertySide } from './parts';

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
			view: null,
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

// A side of a change: its properties, with the page links Rust reads in them, by the names of the pages they name
const side = (
	properties: Record<string, unknown>,
	links: Record<string, string[]> = {}
): TPropertySide => ({
	properties,
	links: Object.fromEntries(
		Object.entries(links).map(([name, names]) => [
			name,
			names.map((target) => ({ text: `[[${target}]]`, name: target }))
		])
	)
});

describe('propertyChanges', () => {
	it('should read both sides of a frontmatter change as property changes', () => {
		expect(
			propertyChanges(side({ Status: 'Reading' }), side({ Status: 'Done', Rating: 5 }))
		).toEqual([
			{ name: 'Status', before: 'Reading', after: 'Done' },
			{ name: 'Rating', before: null, after: '5' }
		]);
		expect(
			propertyChanges(side({ Pillar: '[[Health]]' }, { Pillar: ['Health'] }), side({}))
		).toEqual([{ name: 'Pillar', before: 'Health', after: null }]);
	});

	it('should read links, dates and the page’s own keys as the page shows them', () => {
		const changes = propertyChanges(
			side({ order: ['B', 'A'] }),
			side(
				{
					'icon': '☀️',
					'order': ['A', 'B'],
					'*Daily Tracking': '[[Daily Tracking/2026-11-30]]',
					'*Date': '2026-11-30'
				},
				{ '*Daily Tracking': ['2026-11-30'] }
			)
		);

		expect(changes).toEqual([
			{ name: 'Sidebar order', before: null, after: null, summary: 'Sidebar order changed' },
			{ name: 'Icon', before: null, after: '☀️' },
			{ name: '*Daily Tracking', before: null, after: '2026-11-30' },
			{ name: '*Date', before: null, after: 'Nov 30, 2026' }
		]);
	});

	it('should read a date range as the page shows it', () => {
		const changes = propertyChanges(
			side({}),
			side({ Week: { start: '2026-12-07', end: '2026-12-13' } })
		);

		expect(changes).toEqual([{ name: 'Week', before: null, after: 'Dec 7 → Dec 13, 2026' }]);
	});

	it('should read a link as the title of the page it names, once that is known', () => {
		const before = side({ Day: '[[daily/2026-12-10]]' }, { Day: ['daily/2026-12-10'] });
		const titles: Record<string, string> = { '[[daily/2026-12-10]]': 'Today' };

		expect(propertyChanges(before, side({}), (link) => titles[link.text] ?? link.name)).toEqual([
			{ name: 'Day', before: 'Today', after: null }
		]);
	});

	it('should say the page’s own settings in words, never as their YAML', () => {
		const settings = { full_width: true, locked: true, cover: 'Images/van.jpg' };
		const summaries = (
			before: Record<string, unknown>,
			after: Record<string, unknown>
		): (string | undefined)[] =>
			propertyChanges(side(before), side(after)).map((change) => change.summary);

		expect(summaries({}, settings)).toEqual(['Full width on', 'Locked', 'Cover added']);
		expect(summaries(settings, { cover: 'Images/sea.jpg' })).toEqual([
			'Full width off',
			'Unlocked',
			'Cover changed'
		]);
		expect(summaries({ cover: 'Images/van.jpg' }, {})).toEqual(['Cover removed']);
	});
});
