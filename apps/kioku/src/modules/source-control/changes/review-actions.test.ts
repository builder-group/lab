import { describe, expect, it } from 'vitest';
import type { FileChange } from '@/environment';
import { reviewItems } from '../review-items';
import { discardAllWarning } from './review-actions';

function change(path: string, state: FileChange['state']): FileChange {
	return {
		path,
		state,
		base: state === 'added' ? null : `HEAD:${path}`,
		id: state === 'deleted' ? null : `${path}-id`,
		agents: [],
		hasYours: true,
		renamedFrom: null,
		baseTitle: null,
		renamedTo: null
	};
}

function warning(changes: FileChange[]): string {
	const pages = {
		isPage: (path: string) => path.endsWith('.md'),
		title: (path: string) => (path.split('/').pop() ?? path).replace(/\.md$/, '')
	};
	return discardAllWarning(reviewItems(changes, 'You'), pages);
}

describe('discardAllWarning', () => {
	it('should say every file goes back and Undo brings it back', () => {
		expect(warning([change('Plan.md', 'modified'), change('logo.png', 'added')])).toBe(
			'Every file goes back to its last version. Undo right after brings it all back.'
		);
	});

	it('should name the new pages it deletes', () => {
		expect(warning([change('Plan.md', 'modified'), change('Errands.md', 'added')])).toBe(
			'Every file goes back to its last version, and the new page “Errands” is deleted. Undo right after brings it all back.'
		);
		expect(warning([change('Errands.md', 'added'), change('Ideas.md', 'added')])).toBe(
			'Every file goes back to its last version, and the new pages “Errands” and “Ideas” are deleted. Undo right after brings it all back.'
		);
	});

	it('should name the first two of many new pages and count the rest', () => {
		const added = ['A.md', 'B.md', 'C.md', 'D.md', 'E.md'].map((path) => change(path, 'added'));
		expect(warning(added)).toBe(
			'Every file goes back to its last version, and the new pages “A”, “B” and 3 more are deleted. Undo right after brings it all back.'
		);
	});
});
