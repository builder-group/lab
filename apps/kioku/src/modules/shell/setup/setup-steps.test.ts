import { describe, expect, it } from 'vitest';
import { setupState, type TSetupFacts } from './setup-steps';

const EXAMPLE: TSetupFacts = {
	topTitles: ['Welcome to Kioku', 'Journal', 'Reviews', 'Templates', 'Reading list'],
	hasImported: false,
	hasRemote: false,
	agents: [],
	favorites: []
};

describe('setupState function', () => {
	it('should leave every step open in a new example workspace', () => {
		const state = setupState(EXAMPLE);

		expect(state.open).toEqual(['import', 'backup', 'agent', 'favorites']);
		expect(state.done).toBe(0);
	});

	it('should tick each step off by what the workspace holds', () => {
		const state = setupState({
			topTitles: [...EXAMPLE.topTitles, 'Imported from Notion'],
			hasImported: false,
			hasRemote: true,
			agents: ['Claude Code'],
			favorites: ['Journal']
		});

		expect(state.open).toEqual([]);
		expect(state.done).toBe(4);
	});

	it('should leave the import open for pages made by hand, and keep it done once an import was seen', () => {
		const made = setupState({ ...EXAMPLE, topTitles: [...EXAMPLE.topTitles, 'Projects'] });
		const seen = setupState({ ...EXAMPLE, hasImported: true });

		expect(made.open[0]).toBe('import');
		expect(seen.open).toEqual(['backup', 'agent', 'favorites']);
	});
});
