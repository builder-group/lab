import { useFeatureState } from 'feature-react/state';
import {
	Bot,
	CalendarRange,
	FileInput,
	FilePlus,
	FileText,
	Monitor,
	Moon,
	Palette,
	PanelLeft,
	Save,
	Sun,
	SunMedium,
	Table2,
	type LucideIcon
} from 'lucide-react';
import React from 'react';
import { Dialog, DialogContent, Kbd, Spinner, useTheme, type TTheme } from '@/components';
import type { TSearchHit } from '@/environment';
import { cn } from '@/lib';
import {
	DATABASE_FILE,
	IconGlyph,
	pageAncestors,
	pageTitle,
	parentPath,
	useWorkspace,
	type TAncestor
} from '../workspace';
import { importFromNotion } from './import-notion';
import type { ShellCx } from './ShellCx';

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
	const [query, setQuery] = React.useState('');
	const [index, setIndex] = React.useState(0);
	const listRef = React.useRef<HTMLDivElement>(null);
	const { hits, isSearching } = useTextSearch(query);

	const groups = React.useMemo((): TGroup[] => {
		const commands: TItem[] = [
			{ id: 'today', icon: Sun, label: 'Today', hint: '⌘J', run: () => void workspace.openToday() },
			{
				id: 'review',
				icon: CalendarRange,
				label: 'Weekly review',
				run: () => void workspace.openWeeklyReview()
			},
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
				id: 'connect',
				icon: Bot,
				label: 'Connect an agent',
				run: () => shell.$isConnectOpen.set(true)
			},
			{
				id: 'import-notion',
				icon: FileInput,
				label: 'Import from Notion…',
				run: () => void importFromNotion(workspace)
			},
			{
				id: 'sidebar',
				icon: PanelLeft,
				label: 'Toggle sidebar',
				hint: '⌘\\',
				run: () => shell.toggleSidebar()
			},
			// Only found by typing, so they don't crowd the list
			...THEMES.map(({ theme, label, icon }) => ({
				id: `theme-${theme}`,
				icon,
				label,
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
		];
		const exists = (path: string): boolean => files.some((f) => f.path === path);
		const pageItem = (path: string, id = path): TItem => ({
			id,
			icon: path.endsWith('.md') ? FileText : Table2,
			path,
			pageIcon: icons[path],
			ancestors: pageAncestors(path, tree, exists),
			label: pageTitle(path),
			run: () => workspace.open(path)
		});
		const databases = files
			.filter((f) => f.path.endsWith(`/${DATABASE_FILE}`))
			.map((f) => parentPath(f.path));
		const paths = [
			...databases,
			...files.filter((f) => !f.isDir && f.path.endsWith('.md')).map((f) => f.path)
		];
		if (query.trim() === '') {
			const recentItems = recent
				.filter((path) => paths.includes(path))
				.slice(0, RECENT_COUNT)
				.map((path) => pageItem(path, `recent:${path}`));
			const all: TGroup[] = [
				{ label: 'Recent', items: recentItems },
				{ label: 'Commands', items: commands.filter((c) => c.isSearchOnly !== true) },
				{ label: 'Pages', items: paths.slice(0, LIST_LIMIT).map((path) => pageItem(path)) }
			];
			return all.filter((group) => group.items.length > 0);
		}
		const byScore = (list: TItem[]): TItem[] =>
			list
				.flatMap((item) => {
					const found =
						match(item.label, query) ??
						scaled(match((item.ancestors ?? []).map((a) => a.title).join(' / '), query, false));
					return found == null ? [] : [{ item: { ...item, matches: found.positions }, ...found }];
				})
				.sort((a, b) => b.score - a.score)
				.map((s) => s.item);
		const matchingPages = byScore(paths.map((path) => pageItem(path))).slice(0, LIST_LIMIT);
		// Pages whose text matches come last, unless their name already matched
		const shown = new Set(matchingPages.map((item) => item.id));
		const byText = hits
			.filter((hit) => !shown.has(hit.path))
			.map((hit): TItem => ({ ...pageItem(hit.path, `text:${hit.path}`), snippet: hit.snippet }));
		const all: TGroup[] = [
			{ label: 'Pages', items: matchingPages },
			{ label: 'Commands', items: byScore(commands) },
			{ label: 'In page text', items: byText }
		];
		return all.filter((group) => group.items.length > 0);
	}, [files, icons, tree, recent, query, hits, workspace, shell, setTheme]);

	const items = React.useMemo(() => groups.flatMap((group) => group.items), [groups]);

	// MARK: - Actions

	const run = (item: TItem | undefined): void => {
		if (item == null) {
			return;
		}
		shell.$isPaletteOpen.set(false);
		item.run();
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
			<div className="flex h-11 shrink-0 items-center gap-2.5 px-4">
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
							run(items[index]);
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
			onClick={() => onRun(item)}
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
						'text-icon-muted size-(--icon-base) shrink-0',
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

/** A page's ancestors, muted, each with its icon */
const PathTrail: React.FC<{ ancestors: TAncestor[] }> = (props) => {
	const { ancestors } = props;
	const workspace = useWorkspace();
	const icons = useFeatureState(workspace.$icons);
	return (
		<span className="text-muted-foreground-2 flex min-w-0 items-center gap-1 overflow-hidden text-xs whitespace-nowrap">
			{ancestors.map((ancestor, i) => {
				const owner = ancestor.target ?? ancestor.folder;
				const icon = icons[owner];
				return (
					<React.Fragment key={ancestor.folder}>
						{i > 0 ? <span className="text-muted-foreground-3">/</span> : null}
						<span className="flex min-w-0 shrink items-center gap-1">
							{icon != null ? (
								<IconGlyph icon={icon} owner={owner} className="size-3 text-[11px]" />
							) : null}
							<span className="truncate">{ancestor.title}</span>
						</span>
					</React.Fragment>
				);
			})}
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
	onRun: (item: TItem) => void;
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
	/** Shown only for a matching query, not in the full list */
	isSearchOnly?: boolean;
	run: () => void;
}

// Recent pages shown before typing, and pages listed at most, so a big workspace still opens the palette at once
const RECENT_COUNT = 5;
const LIST_LIMIT = 60;

const THEMES: { theme: TTheme; label: string; icon: LucideIcon }[] = [
	{ theme: 'light', label: 'Light appearance', icon: SunMedium },
	{ theme: 'dark', label: 'Dark appearance', icon: Moon },
	{ theme: 'system', label: 'System appearance', icon: Monitor }
];

// Short enough to feel instant, long enough not to query on every key while typing fast
const SEARCH_DELAY_MS = 120;

/** Pages whose text, title or properties contain the words, from the index */
function useTextSearch(query: string): { hits: TSearchHit[]; isSearching: boolean } {
	const workspace = useWorkspace();
	const [result, setResult] = React.useState<{ query: string; hits: TSearchHit[] }>({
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

// Marks around matched words in a search snippet, see TSearchHit
const MATCH_START = '\u0002';
const MATCH_END = '\u0003';

/** A search snippet with the matched words highlighted, without Markdown symbols */
const Snippet: React.FC<{ text: string }> = (props) => {
	const { text } = props;
	const parts = text
		.replace(/^\s*(#{1,6}|[-*+]\s+\[[ xX]\]|[-*+]|\d+\.)\s+/gm, '')
		.replace(/[*_`]+/g, '')
		// A page link as the text it shows; match marks may sit inside it
		.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
		.replace(/<\/?(?:details|summary)[^>]*>/gi, ' ')
		.replace(/^\s*>\s?(?:\[![\w-]+\][+-]?)?/gm, '')
		.replace(/\s+/g, ' ')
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
					<mark key={i} className="text-foreground bg-attention/15 rounded-[2px] px-px">
						{part.slice(1)}
					</mark>
				) : (
					part
				)
			)}
		</span>
	);
};

interface TMatch {
	score: number;
	/** Indexes of the matched characters */
	positions: number[];
}

/**
 * How well `query` matches `text`: the query as one run scores most, at the start or a word's start more, then,
 * when `isFuzzy`, its letters in order, earlier and consecutive ones counting more. `null` when it doesn't match.
 */
function match(text: string, query: string, isFuzzy = true): TMatch | null {
	const haystack = text.toLowerCase();
	const needle = query.toLowerCase().trim();
	if (needle === '') {
		return null;
	}
	const at = haystack.indexOf(needle);
	if (at >= 0) {
		const isWordStart = at === 0 || /[\s\-_/([]/.test(haystack[at - 1] ?? '');
		return {
			score: 1000 + (at === 0 ? 300 : isWordStart ? 200 : 0) - at,
			positions: Array.from({ length: needle.length }, (_, i) => at + i)
		};
	}
	if (!isFuzzy) {
		return null;
	}
	const positions: number[] = [];
	let total = 0;
	let position = 0;
	let streak = 0;
	for (const char of needle.replace(/\s+/g, '')) {
		const found = haystack.indexOf(char, position);
		if (found < 0) {
			return null;
		}
		streak = found === position ? streak + 1 : 0;
		total += 1 + streak * 2 + (found === 0 ? 3 : 0);
		positions.push(found);
		position = found + 1;
	}
	return { score: total, positions };
}

/** A match in a page's ancestors ranks below matches in titles and marks nothing in the title */
function scaled(found: TMatch | null): TMatch | null {
	return found == null ? null : { score: found.score / 4, positions: [] };
}
