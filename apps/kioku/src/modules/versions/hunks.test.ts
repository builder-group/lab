import { describe, expect, it } from 'vitest';
import {
	applyParts,
	changeCount,
	noteMatches,
	propertyChanges,
	splitPage,
	splitParts
} from './hunks';

describe('splitParts', () => {
	const base = 'One\nTwo\nThree\nFour\n';
	const proposed = 'One\nTWO\nThree\nFour\nFive\n';

	it('should split an edit into changes that rebuild both texts', () => {
		const parts = splitParts(base, proposed);
		expect(changeCount(parts)).toBe(2);
		expect(applyParts(parts, () => false)).toBe(base);
		expect(applyParts(parts, () => true)).toBe(proposed);
	});

	it('should apply one change at a time', () => {
		const parts = splitParts(base, proposed);
		expect(applyParts(parts, (i) => i === 0)).toBe('One\nTWO\nThree\nFour\n');
		expect(applyParts(parts, (i) => i !== 0)).toBe('One\nTwo\nThree\nFour\nFive\n');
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
		expect(applyParts(parts, () => false)).toBe(base);
		expect(applyParts(parts, () => true)).toBe(proposed);
		expect(applyParts(parts, (i) => i === 2)).toBe(`${base}${view('Done')}`);
	});

	it('should find the change an edit’s reason belongs to', () => {
		const parts = splitParts('One\nTwo\nThree\n', 'One\nTWO\nThree\n');
		const change = parts.find((p) => p.kind === 'change');
		expect(
			change != null && noteMatches({ find: 'Two', replace: 'TWO', reason: 'Louder' }, change)
		).toBe(true);
		expect(
			change != null && noteMatches({ find: 'Three', replace: 'THREE', reason: 'Gone' }, change)
		).toBe(false);
		expect(change != null && noteMatches({ reason: 'Whole page' }, change)).toBe(false);
	});

	it('should treat a new page as one change', () => {
		const parts = splitParts('', 'New\npage\n');
		expect(parts).toEqual([
			{ kind: 'change', index: 0, before: '', after: 'New\npage\n', line: 0 }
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
		expect(applyParts(parts, (i) => i === 0)).toBe('---\nStatus: Done\n---\nGreat book.\n');
		expect(applyParts(parts, () => true)).toBe(proposed);
	});
});
