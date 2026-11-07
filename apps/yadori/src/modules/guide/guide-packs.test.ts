import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { fillPlaceholders, parseGuideArticle, placeholderNames, type TGuideFrontMatter } from './guide-front-matter';

interface TArticle {
	packId: string;
	fileId: string;
	frontMatter: TGuideFrontMatter;
	body: string;
}

const PACKS = 'packs';
// Every formula the core names in `Working.formulaId`
const FORMULA_IDS = ['cable-sizing', 'current-capacity', 'device-minimum', 'far-end-fault', 'fuse-coordination', 'fuse-margin', 'interrupt-rating', 'short-circuit-withstand', 'voltage-drop', 'worst-pressure'];

function articleFiles(): { packId: string; fileId: string; text: string }[] {
	return readdirSync(PACKS).flatMap((packId) => {
		const folder = join(PACKS, packId, 'guide');
		if (!existsSync(folder)) {
			return [];
		}
		return readdirSync(folder)
			.filter((file) => file.endsWith('.md'))
			.map((file) => ({ packId, fileId: file.replace(/\.md$/, ''), text: readFileSync(join(folder, file), 'utf8') }));
	});
}

function ruleGuideIds(): string[] {
	return readdirSync(PACKS).flatMap((packId) => {
		const folder = join(PACKS, packId, 'rules');
		if (!existsSync(folder)) {
			return [];
		}
		return readdirSync(folder).flatMap((file) => {
			const rule = JSON.parse(readFileSync(join(folder, file), 'utf8')) as { params?: { guideId?: string } };
			return rule.params?.guideId != null ? [rule.params.guideId] : [];
		});
	});
}

describe('Guide articles', () => {
	const articles: TArticle[] = [];
	const ids = new Set<string>();

	beforeAll(() => {
		for (const file of articleFiles()) {
			const [isArticleOk, articleErr, article] = parseGuideArticle(file.text);
			if (!isArticleOk) {
				throw new Error(`${file.packId}/${file.fileId}: ${articleErr}`);
			}
			articles.push({ packId: file.packId, fileId: file.fileId, ...article });
			ids.add(article.frontMatter.id);
		}
	});

	it('should have articles in each pack that has knowledge to explain', () => {
		const packs = new Set(articles.map((article) => article.packId));

		expect(packs).toContain('electrical-eu');
		expect(packs).toContain('water-eu');
		expect(packs).toContain('gas-diesel');
	});

	it('should name each file after its ID, and use each ID once across packs', () => {
		const fileIds = articles.map((article) => article.fileId);

		expect(new Set(fileIds).size).toBe(fileIds.length);
		for (const article of articles) {
			expect(article.frontMatter.id).toBe(article.fileId);
		}
	});

	it('should open with a heading that matches the title', () => {
		for (const article of articles) {
			expect(article.body.trimStart().split('\n')[0], article.fileId).toBe(`# ${article.frontMatter.title}`);
		}
	});

	it('should only relate to and link to articles that exist', () => {
		for (const { fileId, frontMatter, body } of articles) {
			const links = [...body.matchAll(/\]\(guide:([^)]+)\)/g)].map((match) => match[1] ?? '');
			for (const target of [...frontMatter.related, ...links]) {
				expect(ids.has(target), `${fileId} points at ${target}`).toBe(true);
				expect(target, `${fileId} points at itself`).not.toBe(frontMatter.id);
			}
		}
	});

	it('should define every placeholder it uses, and use every placeholder it defines', () => {
		for (const { fileId, frontMatter, body } of articles) {
			const used = placeholderNames(body).sort();
			const defined = Object.keys(frontMatter.placeholders).sort();

			expect(used, fileId).toEqual(defined);
			expect(fillPlaceholders(body, frontMatter.placeholders).text, fileId).not.toMatch(/\{\{|\}\}/);
		}
	});

	it('should name where its content comes from, outside the articles about the app itself', () => {
		for (const { fileId, frontMatter } of articles) {
			if (frontMatter.group !== 'About the app') {
				expect(frontMatter.sources.length, fileId).toBeGreaterThan(0);
			}
		}
	});

	it('should link only to sources it declares or to other articles', () => {
		for (const { fileId, frontMatter, body } of articles) {
			const declared = new Set(frontMatter.sources.map((source) => source.link));
			for (const match of body.matchAll(/\]\((https:[^)\s]+)\)/g)) {
				expect(declared.has(match[1] ?? null), `${fileId} links to ${match[1] ?? ''}`).toBe(true);
			}
		}
	});

	it('should have an article for every formula and rule that links to one', () => {
		for (const id of [...FORMULA_IDS, ...ruleGuideIds()]) {
			expect(ids.has(id), `no article for ${id}`).toBe(true);
		}
	});

	it('should have a formula block with its example values in every formula article', () => {
		for (const id of FORMULA_IDS) {
			const article = articles.find((candidate) => candidate.fileId === id);

			expect(article?.body, id).toContain('```formula');
		}
	});

	it('should follow the writing rules', () => {
		for (const { fileId, frontMatter, body } of articles) {
			const prose = `${frontMatter.title} ${frontMatter.summary} ${body}`;

			expect(prose, fileId).not.toContain('—');
			expect(prose, fileId).not.toMatch(/\bis safe\b|\bare safe\b|\bsafe to\b/i);
		}
	});
});

describe('fillPlaceholders function', () => {
	const placeholders = {
		current: { label: 'Current', value: 20, unit: 'A', working: 'current' },
		area: { label: 'Cross-section', value: 4, unit: 'mm2', working: 'cross-section' }
	};

	it('should show the example values without a working', () => {
		const filled = fillPlaceholders('{{current}} on {{area}}', placeholders);

		expect(filled).toEqual({ text: '20 A on 4 mm²', isProject: false });
	});

	it("should show this project's numbers when every value is known", () => {
		const filled = fillPlaceholders('{{current}} on {{area}}', placeholders, [
			{ name: 'current', value: 7.5, unit: 'A' },
			{ name: 'cross-section', value: 6, unit: 'mm2' }
		]);

		expect(filled).toEqual({ text: '7.5 A on 6 mm²', isProject: true });
	});

	it('should stay on the example values when any value is missing', () => {
		const filled = fillPlaceholders('{{current}} on {{area}}', placeholders, [{ name: 'current', value: 7.5, unit: 'A' }]);

		expect(filled).toEqual({ text: '20 A on 4 mm²', isProject: false });
	});
});

describe('parseGuideArticle function', () => {
	it('should reject an article without the required fields', () => {
		const [isArticleOk] = parseGuideArticle('---\nid: only-an-id\n---\n# Title\n');

		expect(isArticleOk).toBe(false);
	});

	it('should reject an article without front matter', () => {
		const [isArticleOk] = parseGuideArticle('# Title\n');

		expect(isArticleOk).toBe(false);
	});
});
