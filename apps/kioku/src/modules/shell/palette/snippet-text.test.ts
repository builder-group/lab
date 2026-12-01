import { describe, expect, it } from 'vitest';
import { snippetText } from './snippet-text';

describe('snippetText function', () => {
	it('should join blocks with a middle dot instead of running them together', () => {
		expect(
			snippetText('Pillars, pipelines and vaults\n\nEverything links up to a \u0002pillar\u0003.')
		).toBe('Pillars, pipelines and vaults · Everything links up to a \u0002pillar\u0003.');
	});

	it('should keep characters Markdown uses, since the index holds plain text', () => {
		expect(snippetText('Rename snake_case keys to *kebab*')).toBe(
			'Rename snake_case keys to *kebab*'
		);
	});
});
