import { useCompute, useFeatureState } from 'feature-react/state';
import {
	Bot,
	FileInput,
	FilePlus,
	FileText,
	FolderOpen,
	History,
	Info,
	Link2,
	Monitor,
	Moon,
	Palette,
	PanelLeft,
	PanelRight,
	Save,
	Search,
	Sun,
	SunMedium,
	Table2,
	TableOfContents,
	type LucideIcon
} from 'lucide-react';
import React from 'react';
import { copyText, Dialog, DialogContent, Kbd, Spinner, useTheme, type TTheme } from '@/components';
import { commands as host, isNative, type SearchHit } from '@/environment';
import { cn, rankMatch } from '@/lib';
import {
	IconGlyph,
	isPeekClick,
	isTemplatePath,
	pageAncestors,
	pageTitle,
	useWorkspace,
	type TAncestor
} from '../workspace';
import { IMPORT_REPORT, palettePages, rankPages } from './palette-pages';
import type { ShellCx } from './ShellCx';
import { snippetText } from './snippet-text';

/** ⌘K: jump to any page, search page text or run a command by typing a few letters */
export const CommandPalette: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const isOpen = useFeatureState(shell.$isPaletteOpen);
	return (
		<Dialog open={isOpen} onOpenChange={(open) => shell.$isPaletteOpen.set(open)}>
			<DialogContent size="palette" aria-label="Search">
				{/* Mounted while open, so every opening starts with an empty query */}
				<PaletteBody shell={shell} />
			</DialogContent>
		</Dialog>
	);
};

const PaletteBody: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const workspace = useWorkspace();
	const { setTheme } = useTheme();
	const files = useFeatureState(workspace.$files);
	const icons = useFeatureState(workspace.$icons);
	const tree = useFeatureState(workspace.$tree);
	const recent = useFeatureState(workspace.$recent);
	const hasDaily = useCompute(workspace.repeats.$today, (today) => today != null);
	const openPage = useCompute(workspace.$openPath, (path) =>
		path?.endsWith('.md') === true ? path : null
	);
	const isPanelOpen = useCompute(shell.$pagePanel, (panel) => panel.isOpen);
	const [query, setQuery] = React.useState('');
	// The field shows each key at once, and the results follow when React has time
	const shownQuery = React.useDeferredValue(query);
	const [index, setIndex] = React.useState(0);
	const listRef = React.useRef<HTMLDivElement>(null);
	const { hits, isSearching } = useTextSearch(query);
	const pages = React.useMemo(() => palettePages(files), [files]);

	// Rows are made only for what shows, never for every page on a key
	const pageItem = React.useMemo(() => {
		const paths = new Set(files.map((f) => f.path));
		const exists = (path: string): boolean => paths.has(path);
		return (path: string, id = path): TItem => ({
			id,
			icon: path.endsWith('.md') ? FileText : Table2,
			path,
			pageIcon: icons[path],
			ancestors: pageAncestors(path, tree, exists),
			label: pageTitle(path),
			run: () => workspace.open(path)
		});
	}, [files, tree, icons, workspace]);

	const commands = React.useMemo(
		(): TItem[] => [
			...(hasDaily
				? [
						{
							id: 'today',
							icon: Sun,
							label: 'Open today’s page',
							hint: '⌘J',
							run: () => void workspace.openToday()
						}
					]
				: []),
			{
				id: 'new',
				icon: FilePlus,
				label: 'New page',
				hint: '⌘N',
				run: () => void workspace.createPage('')
			},
			{
				id: 'save',
				icon: Save,
				label: 'Save version',
				hint: '⌘S',
				run: () => void workspace.versions.save()
			},
			{
				id: 'source-control',
				icon: History,
				label: 'Versions',
				hint: '⇧⌘G',
				keywords: ['source control', 'changes', 'history', 'review'],
				run: () => shell.showTab('versions', 'changes')
			},
			{
				id: 'connect',
				icon: Bot,
				label: 'Connect an agent',
				run: () => shell.$isConnectOpen.set(true)
			},
			{
				id: 'import-notion',
				icon: FileInput,
				label: 'Import from Notion…',
				run: () => shell.$isImportOpen.set(true)
			},
			{
				id: 'sidebar',
				icon: PanelLeft,
				label: 'Toggle sidebar',
				hint: '⌘\\',
				run: () => shell.toggleSidebar()
			},
			// The open page's panel and file, found by typing
			...(openPage != null
				? [
						{
							id: 'page-info',
							icon: Info,
							label: 'Show page info',
							hint: '⇧⌘I',
							keywords: ['properties', 'backlinks', 'linked from', 'history', 'words'],
							isSearchOnly: true,
							run: () => shell.showPagePanel('info')
						},
						{
							id: 'page-contents',
							icon: TableOfContents,
							label: 'Show contents',
							keywords: ['outline', 'headings', 'table of contents'],
							isSearchOnly: true,
							run: () => shell.showPagePanel('contents')
						},
						...(isPanelOpen
							? [
									{
										id: 'page-panel-hide',
										icon: PanelRight,
										label: 'Hide panel',
										isSearchOnly: true,
										run: () => shell.hidePagePanel()
									}
								]
							: []),
						{
							id: 'copy-path',
							icon: Link2,
							label: 'Copy path',
							isSearchOnly: true,
							run: () => copyText(`${workspace.root}/${openPage}`, 'path')
						},
						...(isNative
							? [
									{
										id: 'reveal',
										icon: FolderOpen,
										label: 'Reveal in Finder',
										isSearchOnly: true,
										run: () => void host.revealInFinder(workspace.root, openPage)
									}
								]
							: [])
					]
				: []),
			// Only found by typing, so they don't crowd the list
			...THEMES.map(({ theme, label, icon }) => ({
				id: `theme-${theme}`,
				icon,
				label,
				keywords: ['theme', 'dark mode', 'light mode'],
				isSearchOnly: true,
				run: () => setTheme(theme)
			})),
			// The component gallery, for comparing with Capy's /design page in a development build
			...(import.meta.env.DEV
				? [
						{
							id: 'design',
							icon: Palette,
							label: 'Design system',
							isSearchOnly: true,
							run: () => shell.$isDesignOpen.set(true)
						}
					]
				: [])
		],
		[hasDaily, workspace, shell, setTheme, openPage, isPanelOpen]
	);

	const groups = React.useMemo((): TGroup[] => {
		if (shownQuery.trim() === '') {
			const listed = new Set(pages.map((page) => page.path));
			const recentItems = recent
				.filter((path) => listed.has(path))
				.slice(0, RECENT_COUNT)
				.map((path) => pageItem(path, `recent:${path}`));
			const all: TGroup[] = [
				{ label: 'Recent', items: recentItems },
				{ label: 'Commands', items: commands.filter((c) => c.isSearchOnly !== true) },
				{ label: 'Pages', items: pages.slice(0, LIST_LIMIT).map((page) => pageItem(page.path)) }
			];
			return all.filter((group) => group.items.length > 0);
		}
		const matchingPages = rankPages(pages, shownQuery, LIST_LIMIT).map(
			({ path, positions }): TItem => ({ ...pageItem(path), matches: positions })
		);
		const shown = new Set(matchingPages.map((item) => item.id));
		// Pages whose text matches come last, unless their name already matched
		const byText = hits
			.filter(
				(hit) => !shown.has(hit.path) && hit.path !== IMPORT_REPORT && !isTemplatePath(hit.path)
			)
			.map((hit): TItem => ({ ...pageItem(hit.path, `text:${hit.path}`), snippet: hit.snippet }));
		const all: TGroup[] = [
			{ label: 'Pages', items: matchingPages },
			{ label: 'Commands', items: rankCommands(commands, shownQuery) },
			{ label: 'In page text', items: byText }
		];
		return all.filter((group) => group.items.length > 0);
	}, [pages, pageItem, commands, recent, shownQuery, hits]);

	const items = React.useMemo(() => groups.flatMap((group) => group.items), [groups]);

	// MARK: - Actions

	// ⌥ opens a page in the side peek, as ⌥-click on a link does
	const run = (item: TItem | undefined, isPeek = false): void => {
		if (item == null) {
			return;
		}
		shell.$isPaletteOpen.set(false);
		if (isPeek && item.path?.endsWith('.md') === true) {
			workspace.peekPage(item.path);
		} else {
			item.run();
		}
	};

	const move = (step: number): void => {
		const next = Math.max(0, Math.min(items.length - 1, index + step));
		setIndex(next);
		listRef.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: 'nearest' });
	};

	// MARK: - UI

	const starts = groups.map((_group, i) =>
		groups.slice(0, i).reduce((sum, group) => sum + group.items.length, 0)
	);
	return (
		<>
			<div className="border-border-1 flex h-12 shrink-0 items-center gap-2.5 border-b-[0.5px] px-4">
				<Search aria-hidden className="text-icon-muted size-(--icon-base) shrink-0" />
				<input
					autoFocus
					value={query}
					onChange={(e) => {
						setQuery(e.target.value);
						setIndex(0);
					}}
					onKeyDown={(e) => {
						if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
							e.preventDefault();
							move(e.key === 'ArrowDown' ? 1 : -1);
						}
						if (e.key === 'Enter') {
							e.preventDefault();
							run(items[index], e.altKey);
						}
					}}
					placeholder="Search pages or type a command"
					aria-label="Search pages or type a command"
					className="text-foreground placeholder:text-muted-foreground-3 h-full w-full min-w-0 flex-1 bg-transparent text-sm font-normal outline-none"
				/>
				{isSearching ? <Spinner /> : null}
			</div>
			<div
				ref={listRef}
				className="max-h-[min(400px,60vh)] min-h-0 flex-1 scroll-py-1.5 overflow-y-auto p-1.5"
			>
				{!items.length ? (
					<p className="text-muted-foreground-2 px-2 py-10 text-center text-sm">
						{isSearching ? 'Searching…' : 'No matches'}
					</p>
				) : null}
				{groups.map((group, g) => (
					<div
						key={group.label}
						role="group"
						aria-label={group.label}
						className="flex flex-col gap-px"
					>
						<p className="text-muted-foreground-2 flex min-h-7 items-center px-2.5 text-xs font-medium">
							{group.label}
						</p>
						{group.items.map((item, i) => {
							const itemIndex = (starts[g] ?? 0) + i;
							return (
								<PaletteRow
									key={item.id}
									item={item}
									index={itemIndex}
									isActive={itemIndex === index}
									onHover={setIndex}
									onRun={run}
								/>
							);
						})}
					</div>
				))}
			</div>
			<div className="border-border-1 text-muted-foreground-2 flex h-10 shrink-0 items-center gap-4 border-t-[0.5px] px-4 text-xs">
				<span className="flex items-center gap-1">
					<Kbd>↑</Kbd>
					<Kbd>↓</Kbd>
					<span className="ml-0.5">Navigate</span>
				</span>
				<span className="flex items-center gap-1.5">
					<Kbd>↵</Kbd>
					Open
				</span>
				<span className="flex items-center gap-1.5">
					<Kbd>esc</Kbd>
					Close
				</span>
			</div>
		</>
	);
};

/** 32px rows like Capy's command menu, and two lines for a match in a page's text, with its snippet */
const PaletteRow: React.FC<TPaletteRowProps> = (props) => {
	const { item, index, isActive, onHover, onRun } = props;
	const Icon = item.icon;
	const hasSnippet = item.snippet != null;
	return (
		<button
			type="button"
			data-index={index}
			onMouseMove={() => !isActive && onHover(index)}
			onClick={(e) => onRun(item, isPeekClick(e))}
			className={cn(
				'flex w-full shrink-0 items-center gap-2.5 rounded-(--radius-overlay) px-2.5 text-left outline-none',
				hasSnippet ? 'min-h-12 py-1.5' : 'h-8',
				isActive && 'bg-popover-hover'
			)}
		>
			{item.pageIcon != null && item.path != null ? (
				<IconGlyph
					icon={item.pageIcon}
					owner={item.path}
					className={cn(hasSnippet && 'mt-px self-start')}
				/>
			) : (
				<Icon
					className={cn(
						'text-icon-muted size-(--icon-row) shrink-0',
						hasSnippet && 'mt-px self-start'
					)}
				/>
			)}
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="flex min-w-0 items-center gap-2">
					<Highlighted
						text={item.label}
						positions={item.matches}
						className="text-foreground shrink-0 truncate text-sm"
					/>
					{item.ancestors != null && item.ancestors.length > 0 ? (
						<PathTrail ancestors={item.ancestors} />
					) : null}
				</span>
				{item.snippet != null ? <Snippet text={item.snippet} /> : null}
			</span>
			{item.hint != null ? <Kbd>{item.hint}</Kbd> : null}
		</button>
	);
};

/**
 * A page's last two ancestors, muted, such as "… / Cycles & Reviews / Daily", fading out at the end when even those
 * don't fit, so a deep page reads by where it is rather than as a row of cut-off names
 */
const PathTrail: React.FC<{ ancestors: TAncestor[] }> = (props) => {
	const { ancestors } = props;
	const shown = ancestors.slice(-2).map((ancestor) => ancestor.title);
	const trail = [...(ancestors.length > 2 ? ['…'] : []), ...shown].join(' / ');
	return (
		<span
			title={ancestors.map((ancestor) => ancestor.title).join(' / ')}
			className="text-muted-foreground-2 mask-fade-r min-w-0 overflow-hidden text-xs whitespace-nowrap"
		>
			{trail}
		</span>
	);
};

/** Text with the characters at `positions` in bold, as the query matched them */
const Highlighted: React.FC<{ text: string; positions?: number[]; className?: string }> = (
	props
) => {
	const { text, positions, className } = props;
	if (positions == null || !positions.length) {
		return <span className={className}>{text}</span>;
	}
	const marked = new Set(positions);
	const runs: { text: string; isMatch: boolean }[] = [];
	for (const [i, char] of text.split('').entries()) {
		const isMatch = marked.has(i);
		const last = runs.at(-1);
		if (last?.isMatch === isMatch) {
			last.text += char;
		} else {
			runs.push({ text: char, isMatch });
		}
	}
	return (
		<span className={className}>
			{runs.map((run, i) =>
				run.isMatch ? (
					// Runs have no identity beyond their order
					// eslint-disable-next-line @eslint-react/no-array-index-key
					<mark key={i} className="text-foreground bg-transparent font-bold">
						{run.text}
					</mark>
				) : (
					run.text
				)
			)}
		</span>
	);
};

interface TPaletteRowProps {
	item: TItem;
	index: number;
	isActive: boolean;
	onHover: (index: number) => void;
	onRun: (item: TItem, isPeek: boolean) => void;
}

interface TGroup {
	label: string;
	items: TItem[];
}

interface TItem {
	id: string;
	icon: LucideIcon;
	/** The page or database it opens */
	path?: string;
	/** The page's `icon:`, shown instead of `icon` */
	pageIcon?: string;
	/** The folders above the page, shown muted after its title */
	ancestors?: TAncestor[];
	label: string;
	/** Characters of the label the query matched */
	matches?: number[];
	/** Text around a match inside the page */
	snippet?: string;
	hint?: string;
	/** Other words a command is found by, such as "changes" for Source control */
	keywords?: string[];
	/** Shown only for a matching query, not in the full list */
	isSearchOnly?: boolean;
	run: () => void;
}

// Recent pages shown before typing, and pages listed at most, so a big workspace still opens the palette at once
const RECENT_COUNT = 5;
const LIST_LIMIT = 60;

/**
 * Commands whose name matches, best first, then those found by one of their other words, so "chang" finds Source
 * control as Notion finds settings by what they do
 */
function rankCommands(commands: TItem[], query: string): TItem[] {
	return commands
		.flatMap((item) => {
			const found = rankMatch(item.label, query, { scattered: true });
			if (found != null) {
				return [{ item: { ...item, matches: found.positions }, score: found.score }];
			}
			const byKeyword = (item.keywords ?? []).some((word) => rankMatch(word, query) != null);
			// Below every match by name
			return byKeyword ? [{ item, score: -1 }] : [];
		})
		.sort((a, b) => b.score - a.score)
		.map((s) => s.item);
}

const THEMES: { theme: TTheme; label: string; icon: LucideIcon }[] = [
	{ theme: 'light', label: 'Light appearance', icon: SunMedium },
	{ theme: 'dark', label: 'Dark appearance', icon: Moon },
	{ theme: 'system', label: 'System appearance', icon: Monitor }
];

// Short enough to feel instant, long enough not to query on every key while typing fast
const SEARCH_DELAY_MS = 80;

/** Pages whose text, title or properties contain the words, from the index */
function useTextSearch(query: string): { hits: SearchHit[]; isSearching: boolean } {
	const workspace = useWorkspace();
	const [result, setResult] = React.useState<{ query: string; hits: SearchHit[] }>({
		query: '',
		hits: []
	});
	const text = query.trim();

	React.useEffect(() => {
		if (text.length < 2) {
			return;
		}
		let isCurrent = true;
		const timer = window.setTimeout(() => {
			workspace
				.search(text)
				.catch((error: unknown) => {
					console.error(error);
					return [];
				})
				.then((hits) => {
					if (isCurrent) {
						setResult({ query: text, hits });
					}
				});
		}, SEARCH_DELAY_MS);
		return () => {
			isCurrent = false;
			window.clearTimeout(timer);
		};
	}, [workspace, text]);

	if (text.length < 2) {
		return { hits: [], isSearching: false };
	}
	// Only hits for exactly this text show, so Enter never opens a result of an earlier query
	const isSearching = result.query !== text;
	return { hits: isSearching ? [] : result.hits, isSearching };
}

// Marks around matched words in a search snippet, see SearchHit
const MATCH_START = '\u0002';
const MATCH_END = '\u0003';

/** A search snippet on one line, with the matched words highlighted */
const Snippet: React.FC<{ text: string }> = (props) => {
	const { text } = props;
	const parts = snippetText(text)
		.split(MATCH_END)
		.flatMap((chunk) => {
			const [before = '', match] = chunk.split(MATCH_START);
			return match == null ? [before] : [before, MATCH_START + match];
		});
	return (
		<span className="text-muted-foreground-2 min-w-0 truncate text-xs">
			{parts.map((part, i) =>
				part.startsWith(MATCH_START) ? (
					// Parts have no identity beyond their order
					// eslint-disable-next-line @eslint-react/no-array-index-key
					<mark key={i} className="text-foreground bg-warning/30 rounded-[2px] px-px">
						{part.slice(1)}
					</mark>
				) : (
					part
				)
			)}
		</span>
	);
};
