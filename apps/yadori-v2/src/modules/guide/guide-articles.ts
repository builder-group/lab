import type { TCore } from '@/environment/core';
import { humanise } from '@/modules/inspector/format';
import { fillPlaceholders, parseGuideArticle, type TGuideFrontMatter, type TGuideWorkingValue } from './guide-front-matter';
import { inlineText, parseMarkdown, type TBlock } from './markdown';

export interface TGuideArticle {
	/** The formula or rule ID it explains, from its file name */
	id: string;
	title: string;
	summary: string | null;
	group: string | null;
	related: string[];
	sources: TGuideFrontMatter['sources'];
	placeholders: TGuideFrontMatter['placeholders'];
	/** The Markdown after the front matter, with its `{{name}}` placeholders still in */
	body: string;
	packId: string;
	packName: string;
	packVersion: string;
	/** Plain text with the example values in, for search */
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
		// A pack's article with no usable front matter still reads, named by its heading or file
		const [isParsed, , parsed] = parseGuideArticle(text);
		const body = isParsed ? parsed.body : text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
		const frontMatter = isParsed ? parsed.frontMatter : null;
		const placeholders = frontMatter?.placeholders ?? {};
		const heading = parseMarkdown(body).find((block) => block.type === 'heading' && block.level === 1);
		return {
			id,
			title: frontMatter?.title ?? (heading?.type === 'heading' ? inlineText(heading.children) : humanise(id)),
			summary: frontMatter?.summary ?? null,
			group: frontMatter?.group ?? null,
			related: frontMatter?.related ?? [],
			sources: frontMatter?.sources ?? [],
			placeholders,
			body,
			packId: pack.manifest.id,
			packName: pack.manifest.name,
			packVersion: pack.manifest.version,
			text: fillPlaceholders(body, placeholders).text.toLowerCase()
		};
	});
	articleCache.set(pack, articles);
	return articles;
}

/** The blocks of an article with numbers in, without the title it already shows. `isProject` says they are this project's. */
export function articleBlocks(article: TGuideArticle, working: TGuideWorkingValue[]): { blocks: TBlock[]; isProject: boolean; hasNumbers: boolean } {
	const { text, isProject } = fillPlaceholders(article.body, article.placeholders, working);
	const blocks = parseMarkdown(text).filter((block) => block.type !== 'heading' || block.level !== 1);
	return { blocks, isProject, hasNumbers: /\{\{/.test(article.body) };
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
