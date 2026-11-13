import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { loadPackFolder, samplePack } from '@/test-packs';
import { articleBlocks, findArticle, guideArticles, searchArticles, snippetOf } from './guide-articles';

const DROP = `---
id: drop
title: Drop
summary: What gets lost on the way.
group: Cables
related:
  - roll-plan
placeholders:
  current:
    label: Current
    value: 3
    unit: A
    working: current
  length:
    label: Length
    value: 2
    unit: m
    working: one-way length
sources:
  - title: A source
    publisher: A publisher
    link: https://example.com/source
    date: "2026"
    access: public
    reading: read
---

# Drop

Carries {{current}} over {{length}}.

\`\`\`formula
x = {{current}} + {{length}}
\`\`\`
`;

function packWith(guide: Record<string, string>): TCore.Pack {
	return { manifest: { format: 'yadori.pack/1', id: 'p', version: '1.0.0', name: 'P', licence: 'x' }, domains: [], portKinds: [], parts: [], tables: [], rules: [], art: {}, guide };
}

describe('guide articles', () => {
	it('should read the front matter of a real pack article', () => {
		const article = findArticle([loadPackFolder('packs/electrical-eu')], 'roll-plan');
		expect(article?.title).toBe('Roll plan');
		expect(article?.group).toBe('About the app');
		expect(article?.summary).toContain('longest first');
	});

	it('should say no article for an unknown ID', () => {
		expect(findArticle([samplePack()], 'ghost')).toBeNull();
		expect(findArticle([samplePack()], null)).toBeNull();
	});

	it('should still read an article with no front matter, by its heading', () => {
		const article = findArticle([packWith({ 'guide/plain.md': '# Plain words\n\nText.\n' })], 'plain');
		expect(article?.title).toBe('Plain words');
		expect(article != null ? articleBlocks(article, []).blocks.map((block) => block.type) : []).toEqual(['paragraph']);
	});

	it('should show the first pack holding an ID', () => {
		const first = packWith({ 'guide/drop.md': DROP });
		const second = packWith({ 'guide/drop.md': '# Other\n' });
		expect(findArticle([first, second], 'drop')?.title).toBe('Drop');
		expect(guideArticles([first, second])).toHaveLength(1);
	});

	it('should fill example values with no working, so a reader never sees a raw placeholder', () => {
		const article = findArticle([packWith({ 'guide/drop.md': DROP })], 'drop');
		const result = article != null ? articleBlocks(article, []) : null;
		expect(result?.isProject).toBe(false);
		expect(result?.hasNumbers).toBe(true);
		expect(JSON.stringify(result?.blocks)).toContain('Carries 3 A over 2 m.');
		expect(JSON.stringify(result?.blocks)).not.toContain('{{');
	});

	it('should use this project\'s numbers only when all of them are known', () => {
		const article = findArticle([packWith({ 'guide/drop.md': DROP })], 'drop');
		if (article == null) {
			throw new Error('No article');
		}
		const both = articleBlocks(article, [
			{ name: 'current', value: 10, unit: 'A' },
			{ name: 'one-way length', value: 5.4, unit: 'm' }
		]);
		expect(both.isProject).toBe(true);
		expect(JSON.stringify(both.blocks)).toContain('x = 10 A + 5.4 m');

		const one = articleBlocks(article, [{ name: 'current', value: 10, unit: 'A' }]);
		expect(one.isProject).toBe(false);
		expect(JSON.stringify(one.blocks)).toContain('x = 3 A + 2 m');
	});

	it('should search titles and bodies, title matches first, with a snippet', () => {
		const articles = guideArticles([packWith({ 'guide/drop.md': DROP, 'guide/about-drop.md': '# Notes\n\nMentions drop here.\n' })]);
		expect(searchArticles(articles, 'drop')[0]?.id).toBe('drop');
		expect(searchArticles(articles, 'carries').map((one) => one.id)).toEqual(['drop']);
		expect(searchArticles(articles, 'nothing like this')).toEqual([]);
		expect(searchArticles(articles, '')).toHaveLength(2);
		const [found] = searchArticles(articles, 'carries');
		expect(found != null ? snippetOf(found, 'carries') : null).toContain('carries 3 a');
	});
});
