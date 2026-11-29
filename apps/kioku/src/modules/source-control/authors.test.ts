import { describe, expect, it } from 'vitest';
import { agentHue, agentInitials } from './authors';

describe('agentInitials function', () => {
	it('should tell agents that start alike apart', () => {
		expect(['Claude Code', 'Codex', 'Cursor'].map(agentInitials)).toEqual(['CC', 'CX', 'CU']);
	});

	it('should take two words or two letters of other names', () => {
		expect(agentInitials('Gemini CLI')).toBe('GC');
		expect(agentInitials('Copilot')).toBe('CO');
	});
});

describe('agentHue function', () => {
	it('should give the common agents different hues, the same each time', () => {
		const hues = ['Claude Code', 'Codex', 'Cursor'].map(agentHue);

		expect(new Set(hues).size).toBe(3);
		expect(agentHue('Claude Code')).toBe(hues[0]);
	});
});
