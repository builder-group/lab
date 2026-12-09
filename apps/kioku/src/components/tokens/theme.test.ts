import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEME_TOKENS } from './theme';

const TOKENS = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

// The custom properties set between two of tokens.css's MARK comments
function section(from: string, to: string): Set<string> {
	const text = TOKENS.slice(
		TOKENS.indexOf(`/* MARK: - ${from} */`),
		TOKENS.indexOf(`/* MARK: - ${to} */`)
	);
	return new Set([...text.matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((match) => match[1] ?? ''));
}

describe('the theme contract', () => {
	it('should be what the light theme sets', () => {
		expect([...section('Light theme', 'Dark theme')].sort()).toEqual([...THEME_TOKENS].sort());
	});

	it('should let the dark theme set only those', () => {
		const contract = new Set<string>(THEME_TOKENS);
		expect(
			[...section('Dark theme', 'Derived roles')].filter((name) => !contract.has(name))
		).toEqual([]);
	});
});
