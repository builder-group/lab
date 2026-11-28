import { describe, expect, it } from 'vitest';
import {
	applyParts,
	changeCount,
	changeEnds,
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

	it('should say where each change ends on each side', () => {
		const parts = splitParts('One\nTwo\nThree\n', 'One\nTWO\nThree\nFour\nFive\n');
		const removal = splitParts('One\nTwo\nThree\n', 'One\nThree\n');
		expect([...changeEnds(parts).values()]).toEqual([
			{ side: 'additions', line: 2 },
			{ side: 'additions', line: 5 }
		]);
		expect([...changeEnds(removal).values()]).toEqual([{ side: 'deletions', line: 2 }]);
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
		const base = 'One\nTwo\nThree\n';
		const parts = splitParts(base, 'One\nTWO\nThree\n');
		const change = parts.find((p) => p.kind === 'change');
		expect(
			change != null && noteMatches({ find: 'Two', replace: 'TWO', reason: 'Louder' }, change, base)
		).toBe(true);
		expect(
			change != null &&
				noteMatches({ find: 'Three', replace: 'THREE', reason: 'Gone' }, change, base)
		).toBe(false);
		expect(change != null && noteMatches({ reason: 'Whole page' }, change, base)).toBe(false);
	});

	it('should put a removing edit’s reason beside the change that removes its text', () => {
		// Prepare: one edit removes the Old view, another changes a line whose text the removed one holds
		const base = 'views:\n  - name: Old\n    type: table\n  - name: Inbox\n    type: table\n';
		const proposed = 'views:\n  - name: Inbox\n    type: gallery\n';
		const removal = { find: '  - name: Old\n    type: table\n', replace: '', reason: 'Unused' };
		const relayout = {
			find: 'Inbox\n    type: table',
			replace: 'Inbox\n    type: gallery',
			reason: 'Covers'
		};

		// Act
		const changes = splitParts(base, proposed).filter((p) => p.kind === 'change');

		// Assert
		expect(changes.map((p) => noteMatches(removal, p, base))).toEqual([true, false]);
		expect(changes.map((p) => noteMatches(relayout, p, base))).toEqual([false, true]);
	});

	it('should leave a removing edit’s reason to the whole file when its text isn’t in the base once', () => {
		const base = 'a\nb\na\n';
		const changes = splitParts(base, 'b\na\n').filter((p) => p.kind === 'change');
		expect(
			changes.some((p) => noteMatches({ find: 'a\n', replace: '', reason: 'x' }, p, base))
		).toBe(false);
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
