// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { htmlToMarkdown } from './from-html';

// The pages copied in `e2e/fixtures/paste`, which the paste e2e test pastes too; tests run from the app's folder
function fixture(name: string): string {
	return fs.readFileSync(path.resolve('e2e/fixtures/paste', name), 'utf8');
}

describe('htmlToMarkdown', () => {
	it('should keep a Wikipedia paragraph’s bold and links, and its nested list', () => {
		expect(htmlToMarkdown(fixture('wikipedia.html'))).toBe(
			[
				'**Marble runs** are toys made of [tracks](<https://en.wikipedia.org/wiki/Track_(toy)>) along which marbles roll.\\[1\\] Common parts include:',
				'',
				'- [Funnels](https://en.wikipedia.org/wiki/Funnel), which slow a marble down',
				'- Spirals and *half-pipes*',
				'  - Lifts, worked by hand'
			].join('\n')
		);
	});

	it('should keep a GitHub README’s heading, code, quote, to-dos and table, and nothing that runs', () => {
		expect(htmlToMarkdown(fixture('github-readme.html'))).toBe(
			[
				'## Installation',
				'',
				'Install it with `npm`, then read [the docs](https://example.com/docs):',
				'',
				'```shell',
				'npm install marble-run',
				'```',
				'',
				'> **Note**\\',
				'> Needs Node 20 or later.',
				'',
				'- [x] Tracks',
				'- [ ] Lifts',
				'',
				'| Part | Size |',
				'| --- | --- |',
				'| Funnel | `40mm` |',
				'',
				'Read more'
			].join('\n')
		);
	});

	it('should keep text that reads as Markdown syntax as text', () => {
		expect(htmlToMarkdown('<p>1. not a list, # not a heading, *not* emphasis</p>')).toBe(
			'1\\. not a list, \\# not a heading, \\*not\\* emphasis'
		);
	});
});
