import { describe, expect, it } from 'vitest';
import { changedProperties } from './rows';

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
