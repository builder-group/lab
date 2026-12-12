import { useEventCallback, useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Chip,
	Dialog,
	DialogContent,
	EmptyState,
	IconButton,
	Kbd,
	ListRow,
	MenuShortcut,
	PanelRightIcon,
	PopoverLabel,
	PopoverSeparator,
	SearchIcon,
	Spinner,
	useFocusReturn,
	useListNavigation,
	type TListRowNavigation
} from '@/components';
import { cn, isComposingKey } from '@/lib';
import {
	IconGlyph,
	isPeekClick,
	opensPage,
	type TAncestor,
	type TOpenTarget
} from '../../workspace';
import type { WindowCx } from '../window/WindowCx';
import {
	enterVerb,
	placeholderOf,
	scopeLabel,
	type TGroup,
	type TItem,
	type TPaletteScope
} from './palette-model';
import { scopeOf, type TPaletteScreen } from './palette-screen';
import { useSearchPreview } from './search-preview';
import { snippetRuns } from './snippet-text';

/**
 * ⌘K, the window's: jump to a page, run an action or find a setting by typing a few letters, on every screen, with a
 * workspace or without. The dialog is here; what it finds comes from the body it holds, the open workspace's or the
 * window's, mounted while it is open, so every opening starts with an empty query. See
 * docs/decisions/commands-in-search.md.
 */
export const CommandPalette: React.FC<TCommandPaletteProps> = (props) => {
	const { window: place, children } = props;
	const isOpen = useFeatureState(place.$isPaletteOpen);
	// ⌘K opens without a trigger, so what had focus is remembered as it opens: closing gives focus back with a ring
	// only when it had one, and going to a page leaves focus with nothing, never on an old sidebar row
	const focusReturn = useFocusReturn();
	React.useEffect(
		() =>
			place.$isPaletteOpen.listen(({ value }) => {
				if (value) {
					focusReturn.remember();
				}
			}),
		[place, focusReturn]
	);
	// An action runs once the dialog has gone and given focus back, so a popup it opens keeps focus rather than
	// closing as the dialog's focus returns
	const [afterClose, setAfterClose] = React.useState<(() => void) | null>(null);
	const close = React.useCallback(
		(isLeaving: boolean, then?: () => void) => {
			if (isLeaving) {
				focusReturn.forget();
			}
			setAfterClose(() => then ?? null);
			place.$isPaletteOpen.set(false);
		},
		[place, focusReturn]
	);
	return (
		<Dialog
			open={isOpen}
			onOpenChange={(open) => place.$isPaletteOpen.set(open)}
			onOpenChangeComplete={(open) => {
				setAfterClose(null);
				if (!open) {
					afterClose?.();
				}
			}}
		>
			<DialogContent
				variant="palette"
				aria-label="Search"
				finalFocus={focusReturn.finalFocus}
				className="@container max-w-(--w-palette)"
			>
				{isOpen ? children(close) : null}
			</DialogContent>
		</Dialog>
	);
};

interface TCommandPaletteProps {
	window: WindowCx;
	/**
	 * The body, given how to close the palette: `isLeaving` when it goes somewhere, which keeps focus from coming back,
	 * and `then`, an action to run once it has closed
	 */
	children: (close: TPaletteClose) => React.ReactNode;
}

export type TPaletteClose = (isLeaving: boolean, then?: () => void) => void;

/** How ↵ was pressed: as is, with ⌘ for a new tab, or with ⌥ for the side peek */
export type TRunHow = TOpenTarget | 'peek';

/**
 * The query and the chip of one opening: the keys typed between ⌘K and the field showing start the query, and the
 * chip is the screen's until ⌫ or its × takes it away
 */
export function usePaletteQuery(
	place: WindowCx,
	screen: TPaletteScreen
): {
	query: string;
	setQuery: (query: string) => void;
	/** The query the results follow, a key behind while React is busy, so the field shows each key at once */
	shownQuery: string;
	scope: TPaletteScope | null;
	removeScope: () => void;
} {
	const [query, setQuery] = React.useState(() => place.takePaletteKeys());
	const shownQuery = React.useDeferredValue(query);
	const [scope, setScope] = React.useState(() => scopeOf(screen));
	return { query, setQuery, shownQuery, scope, removeScope: () => setScope(null) };
}

/**
 * ⌘K's field, results, preview and footer, given the groups a body found. With a chip and a query, the last row is
 * "Search everywhere for …", so a search within a scope never ends without a way on.
 */
export const PaletteView: React.FC<TPaletteViewProps> = (props) => {
	const { query, onQuery, shownQuery, scope, onRemoveScope, isSearching, onRun } = props;
	const { renderPreview, noResults, onHighlight } = props;
	const preview = useSearchPreview();
	const listRef = React.useRef<HTMLDivElement>(null);
	const isTyped = shownQuery.trim() !== '';
	const groups = React.useMemo((): TGroup[] => {
		if (scope == null || !isTyped) {
			return props.groups;
		}
		const everywhere: TItem = {
			id: 'everywhere',
			kind: 'action',
			icon: SearchIcon,
			label: `Search everywhere for “${shownQuery.trim()}”`,
			description: `Pages, actions and settings, not only ${scopeLabel(scope)}`,
			run: onRemoveScope
		};
		return [...props.groups, { label: '', items: [everywhere] }];
	}, [props.groups, scope, isTyped, shownQuery, onRemoveScope]);
	const items = React.useMemo(() => groups.flatMap((group) => group.items), [groups]);
	// The first result is highlighted as the query or the chip changes, and the keys stop at the list's ends
	const navigation = useListNavigation({
		count: items.length,
		resetKey: `${query}\n${scope ?? ''}`,
		isLooping: false,
		listRef
	});
	const index = navigation.active;
	const highlighted = items[index];
	// The row the highlight stays on a moment, not each one typing passes, such as for its page to be read ahead of ↵
	const tellHighlight = useEventCallback(() => {
		if (highlighted != null) {
			onHighlight?.(highlighted);
		}
	});
	React.useEffect(() => {
		const timer = window.setTimeout(tellHighlight, HIGHLIGHT_PAUSE_MS);
		return () => window.clearTimeout(timer);
	}, [highlighted?.id, tellHighlight]);

	const run = (item: TItem | undefined, how: TRunHow): void => {
		if (item == null) {
			return;
		}
		// Searching everywhere keeps ⌘K open on the same words, without the chip
		if (item.id === 'everywhere') {
			item.run();
			return;
		}
		onRun(item, how);
	};
	const starts = groups.map((_group, i) =>
		groups.slice(0, i).reduce((sum, group) => sum + group.items.length, 0)
	);
	const shownPreview =
		highlighted != null ? (renderPreview?.(highlighted, shownQuery) ?? null) : null;
	return (
		<>
			{/* As Spotlight's and Notion's, the query is set larger than the results, 15 beside an 18 icon */}
			<div className="border-separator flex h-(--field-h) shrink-0 items-center gap-2.5 border-b pr-2 pl-4">
				<SearchIcon aria-hidden className="text-faint size-icon-lg shrink-0" />
				{scope != null ? (
					<Chip
						title={scopeLabel(scope)}
						onRemove={onRemoveScope}
						removeLabel={`Search everywhere, not only ${scopeLabel(scope)}`}
					/>
				) : null}
				<input
					autoFocus
					value={query}
					onChange={(e) => onQuery(e.target.value)}
					onKeyDown={(e) => {
						if (isComposingKey(e)) {
							return;
						}
						const isNext = e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n');
						const isPrevious = e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p');
						if (isNext || isPrevious) {
							e.preventDefault();
							navigation.move(isNext ? 1 : -1);
						} else if (e.key === 'Enter') {
							e.preventDefault();
							run(highlighted, e.metaKey ? 'new-tab' : e.altKey ? 'peek' : 'current-tab');
						} else if (e.key === 'Backspace' && query === '' && scope != null) {
							e.preventDefault();
							onRemoveScope();
						} else if (e.key === 'Tab') {
							// The field keeps the keys: Tab neither leaves it nor completes a row
							e.preventDefault();
						}
					}}
					placeholder={placeholderOf(scope)}
					aria-label="Search pages or type a command"
					className="text-base-content placeholder:text-faint h-full w-full min-w-0 flex-1 bg-transparent text-base font-normal outline-none"
				/>
				{isSearching ? <Spinner /> : null}
				{/* Where the preview shows: the window has room for it beside the results */}
				<IconButton
					label={preview.isShown ? 'Hide preview' : 'Show preview'}
					aria-pressed={preview.isShown}
					className="hidden shrink-0 @3xl:inline-flex"
					onClick={preview.toggle}
				>
					<PanelRightIcon />
				</IconButton>
			</div>
			<div
				// size: one height for the list and the preview, whatever they hold, so the palette never grows or
				// shrinks under the pointer as the highlighted row's preview changes
				className="flex h-[min(440px,60vh)] min-h-0 shrink-0"
			>
				<div
					ref={listRef}
					role="listbox"
					aria-label="Results"
					className="flex h-full min-w-0 flex-1 scroll-py-1.5 flex-col overflow-y-auto p-1.5"
				>
					{/* Nothing found sits in the middle of the palette's one height, as Spotlight's and Raycast's do, rather than
					    at its top over an empty block */}
					{!items.length ? (
						isSearching || !isTyped ? (
							<EmptyState variant="pane" title={isSearching ? 'Searching…' : 'No results'} />
						) : (
							(noResults ?? <EmptyState variant="pane" title="No results" />)
						)
					) : null}
					{groups.map((group, g) => (
						<div
							key={group.label}
							role="group"
							aria-label={group.label || undefined}
							className="flex flex-col"
						>
							{/* A group without a name, the way out of a chip, sits apart from the results above it */}
							{group.label !== '' ? (
								<PopoverLabel render={<p />}>{group.label}</PopoverLabel>
							) : (
								<PopoverSeparator />
							)}
							{group.items.map((item, i) => {
								const itemIndex = (starts[g] ?? 0) + i;
								return (
									<PaletteRow
										key={item.id}
										item={item}
										index={itemIndex}
										navigation={navigation.row(itemIndex)}
										onRun={run}
									/>
								);
							})}
						</div>
					))}
				</div>
				{/* Notion's preview of the highlighted row beside the list where the window has room, on by default and off by
				the toggle at the field's end, a pane of the palette apart by a line, as Spotlight's and Raycast's are */}
				{preview.isShown && items.length > 0 ? (
					<div className="border-separator hidden w-(--w-popover) shrink-0 border-l-[0.5px] @3xl:flex">
						{shownPreview ?? (highlighted != null ? <Glimpse item={highlighted} /> : null)}
					</div>
				) : null}
			</div>
			<PaletteFooter
				verb={enterVerb(highlighted)}
				isPage={highlighted?.kind === 'page' && highlighted.path != null}
				canWiden={scope != null && query === ''}
			/>
		</>
	);
};

interface TPaletteViewProps {
	query: string;
	onQuery: (query: string) => void;
	shownQuery: string;
	scope: TPaletteScope | null;
	onRemoveScope: () => void;
	groups: TGroup[];
	isSearching: boolean;
	onRun: (item: TItem, how: TRunHow) => void;
	/** The highlighted row's preview, when it has one of its own, such as a page's; else its glimpse */
	renderPreview?: (item: TItem, query: string) => React.ReactNode;
	/** The highlighted row, once the highlight stayed on it a moment */
	onHighlight?: (item: TItem) => void;
	/** What shows when a typed query finds nothing */
	noResults?: React.ReactNode;
}

/** ⌘K's foot: the keys that work on the highlighted row, ↵ named by what it does there */
const PaletteFooter: React.FC<{ verb: string; isPage: boolean; canWiden: boolean }> = (props) => {
	const { verb, isPage, canWiden } = props;
	return (
		<div
			// size: ⌘K's foot of key hints, Spotlight's band
			className="border-separator text-subtle flex h-10 shrink-0 items-center gap-4 border-t px-4 text-xs"
		>
			<span className="flex items-center gap-1">
				<Kbd>↑</Kbd>
				<Kbd>↓</Kbd>
				<span className="ml-0.5">Navigate</span>
			</span>
			<span className="flex items-center gap-1.5">
				<Kbd>↵</Kbd>
				{verb}
			</span>
			{isPage ? (
				<span className="flex items-center gap-1.5">
					<Kbd>⌘↵</Kbd>
					New tab
				</span>
			) : null}
			{canWiden ? (
				<span className="flex items-center gap-1.5">
					<Kbd>⌫</Kbd>
					Search everywhere
				</span>
			) : null}
			<span className="flex items-center gap-1.5">
				<Kbd>esc</Kbd>
				Close
			</span>
		</div>
	);
};

// The preview beside the list, on the palette's own surface
export const PREVIEW_PANE = 'min-w-0 flex-1 px-6 pt-6';

/**
 * The preview of a row that isn't a page of the open workspace, in a page's place: where it is, its name and what it
 * is or does, so the right half says what ↵ does rather than staying blank
 */
const Glimpse: React.FC<{ item: TItem }> = (props) => {
	const { item } = props;
	const Icon = item.icon;
	return (
		<div aria-label={`About ${item.label}`} className={cn(PREVIEW_PANE, 'flex flex-col gap-1')}>
			<Icon aria-hidden className="text-faint size-icon-xl mb-3 shrink-0" />
			{item.trail != null ? <p className="text-subtle text-xs">{item.trail}</p> : null}
			<p className="text-base-content text-base font-semibold">{item.label}</p>
			{item.value != null ? <p className="text-muted text-sm">{item.value}</p> : null}
			{item.description != null ? (
				// A path, as a workspace's, breaks anywhere rather than running out of the pane
				<p className="text-muted text-sm text-pretty [overflow-wrap:anywhere]">
					{item.description}
				</p>
			) : null}
		</div>
	);
};

/**
 * A result: the library's row of a list whose focus stays in its search, at the palette's row, the sidebar's 32, as
 * the same pages show there: its title and where it is as quiet text after it, and at its end an action's shortcut or a
 * setting's value. A page found by its text has the line that matched under its title, on a two-line row, as Notion's
 * search shows why a page is there. Its highlight is a menu row's, concentric in the list's 6px inset inside the
 * dialog's 12.
 */
const PaletteRow: React.FC<TPaletteRowProps> = (props) => {
	const { item, index, navigation, onRun } = props;
	const Icon = item.icon;
	const snippet = item.snippet != null ? snippetRuns(item.snippet) : null;
	return (
		<ListRow
			data-index={index}
			aria-selected={navigation['data-highlighted'] != null}
			{...navigation}
			{...opensPage((target, e) => onRun(item, isPeekClick(e) ? 'peek' : target))}
			className={cn(snippet != null && 'h-(--row-2-h)')}
		>
			{item.pageIcon != null && item.path != null ? (
				<IconGlyph icon={item.pageIcon} owner={item.path} />
			) : (
				<Icon className="text-faint size-icon-row shrink-0" />
			)}
			<span className="flex min-w-0 flex-1 flex-col">
				<span className="flex min-w-0 items-center gap-2">
					<Highlighted
						text={item.label}
						positions={item.matches}
						// A title keeps its width and the trail fades out after it, and a title too long for the row ends
						// in an ellipsis, as in the sidebar. A title shown twice gives way to the trail that tells the two
						// apart.
						className={cn(
							'text-base-content truncate text-sm',
							item.trailDepth != null ? 'min-w-8' : 'max-w-full shrink-0'
						)}
					/>
					{item.ancestors != null && item.ancestors.length > 0 ? (
						<PathTrail ancestors={item.ancestors} depth={item.trailDepth} />
					) : item.trail != null ? (
						<span className="text-subtle label-fade text-xs">{item.trail}</span>
					) : null}
				</span>
				{snippet != null ? (
					<Marked runs={snippet} className="text-subtle truncate text-xs font-normal" />
				) : null}
			</span>
			{item.hint != null ? <MenuShortcut>{item.hint}</MenuShortcut> : null}
			{item.value != null ? (
				<span className="text-subtle max-w-40 shrink-0 truncate text-xs">{item.value}</span>
			) : null}
		</ListRow>
	);
};

/**
 * A page's last ancestors, two unless more tell a title shown twice apart, muted, such as "… / Plans & Reviews /
 * Daily", fading out at the end when even those don't fit, so a deep page reads by where it is rather than as a row
 * of cut-off names
 */
const PathTrail: React.FC<{ ancestors: TAncestor[]; depth?: number }> = (props) => {
	const { ancestors, depth = 2 } = props;
	const shown = ancestors.slice(-depth).map((ancestor) => ancestor.title);
	const trail = [...(ancestors.length > depth ? ['…'] : []), ...shown].join(' / ');
	return (
		<span
			title={ancestors.map((ancestor) => ancestor.title).join(' / ')}
			className="text-subtle label-fade text-xs"
		>
			{trail}
		</span>
	);
};

/**
 * Text with the characters at `positions` in bold, as the query matched them, but only runs that start a word, as
 * Spotlight marks a match: letters found inside a word, such as "re" in "software", stay plain rather than bold
 * where they happen to fall
 */
const Highlighted: React.FC<{ text: string; positions?: number[]; className?: string }> = (
	props
) => {
	const { text, positions, className } = props;
	const marked = new Set(wordStartRuns(text, positions ?? []));
	if (!marked.size) {
		return <span className={className}>{text}</span>;
	}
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
	return <Marked runs={runs} className={className} />;
};

/** Runs of text, those the query matched in bold */
const Marked: React.FC<{ runs: { text: string; isMatch: boolean }[]; className?: string }> = (
	props
) => {
	const { runs, className } = props;
	return (
		<span className={className}>
			{runs.map((run, i) =>
				run.isMatch ? (
					// Runs have no identity beyond their order
					// eslint-disable-next-line @eslint-react/no-array-index-key
					<mark key={i} className="text-base-content bg-transparent font-bold">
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
	/** Its highlight by the keys and the pointer, the list's one model */
	navigation: TListRowNavigation;
	onRun: (item: TItem, how: TRunHow) => void;
}

/**
 * The positions of `positions` in runs that start a word of `text`, its first letter or one after a space, dash,
 * slash or other break: a run inside a word is left out
 */
function wordStartRuns(text: string, positions: readonly number[]): number[] {
	const sorted = [...positions].sort((a, b) => a - b);
	const kept: number[] = [];
	let run: number[] = [];
	const flush = (): void => {
		const first = run[0];
		if (first != null && (first === 0 || /[\s\-_/([.]/.test(text[first - 1] ?? ''))) {
			kept.push(...run);
		}
		run = [];
	};
	for (const at of sorted) {
		if (run.length && at !== (run.at(-1) ?? 0) + 1) {
			flush();
		}
		run.push(at);
	}
	flush();
	return kept;
}

// How long the highlight stays on a row before `onHighlight` hears of it
const HIGHLIGHT_PAUSE_MS = 80;
