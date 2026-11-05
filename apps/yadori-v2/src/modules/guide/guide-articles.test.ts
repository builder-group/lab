import { describe, expect, it } from 'vitest';
import { samplePack } from '@/test-packs';
import { findArticle, guideArticles, searchArticles, snippetOf } from './guide-articles';

describe('guide articles', () => {
	it('should load articles from a real pack, named by their file', () => {
		const articles = guideArticles([samplePack()]);
		const article = findArticle([samplePack()], 'voltage-drop');
		expect(articles.map((one) => one.id).sort()).toEqual(['not-verified', 'roll-plan', 'voltage-drop']);
		expect(article?.title).toBe('Voltage drop');
		expect(article?.group).toBe('Electrical');
		expect(article?.blocks.some((block) => block.type === 'code' && block.language === 'formula')).toBe(true);
	});

	it('should say no article for an unknown ID', () => {
		expect(findArticle([samplePack()], 'ghost')).toBeNull();
		expect(findArticle([samplePack()], null)).toBeNull();
	});

	it('should search titles and bodies, title matches first', () => {
		const articles = guideArticles([samplePack()]);
		expect(searchArticles(articles, 'roll')[0]?.id).toBe('roll-plan');
		expect(searchArticles(articles, 'resistance').map((one) => one.id)).toEqual(['voltage-drop']);
		expect(searchArticles(articles, 'nothing like this')).toEqual([]);
		expect(searchArticles(articles, '')).toHaveLength(3);
	});

	it('should give a snippet around what was found', () => {
		const [article] = searchArticles(guideArticles([samplePack()]), 'resistance');
		expect(article != null ? snippetOf(article, 'resistance') : null).toContain('resistance');
	});
});
