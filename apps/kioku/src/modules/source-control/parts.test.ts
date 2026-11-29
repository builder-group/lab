import { describe, expect, it } from 'vitest';
import type { ChangePart, Piece } from '@/environment';
import {
	changeCount,
	partIds,
	partsOf,
	partsText,
	propertyChanges,
	splitPage,
	splitParts
} from './parts';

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
		const parts = partsOf(pieces, 'Benno');
		expect(parts.map((p) => p.kind)).toEqual(['properties', 'same', 'change']);
		expect(parts[2]).toMatchObject({
			index: 1,
			id: 't',
			author: { kind: 'agent', name: 'Claude Code', session: 's1' }
		});
		expect(parts[0]).toMatchObject({ index: 0, author: { kind: 'you', name: 'Benno' } });
		expect(partsText(parts, 'before')).toBe('---\nA: 1\n---\nOne\nTwo\n');
		expect(partsText(parts, 'after')).toBe('---\nA: 2\n---\nOne\nTwo by agent\n');
		expect(partIds(parts, [1])).toEqual(['t']);
	});
});

describe('splitParts', () => {
	const base = 'One\nTwo\nThree\nFour\n';
	const proposed = 'One\nTWO\nThree\nFour\nFive\n';

	it('should split an edit into changes that join to both texts', () => {
		const parts = splitParts(base, proposed);
		expect(changeCount(parts)).toBe(2);
		expect(partsText(parts, 'before')).toBe(base);
		expect(partsText(parts, 'after')).toBe(proposed);
	});

	it('should make each changed view block a change of its own', () => {
		const view = (name: string): string =>
			`\`\`\`kioku-view\ndatabase: Media\nview: ${name}\n\`\`\`\n`;
		const base = `# Media\n\n${view('Inbox')}\nNotes\n`;
		const proposed = `# Media\n\n${view('Active')}\nNotes\n\nPicked by hand:\n${view('Done')}`;
		const parts = splitParts(base, proposed);
		const changes = parts.filter((p) => p.kind === 'change');
		expect(changes.map((p) => (p.kind === 'same' ? [] : [p.before, p.after]))).toEqual([
			[view('Inbox'), view('Active')],
			['', '\nPicked by hand:\n'],
			['', view('Done')]
		]);
		expect(partsText(parts, 'before')).toBe(base);
		expect(partsText(parts, 'after')).toBe(proposed);
	});

	it('should treat a new page as one change', () => {
		expect(splitParts('', 'New\npage\n')).toEqual([
			{ kind: 'change', index: 0, before: '', after: 'New\npage\n' }
		]);
	});
});

describe('propertyChanges', () => {
	it('should read frontmatter lines as property changes', () => {
		expect(propertyChanges('Status: Reading\n', 'Status: Done\nRating: 5\n')).toEqual([
			{ name: 'Status', before: 'Reading', after: 'Done' },
			{ name: 'Rating', before: null, after: '5' }
		]);
		expect(propertyChanges('---\nRating: 5\n---', '---\nRating: 4\n---\n')).toEqual([
			{ name: 'Rating', before: '5', after: '4' }
		]);
		expect(propertyChanges('Pillar: "[[Health]]"\n', '')).toEqual([
			{ name: 'Pillar', before: '[[Health]]', after: null }
		]);
	});

	it('should make a frontmatter change one part before the body', () => {
		const base = '---\nStatus: Reading\n---\nGreat book.\n';
		const proposed = '---\nStatus: Done\n---\nGreat book.\nFinished it.\n';
		const parts = splitPage(base, proposed);
		expect(parts.map((p) => p.kind)).toEqual(['properties', 'same', 'change']);
		expect(partsText(parts, 'after')).toBe(proposed);
	});
});
