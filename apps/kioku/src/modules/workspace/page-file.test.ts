import { describe, expect, it } from 'vitest';
import { changedProperties, shownTitle } from './page-file';

describe('page files', () => {
	it('should show journal and review titles as dates', () => {
		expect(shownTitle('2026-11-27')).toBe('Friday, 27 November 2026');
		expect(shownTitle('2026-W48')).toBe('Week 48, 2026');
		// The other device's copy that Keep both makes reads like its row
		expect(shownTitle('2026-11-27 (other device)')).toBe('Friday, 27 November 2026 (other device)');
		expect(shownTitle('Garden plan')).toBe('Garden plan');
		expect(shownTitle('')).toBe('Untitled');
	});
});

describe('changedProperties function', () => {
	it('should keep a renamed or emptied property in its place and add a new one last', () => {
		const properties = { status: 'draft', due: '2026-12-02', icon: '🍅' };

		const changed = changedProperties(properties, {
			rename: [{ from: 'status', to: 'Stage' }],
			empty: ['due', 'Owner'],
			set: { icon: null, Rating: 4 }
		});

		expect(Object.entries(changed)).toEqual([
			['Stage', 'draft'],
			['due', null],
			['Owner', null],
			['Rating', 4]
		]);
	});
});
