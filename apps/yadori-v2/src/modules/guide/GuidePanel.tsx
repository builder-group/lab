import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { suggestionView, findingView, type TWorkingView } from '@/modules/inspector/analysis-fields';
import { formatWorkingValue } from '@/modules/inspector/format';
import { OutLink, SourceLine, TextField } from '@/modules/inspector/kit';
import { usePanels } from '@/modules/inspector/PanelsProvider';
import { connectionName, placementName } from '@/modules/parts/part-names';
import { useProjectCx } from '@/modules/project';
import { useShellCx } from '@/modules/shell';
import { articleBlocks, findArticle, guideArticles, searchArticles, snippetOf, type TGuideArticle } from './guide-articles';
import type { TBlock, TInline } from './markdown';

/** A calm reference beside the canvas: search, and articles from the packs, readable offline */
export const GuidePanel: React.FC<{ panel: { kind: 'guide'; articleId: string | null } }> = (props) => {
	const { panel } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const articles = React.useMemo(() => guideArticles(packs), [packs]);
	const article = findArticle(packs, panel.articleId);

	return (
		<div
			className="bg-canvas flex min-h-full flex-col"
			data-testid="guide-panel"
		>
			<Breadcrumb article={article} requestedId={panel.articleId} />
			{article != null ? (
				<ArticleView article={article} key={article.id} />
			) : (
				<FrontPage
					articles={articles}
					missingId={panel.articleId}
				/>
			)}
		</div>
	);
};

const Breadcrumb: React.FC<{ article: TGuideArticle | null; requestedId: string | null }> = (props) => {
	const { article, requestedId } = props;
	const { guide } = usePanels();
	const shell = useShellCx();
	const cameFrom = useFeatureState(shell.$guideReturn);

	return (
		<nav
			aria-label="Where you are in the Guide"
			className="border-line text-ui text-ink-2 @container flex h-[38px] shrink-0 items-center gap-1.5 border-b pr-10 pl-4"
			data-testid="guide-breadcrumb"
		>
			{cameFrom != null ? (
				<button
					className="text-ink hover:bg-hover -ml-1.5 mr-1 flex h-6 shrink-0 items-center rounded-sm px-1.5 font-medium"
					data-testid="guide-back"
					onClick={() => {
						shell.returnFromGuide();
					}}
					title="Back to the check (Esc)"
					type="button"
				>
					‹ Checks
				</button>
			) : null}
			<button
				className="text-left text-ink hover:underline font-medium"
				onClick={() => {
					guide.open(null);
				}}
				type="button"
			>
				Guide
			</button>
			{article?.group != null ? (
				// Short of room the article's own name is what says where you are
				<span className="hidden min-w-0 items-center gap-1.5 @[400px]:flex">
					<span aria-hidden>/</span>
					<span className="truncate">{article.group}</span>
				</span>
			) : null}
			{article != null ? (
				<>
					<span aria-hidden>/</span>
					<span className="truncate">{article.title}</span>
				</>
			) : requestedId != null ? (
				<>
					<span aria-hidden>/</span>
					<span className="mono-tabular truncate">{requestedId}</span>
				</>
			) : null}
		</nav>
	);
};

const FrontPage: React.FC<{ articles: TGuideArticle[]; missingId: string | null }> = (props) => {
	const { articles, missingId } = props;
	const { guide } = usePanels();
	const [query, setQuery] = React.useState('');
	const ref = React.useRef<HTMLInputElement>(null);

	React.useEffect(() => {
		ref.current?.focus({ preventScroll: true });
	}, []);

	const results = React.useMemo(() => searchArticles(articles, query), [articles, query]);
	const groups = React.useMemo(() => {
		const map = new Map<string, TGuideArticle[]>();
		for (const article of results) {
			const key = article.group ?? 'General';
			map.set(key, [...(map.get(key) ?? []), article]);
		}
		return [...map.entries()];
	}, [results]);

	return (
		<div className="flex flex-col gap-4 px-4 py-4">
			{missingId != null ? <p className="text-body text-ink-2">No article explains “{missingId}” yet.</p> : null}
			<TextField
				aria-label="Search the Guide"
				data-testid="guide-search"
				onChange={(event) => {
					setQuery(event.target.value);
				}}
				onKeyDown={(event) => {
					event.stopPropagation();
					const first = results[0];
					if (event.key === 'Enter' && first != null) {
						guide.open(first.id);
					} else if (event.key === 'Escape') {
						guide.close();
					}
				}}
				placeholder="Search the Guide"
				ref={ref}
				value={query}
			/>
			{!articles.length ? <p className="text-body text-ink-2">The loaded packs have no articles.</p> : null}
			{articles.length > 0 && !results.length ? <p className="text-body text-ink-2">Nothing in the Guide mentions “{query}”.</p> : null}
			{groups.map(([group, inGroup]) => (
				<section key={group}>
					<h2 className="text-label text-ink-2 mb-1 font-semibold">{group}</h2>
					{inGroup.map((article) => {
						const snippet = query.trim() !== '' ? snippetOf(article, query) : null;
						return (
							<button
								className="hover:bg-hover -mx-1.5 block w-[calc(100%+3*var(--spacing))] rounded-sm px-1.5 py-1.5 text-left"
								data-testid="guide-article-link"
								key={article.id}
								onClick={() => {
									guide.open(article.id);
								}}
								type="button"
							>
								<span className="text-body text-ink block">{article.title}</span>
								{snippet != null || article.summary != null ? <span className="text-ui text-ink-2 block truncate">{snippet ?? article.summary}</span> : null}
							</button>
						);
					})}
				</section>
			))}
		</div>
	);
};

// MARK: - Article

/** The working to show in an article: what it was opened from, or the first result in this project that rests on it */
function useProjectWorking(article: TGuideArticle): { about: string; working: TWorkingView } | null {
	const { guide } = usePanels();
	const project = useProjectCx();
	const context = useFeatureState(guide.$context);
	const analysis = useFeatureState(project.$analysis);
	const document = useFeatureState(project.$document);

	if (context?.articleId === article.id) {
		return context;
	}
	for (const raw of analysis?.suggestions ?? []) {
		const suggestion = suggestionView(raw);
		if (suggestion.guideId === article.id && suggestion.working.formula != null) {
			const about = suggestion.runId != null ? connectionName(document, suggestion.runId) : suggestion.placementId != null ? placementName(document, suggestion.placementId) : '';
			return { about, working: suggestion.working };
		}
	}
	for (const raw of analysis?.findings ?? []) {
		const finding = findingView(raw);
		if (finding.guideId === article.id && finding.working.formula != null) {
			const runId = finding.runIds[0];
			return { about: runId != null ? connectionName(document, runId) : finding.title, working: finding.working };
		}
	}
	// An article on a method many results use, such as the design current: the first result that has all its numbers
	const names = Object.values(article.placeholders).map((placeholder) => placeholder.working);
	if (names.length > 0) {
		for (const raw of analysis?.suggestions ?? []) {
			const suggestion = suggestionView(raw);
			const values = [...suggestion.working.inputs, ...suggestion.working.numbers, ...(suggestion.working.deciding != null ? [suggestion.working.deciding] : [])];
			if (names.every((name) => values.some((value) => value.name === name && value.value != null))) {
				return { about: suggestion.runId != null ? connectionName(document, suggestion.runId) : '', working: suggestion.working };
			}
		}
	}
	return null;
}

const ArticleView: React.FC<{ article: TGuideArticle }> = (props) => {
	const { article } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const { guide } = usePanels();
	const working = useProjectWorking(article);

	const values = React.useMemo(() => (working != null ? [...working.working.inputs, ...working.working.numbers, ...(working.working.deciding != null ? [working.working.deciding] : [])] : []), [working]);
	const { blocks, isProject, hasNumbers } = React.useMemo(() => articleBlocks(article, values), [article, values]);

	// "In your project" follows the first formula, or heads the article if it has none
	const insertAfter = blocks.findIndex((block) => block.type === 'code');
	const related = article.related.flatMap((id) => {
		const other = findArticle(packs, id);
		return other != null ? [other] : [];
	});

	return (
		<article
			className="flex flex-col gap-3 px-4 pt-5 pb-8"
			data-testid="guide-article"
		>
			<h1 className="text-head text-ink font-semibold tracking-[var(--tracking-head)]">{article.title}</h1>
			{hasNumbers ? (
				<p
					className="text-ui text-ink-2"
					data-testid="guide-numbers-note"
				>
					{isProject ? 'The numbers below are from your project.' : 'The numbers below are an example, not your project.'}
				</p>
			) : null}
			{insertAfter < 0 && working != null ? <InYourProject {...working} /> : null}
			{blocks.map((block, index) => (
				<React.Fragment key={blockKey(block, index)}>
					<BlockView block={block} />
					{index === insertAfter && working != null ? <InYourProject {...working} /> : null}
				</React.Fragment>
			))}
			{article.sources.length > 0 ? (
				<section data-testid="guide-sources">
					<h2 className="text-title text-ink mt-3 mb-2 font-semibold tracking-[var(--tracking-title)]">Sources</h2>
					<ul className="flex flex-col gap-1.5">
						{article.sources.map((source) => (
							<li key={source.title}>
								<SourceLine source={{ title: `${source.publisher}: ${source.title}`, link: source.link, date: source.date, access: source.access, reading: source.reading, kind: null }} />
							</li>
						))}
					</ul>
				</section>
			) : null}
			{related.length > 0 ? (
				<section data-testid="guide-related">
					<h2 className="text-title text-ink mt-3 mb-1 font-semibold tracking-[var(--tracking-title)]">Related</h2>
					<ul className="flex flex-col">
						{related.map((other) => (
							<li key={other.id}>
								<button
									className="text-body text-ink hover:bg-hover -mx-1.5 w-[calc(100%+3*var(--spacing))] rounded-sm px-1.5 py-1 text-left"
									onClick={() => {
										guide.open(other.id);
									}}
									type="button"
								>
									{other.title}
								</button>
							</li>
						))}
					</ul>
				</section>
			) : null}
			<footer className="mono-tabular text-micro text-ink-2 mt-3">
				{article.id} · pack {article.packName} {article.packVersion}
			</footer>
		</article>
	);
};

/** This project's numbers, in the place the article explains them */
const InYourProject: React.FC<{ about: string; working: TWorkingView }> = (props) => {
	const { about, working } = props;

	return (
		<div
			className="border-accent-strong rounded-md border p-3"
			data-testid="in-your-project"
		>
			<div className="text-ui text-ink mb-1.5 font-semibold">In your project{about !== '' ? `: ${about}` : ''}</div>
			{working.formula != null ? <pre className="mono-tabular text-body text-ink break-words whitespace-pre-wrap">{working.formula}</pre> : null}
			{working.deciding != null ? (
				<p className="text-ui text-ink-2 mt-1.5">
					{working.deciding.name}: <span className="mono-tabular text-ink">{formatWorkingValue(working.deciding)}</span>
				</p>
			) : null}
			{working.inputs.length > 0 ? (
				<ul className="text-ui text-ink-2 mt-1.5 flex flex-col gap-0.5">
					{working.inputs.map((input) => (
						<li
							className="flex justify-between gap-3"
							key={input.name}
						>
							<span>{input.name}</span>
							<span className="mono-tabular text-ink">{formatWorkingValue(input)}</span>
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
};

/** Articles don't change while read, so a block's place names it */
function blockKey(block: TBlock, index: number): string {
	return `${block.type}-${String(index)}`;
}

const BlockView: React.FC<{ block: TBlock }> = (props) => {
	const { block } = props;

	switch (block.type) {
		case 'heading':
			return block.level <= 2 ? (
				<h2 className="text-title text-ink mt-3 font-semibold tracking-[var(--tracking-title)]">
					<Inlines inlines={block.children} />
				</h2>
			) : (
				<h3 className="text-body text-ink mt-2 font-semibold">
					<Inlines inlines={block.children} />
				</h3>
			);
		case 'paragraph':
			return (
				<p className="text-read text-ink">
					<Inlines inlines={block.children} />
				</p>
			);
		case 'list':
			return (
				<ul className={block.isOrdered ? 'text-read text-ink list-decimal pl-5' : 'text-read text-ink list-disc pl-5'}>
					{block.items.map((item, index) => (
						<li key={String(index)}>
							<Inlines inlines={item} />
						</li>
					))}
				</ul>
			);
		case 'code':
			return block.language === 'formula' ? (
				<pre
					className="bg-panel mono-tabular text-title text-ink rounded-md px-3 py-3 break-words whitespace-pre-wrap"
					data-testid="guide-formula"
				>
					{block.text}
				</pre>
			) : (
				<pre className="bg-panel mono-tabular text-ui text-ink rounded-md px-3 py-2 break-words whitespace-pre-wrap">{block.text}</pre>
			);
		case 'quote':
			return (
				<blockquote className="border-line-strong text-read text-ink-2 border-l-2 pl-3">
					<Inlines inlines={block.children} />
				</blockquote>
			);
		case 'table':
			return (
				<div className="overflow-x-auto">
					<table className="text-ui text-ink w-full border-collapse">
						<thead>
							<tr>
								{block.head.map((cell, index) => (
									<th
										className="border-line-strong text-ink-2 border-b py-1 pr-3 text-left align-bottom font-medium"
										key={String(index)}
									>
										<Inlines inlines={cell} />
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{block.rows.map((row, rowIndex) => (
								<tr key={String(rowIndex)}>
									{row.map((cell, index) => (
										<td
											className="border-line border-b py-1 pr-3 text-left align-top"
											key={String(index)}
										>
											<Inlines inlines={cell} />
										</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			);
		case 'rule':
			return <hr className="border-line" />;
	}
};

const Inlines: React.FC<{ inlines: TInline[] }> = (props) => {
	const { inlines } = props;
	const { guide } = usePanels();

	return (
		<>
			{inlines.map((inline, index) => {
				const key = String(index);
				switch (inline.type) {
					case 'text':
						return <React.Fragment key={key}>{inline.text}</React.Fragment>;
					case 'code':
						return (
							<code
								className="mono-tabular text-[0.92em]"
								key={key}
							>
								{inline.text}
							</code>
						);
					case 'strong':
						return (
							<strong
								className="font-semibold"
								key={key}
							>
								<Inlines inlines={inline.children} />
							</strong>
						);
					case 'em':
						return (
							<em key={key}>
								<Inlines inlines={inline.children} />
							</em>
						);
					case 'link':
						return inline.href.startsWith('guide:') ? (
							<button
								className="text-left text-ink underline underline-offset-2"
								key={key}
								onClick={() => {
									guide.open(inline.href.slice('guide:'.length));
								}}
								type="button"
							>
								<Inlines inlines={inline.children} />
							</button>
						) : (
							<OutLink
								className="text-read text-ink"
								href={inline.href}
								key={key}
							>
								<Inlines inlines={inline.children} />
							</OutLink>
						);
				}
			})}
		</>
	);
};
