import { describe, expect, it } from 'vitest';
import type { Version } from '@/environment';
import { agentBrand, agentHue, versionActivity, versionAuthors } from './authors';

describe('agentHue function', () => {
	it('should give the common agents different hues, the same each time', () => {
		const hues = ['Claude Code', 'Codex', 'Cursor'].map(agentHue);

		expect(new Set(hues).size).toBe(3);
		expect(agentHue('Claude Code')).toBe(hues[0]);
	});
});

describe('agentBrand function', () => {
	it('should know an agent by the name its client gives', () => {
		expect(agentBrand('Claude Code')).toBe('claude');
		expect(agentBrand('Claude')).toBe('claude');
		expect(agentBrand('Codex')).toBe('openai');
		expect(agentBrand('Cursor')).toBe('cursor');
		expect(agentBrand('GitHub Copilot')).toBe('github');
		expect(agentBrand('Zed Agent')).toBeNull();
	});
});

describe('versionActivity function', () => {
	it('should read a message Kioku wrote as what its lead author did', () => {
		expect(versionActivity(version('Edited Life Hub', ['Claude Code']), 'Ada')).toEqual({
			who: 'Claude Code',
			did: 'edited Life Hub'
		});
		expect(versionActivity(version('New Daily 30 Nov, edited Life Hub'), 'Ada')).toEqual({
			who: 'You',
			did: 'created Daily 30 Nov, edited Life Hub'
		});
	});

	it('should keep a message someone wrote as the version’s name', () => {
		expect(versionActivity(version('Before restructuring PPV'), 'Ada')).toEqual({
			who: 'You',
			did: null
		});
	});
});

describe('versionAuthors function', () => {
	it('should lead an import from Notion with Notion, then whoever saved it', () => {
		expect(versionAuthors(version('Import from Notion'), 'Ada')).toEqual([
			{ kind: 'service', name: 'Notion' },
			{ kind: 'you', name: 'Ada' }
		]);
	});
});

function version(message: string, agents: string[] = []): Version {
	return { message, agents, outside: [], author: 'Ada' } as unknown as Version;
}
