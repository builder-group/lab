import type { TCore } from '@/environment/core';
import { humanise } from '@/modules/inspector/format';
import { inlineText, parseMarkdown, splitFrontMatter, type TBlock } from './markdown';

export interface TGuideArticle {
	/** The formula or rule ID it explains, from its file name */
	id: string;
	title: string;
	group: string | null;
	packId: string;
	packName: string;
	packVersion: string;
	blocks: TBlock[];
	/** Plain text, for search */
	text: string;
}

const articleCache = new WeakMap<TCore.Pack, TGuideArticle[]>();

function articlesOfPack(pack: TCore.Pack): TGuideArticle[] {
	const cached = articleCache.get(pack);
	if (cached != null) {
		return cached;
	}
	const articles = Object.entries(pack.guide ?? {}).map(([path, text]): TGuideArticle => {
		const id = path.replace(/^guide\//, '').replace(/\.md$/, '');
		const { meta, body } = splitFrontMatter(text);
		const blocks = parseMarkdown(body);
		const heading = blocks.find((block) => block.type === 'heading' && block.level === 1);
		return {
			id,
			title: heading?.type === 'heading' ? inlineText(heading.children) : humanise(id),
			group: meta['group'] ?? null,
			packId: pack.manifest.id,
			packName: pack.manifest.name,
			packVersion: pack.manifest.version,
			blocks: blocks.filter((block) => block !== heading),
			text: body.toLowerCase()
		};
	});
	articleCache.set(pack, articles);
	return articles;
}

/** Every article in the loaded packs. An ID in two packs shows the first, as with port kinds. */
export function guideArticles(packs: TCore.Pack[]): TGuideArticle[] {
	const seen = new Set<string>();
	return packs.flatMap(articlesOfPack).filter((article) => {
		if (seen.has(article.id)) {
			return false;
		}
		seen.add(article.id);
		return true;
	});
}

export function findArticle(packs: TCore.Pack[], id: string | null): TGuideArticle | null {
	return id != null ? (guideArticles(packs).find((article) => article.id === id) ?? null) : null;
}

export function searchArticles(articles: TGuideArticle[], query: string): TGuideArticle[] {
	const words = query.trim().toLowerCase().split(/\s+/).filter((word) => word !== '');
	if (!words.length) {
		return articles;
	}
	return articles
		.filter((article) => words.every((word) => article.title.toLowerCase().includes(word) || article.text.includes(word) || article.id.includes(word)))
		.sort((a, b) => Number(words.every((word) => b.title.toLowerCase().includes(word))) - Number(words.every((word) => a.title.toLowerCase().includes(word))));
}

/** A short piece of the article around the first word found */
export function snippetOf(article: TGuideArticle, query: string): string | null {
	const word = query.trim().toLowerCase().split(/\s+/)[0];
	if (word == null || word === '') {
		return null;
	}
	const text = article.text.replace(/[#*`|>[\]()]/g, ' ').replace(/\s+/g, ' ');
	const index = text.indexOf(word);
	if (index < 0) {
		return null;
	}
	const start = Math.max(0, index - 30);
	return `${start > 0 ? '…' : ''}${text.slice(start, index + 70).trim()}…`;
}
