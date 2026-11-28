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
	TextSearch,
	type LucideIcon
} from 'lucide-react';
import React from 'react';
import { Dialog, DialogContent, Kbd, Spinner, useTheme, type TTheme } from '@/components';
import type { TSearchHit } from '@/environment';
import { cn } from '@/lib';
import { DATABASE_FILE, EmojiIcon, pageTitle, parentPath, useWorkspace } from '../workspace';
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
		const databases = files
			.filter((f) => f.path.endsWith(`/${DATABASE_FILE}`))
			.map((f) => parentPath(f.path));
		const pages: TItem[] = [
			...databases.map((path) => ({
				id: path,
				icon: Table2,
				emoji: icons[path],
				label: pageTitle(path),
				detail: parentPath(path),
				run: () => workspace.open(path)
			})),
			...files
				.filter((f) => !f.isDir && f.path.endsWith('.md'))
				.map((f) => ({
					id: f.path,
					icon: FileText,
					emoji: icons[f.path],
					label: pageTitle(f.path),
					detail: parentPath(f.path),
					run: () => workspace.open(f.path)
				}))
		];
		if (query.trim() === '') {
			return [
				{ label: 'Commands', items: commands.filter((c) => c.isSearchOnly !== true) },
				{ label: 'Pages', items: pages }
			];
		}
		const byScore = (list: TItem[]): TItem[] =>
			list
				.map((item) => ({ item, score: score(`${item.label} ${item.detail ?? ''}`, query) }))
				.filter((s) => s.score > 0)
				.sort((a, b) => b.score - a.score)
				.map((s) => s.item);
		const matchingPages = byScore(pages);
		// Pages whose text matches come last, unless their name already matched
		const shown = new Set(matchingPages.map((item) => item.id));
		const byText = hits
			.filter((hit) => !shown.has(hit.path))
			.map((hit): TItem => ({
				id: `text:${hit.path}`,
				icon: TextSearch,
				emoji: icons[hit.path],
				label: pageTitle(hit.path),
				snippet: hit.snippet,
				run: () => workspace.open(hit.path)
			}));
		const all: TGroup[] = [
			{ label: 'Pages', items: matchingPages },
			{ label: 'Commands', items: byScore(commands) },
			{ label: 'In page text', items: byText }
		];
		return all.filter((group) => group.items.length > 0);
	}, [files, icons, query, hits, workspace, shell, setTheme]);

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

const PaletteRow: React.FC<TPaletteRowProps> = (props) => {
	const { item, index, isActive, onHover, onRun } = props;
	const Icon = item.icon;
	return (
		<button
			type="button"
			data-index={index}
			onMouseMove={() => !isActive && onHover(index)}
			onClick={() => onRun(item)}
			className={cn(
				'flex h-(--h-palette-row) w-full shrink-0 items-center gap-2.5 rounded-(--radius-overlay) px-2.5 text-left outline-none',
				isActive && 'bg-popover-hover'
			)}
		>
			{item.emoji != null ? (
				<EmojiIcon icon={item.emoji} />
			) : (
				<Icon className="text-icon-muted size-(--icon-base) shrink-0" />
			)}
			<span className="text-foreground shrink-0 truncate text-sm">{item.label}</span>
			{item.detail != null && item.detail !== '' ? (
				<span className="text-muted-foreground-2 min-w-0 truncate text-xs">{item.detail}</span>
			) : null}
			{item.snippet != null ? <Snippet text={item.snippet} /> : null}
			<span className="flex-1" />
			{item.hint != null ? <Kbd>{item.hint}</Kbd> : null}
		</button>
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
	/** The page's emoji, shown instead of `icon` */
	emoji?: string;
	label: string;
	detail?: string;
	/** Text around a match inside the page */
	snippet?: string;
	hint?: string;
	/** Shown only for a matching query, not in the full list */
	isSearchOnly?: boolean;
	run: () => void;
}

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

/** Fuzzy score: every query letter must appear in order, earlier and consecutive matches count more */
function score(text: string, query: string): number {
	const haystack = text.toLowerCase();
	const needle = query.toLowerCase().replace(/\s+/g, '');
	let total = 0;
	let position = 0;
	let streak = 0;
	for (const char of needle) {
		const found = haystack.indexOf(char, position);
		if (found < 0) {
			return 0;
		}
		streak = found === position ? streak + 1 : 0;
		total += 1 + streak * 2 + (found === 0 ? 3 : 0);
		position = found + 1;
	}
	return total;
}
