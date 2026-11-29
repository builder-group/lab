import { describe, expect, it } from 'vitest';
import { agentHue } from './authors';

describe('agentHue function', () => {
	it('should give the common agents different hues, the same each time', () => {
		const hues = ['Claude Code', 'Codex', 'Cursor'].map(agentHue);

		expect(new Set(hues).size).toBe(3);
		expect(agentHue('Claude Code')).toBe(hues[0]);
	});
});
