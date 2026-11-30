import { describe, expect, it } from 'vitest';
import { setupState, type TSetupFacts } from './setup-steps';

const EXAMPLE: TSetupFacts = {
	topTitles: ['Welcome to Kioku', 'Journal', 'Reviews', 'Templates', 'Reading list'],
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
			hasRemote: true,
			agents: ['Claude Code'],
			favorites: ['Journal']
		});

		expect(state.open).toEqual([]);
		expect(state.done).toBe(4);
	});

	it('should count the import done for a workspace that started with pages of its own', () => {
		const state = setupState({ ...EXAMPLE, topTitles: ['Projects', 'Areas'] });

		expect(state.steps.find((s) => s.step === 'import')?.isDone).toBe(true);
		expect(state.open).toEqual(['backup', 'agent', 'favorites']);
	});
});
