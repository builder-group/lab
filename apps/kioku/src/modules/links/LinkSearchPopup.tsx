import { useCompute, useEventCallback, useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	CalendarDaysIcon,
	EllipsisIcon,
	EmojiCell,
	EmptyState,
	ListRow,
	matchEmoji,
	MenuTrailing,
	PlusIcon,
	PopoverLabel,
	PopupSurface,
	useListNavigation
} from '@/components';
import {
	addDays,
	cn,
	counted,
	foldText,
	fullDay,
	isoDay,
	NEAR_DAYS,
	nearDay,
	parseDateText,
	weekday
} from '@/lib';
import { placeAtLine, type TLinkQuery, type TLinkSearch } from '../editor';
import { baseName, pageAncestors, PageIcon, useWorkspace, type WorkspaceCx } from '../workspace';
import { linkOf, linkTargets, matchPages, visitedTargets, type TLinkTree } from './page-search';

/**
 * The page search typing `[[` opens, and the mention menu typing `@` opens, like Notion's: Today, Tomorrow and
 * Yesterday, the day typed text means, such as "next fri", then pages, each with its icon and where it is as a gray
 * second line, "Projects / Garden" or the workspace's name at the top level, "N more results" when more pages match
 * than show, and last a new page by the typed title. Enter picks the highlighted row; on "N more results" it shows the
 * next pages in its place.
 */
export const LinkSearchPopup: React.FC<TLinkSearchPopupProps> = (props) => {
	const { search } = props;
	const trigger = useCompute(search.$query, (query) => query?.trigger ?? null, []);
	// One popup at a time, so one of them takes the keys
	return trigger === ':' ? <EmojiSuggestions search={search} /> : <LinkSearchList {...props} />;
};

const LinkSearchList: React.FC<TLinkSearchPopupProps> = (props) => {
	const { search, isTemplate } = props;
	const workspace = useWorkspace();
	const query = useFeatureState(search.$query);
	const pages = useCompute(workspace.tree.$files, (files) => linkTargets(files), []);
	const workspaceName = useFeatureState(workspace.tree.$name);
	const recent = useFeatureState(workspace.$recent);
	// How many more pages "N more results" showed for a search
	const [more, setMore] = React.useState({ needle: '', count: 0 });
	const { needle, options, isHidden } = React.useMemo(
		() =>
			searchList(query, pages, {
				isTemplate,
				tree: workspace.tree,
				name: workspaceName,
				more,
				recent
			}),
		[query, pages, isTemplate, workspace.tree, workspaceName, more, recent]
	);
	// The highlight goes back to the first row whenever the search changes
	const listRef = React.useRef<HTMLDivElement>(null);
	const navigation = useListNavigation({ count: options.length, resetKey: needle, listRef });

	const pick = (option: TOption, forNeedle: string): void => {
		if (option.kind === 'more') {
			const shown = more.needle === forNeedle ? more.count : 0;
			setMore({ needle: forNeedle, count: shown + MORE_PAGES });
		} else if (option.kind === 'date') {
			search.pick('date_mention', option.isTemplateDay === true ? null : option.value);
		} else {
			search.pick('wiki_link', option.value);
		}
	};

	// Keys arrive from the editor faster than the list renders, such as a title typed and Enter at once, so they read
	// the search as it is now rather than as last rendered, as the `/` menu does
	const onKey = useEventCallback((key: string): boolean => {
		const now = searchList(search.$query.get(), linkTargets(workspace.tree.$files.get()), {
			isTemplate,
			tree: workspace.tree,
			name: workspace.tree.$name.get(),
			more,
			recent: workspace.$recent.get()
		});
		if (now.isHidden) {
			return false;
		}
		const live = { count: now.options.length, resetKey: now.needle };
		if (key === 'ArrowDown' || key === 'ArrowUp') {
			navigation.move(key === 'ArrowDown' ? 1 : -1, live);
			return true;
		}
		if (key === 'Enter' || key === 'Tab') {
			const option = now.options[navigation.current(live)];
			if (option == null) {
				return false;
			}
			pick(option, now.needle);
			return true;
		}
		return key === 'Escape';
	});

	React.useEffect(() => search.handleKeys(onKey), [search, onKey]);
	const isShown = query != null && !isHidden;
	React.useEffect(() => {
		search.setMarked?.(isShown);
		return () => search.setMarked?.(false);
	}, [search, isShown]);

	if (!isShown) {
		return null;
	}
	// Below the line, as Notion's, and above it only when not even four rows fit below
	const place = placeAtLine(query, query.bounds, {
		width: 352,
		maxHeight: 320,
		minBelow: 150,
		// Clear of the typed text's pill, as the `/` menu
		gap: 6
	});
	const label = query.trigger === '@' ? 'Mention' : 'Link to page';
	return (
		<PopupSurface
			ref={listRef}
			placement="fixed"
			origin={place.isAbove ? 'bottom' : 'top'}
			isKeepingFocus
			role="listbox"
			aria-label={label}
			style={
				place.isAbove
					? {
							left: place.left,
							bottom: window.innerHeight - place.edge,
							maxHeight: place.maxHeight
						}
					: { left: place.left, top: place.edge, maxHeight: place.maxHeight }
			}
			className="w-(--w-menu-xl) overflow-y-auto overscroll-contain p-(--menu-inset)"
		>
			{options.map((option, index) => (
				<React.Fragment key={`${option.kind}:${option.value}`}>
					{option.group !== options[index - 1]?.group ? (
						<PopoverLabel>{option.group}</PopoverLabel>
					) : null}
					<ListRow
						aria-selected={index === navigation.active}
						aria-label={option.name}
						{...navigation.row(index)}
						onClick={() => pick(option, needle)}
					>
						{option.kind === 'new' ? (
							<PlusIcon />
						) : option.kind === 'more' ? (
							<EllipsisIcon className="text-faint" />
						) : option.kind === 'date' ? (
							<CalendarDaysIcon />
						) : (
							<PageIcon path={option.path ?? ''} />
						)}
						{option.where != null ? (
							// One line, as every menu's: the title, then where it is as quiet text that gives way first
							<span className="flex min-w-0 flex-1 items-baseline gap-1.5">
								<span className="min-w-0 shrink truncate">{option.label}</span>
								<span className="text-subtle min-w-0 flex-1 truncate text-xs">{option.where}</span>
							</span>
						) : (
							<span
								className={cn('min-w-0 flex-1 truncate', option.kind === 'more' && 'text-muted')}
							>
								{option.kind === 'new' ? `New page “${option.value}”` : option.label}
							</span>
						)}
						{option.detail !== '' ? (
							<MenuTrailing>
								<span className="max-w-36 truncate">{option.detail}</span>
							</MenuTrailing>
						) : null}
					</ListRow>
				</React.Fragment>
			))}
			{!options.length ? (
				<EmptyState
					variant="list"
					title={query.trigger === '@' ? 'No results' : 'Type a page name'}
				/>
			) : null}
		</PopupSurface>
	);
};

/**
 * The emoji typing `:` and two letters of a name suggests, as Notion's `:smi` does: a grid of the matches from the
 * icon picker's emoji. Arrows move the highlight, Enter or Tab puts the emoji in place of what was typed, Escape
 * keeps the text, and a space ends the query, which closes it.
 */
const EmojiSuggestions: React.FC<{ search: TLinkSearch }> = (props) => {
	const { search } = props;
	const query = useFeatureState(search.$query);
	const needle = query?.trigger === ':' ? query.query : '';
	const [found, setFound] = React.useState<{ needle: string; emoji: TEmojiMatch[] }>({
		needle: '',
		emoji: []
	});
	const [highlight, setHighlight] = React.useState({ needle, index: 0 });
	React.useEffect(() => {
		let isCurrent = true;
		void matchEmoji(needle, EMOJI_SHOWN).then((emoji) => {
			if (isCurrent) {
				setFound({ needle, emoji });
			}
		});
		return () => {
			isCurrent = false;
		};
	}, [needle]);
	const emoji = found.needle === needle ? found.emoji : [];
	const active = highlight.needle === needle ? Math.min(highlight.index, emoji.length - 1) : 0;
	const pick = (text: string): void => search.pickText?.(text);

	const onKey = useEventCallback((key: string): boolean => {
		if (!emoji.length) {
			return key === 'Escape';
		}
		const steps: Record<string, number> = {
			ArrowRight: 1,
			ArrowLeft: -1,
			ArrowDown: EMOJI_COLUMNS,
			ArrowUp: -EMOJI_COLUMNS
		};
		const step = steps[key];
		if (step != null) {
			setHighlight({ needle, index: Math.max(0, Math.min(emoji.length - 1, active + step)) });
			return true;
		}
		if (key === 'Enter' || key === 'Tab') {
			const chosen = emoji[active];
			if (chosen != null) {
				pick(chosen.emoji);
			}
			return true;
		}
		return key === 'Escape';
	});
	React.useEffect(() => search.handleKeys(onKey), [search, onKey]);

	if (query == null || !emoji.length) {
		return null;
	}
	const place = placeAtLine(query, query.bounds, {
		width: 352,
		maxHeight: 200,
		minBelow: 120,
		gap: 4
	});
	return (
		<PopupSurface
			placement="fixed"
			origin={place.isAbove ? 'bottom' : 'top'}
			isKeepingFocus
			role="listbox"
			aria-label="Emoji"
			aria-orientation="horizontal"
			style={
				place.isAbove
					? { left: place.left, bottom: window.innerHeight - place.edge }
					: { left: place.left, top: place.edge }
			}
			className="grid grid-cols-10 gap-0.5 p-1.5"
		>
			{emoji.map((item, index) => (
				<EmojiCell
					key={item.emoji}
					render={<div />}
					role="option"
					aria-selected={index === active}
					aria-label={item.label}
					title={item.label}
					data-highlighted={index === active ? '' : undefined}
					onPointerMove={() => setHighlight({ needle, index })}
					onClick={() => pick(item.emoji)}
				>
					{item.emoji}
				</EmojiCell>
			))}
		</PopupSurface>
	);
};

type TEmojiMatch = Awaited<ReturnType<typeof matchEmoji>>[number];

// Two rows of the picker's ten columns
const EMOJI_COLUMNS = 10;
const EMOJI_SHOWN = 20;

export interface TLinkSearchPopupProps {
	search: TLinkSearch;
	/** The page is a template, where Today is the day a page is made from it */
	isTemplate: boolean;
}

// How many more pages each pick of "N more results" shows
const MORE_PAGES = 20;

interface TOption {
	kind: 'page' | 'new' | 'date' | 'more';
	/** A page link's target, or a date mention's day */
	value: string;
	/** A template's Today, which mentions the day a page is made from it */
	isTemplateDay?: boolean;
	label: string;
	/** What the row is called for screen readers and tests: a page's title, a date as shown */
	name: string;
	/** Muted text at the row's end, such as a date's day */
	detail: string;
	/** Where a page is, its second line */
	where?: string;
	/** A page's file, for its icon */
	path?: string;
	group: string;
}

/**
 * The search `query` asks for among the pages `targets`: what it searches for, its rows, and whether it steps aside,
 * as a mention menu that finds no day or page once a space is typed was likely just an @ in text
 */
function searchList(
	query: TLinkQuery | null,
	targets: string[],
	context: {
		isTemplate: boolean;
		tree: WorkspaceCx['tree'];
		/** The workspace's name, where a top-level page is */
		name: string;
		/** How many more pages "N more results" showed, for its search */
		more: { needle: string; count: number };
		/** The pages and databases visited lately, the latest first, which rank first among equal matches */
		recent: readonly string[];
	}
): { needle: string; options: TOption[]; isHidden: boolean } {
	const needle = foldText(query?.query.trim() ?? '');
	if (query == null) {
		return { needle, options: [], isHidden: false };
	}
	const { isTemplate, tree, name, more, recent } = context;
	// Where a page is, as Notion's second line says it: its parents' titles, or the workspace at the top
	const where = (path: string): string => {
		const ancestors = pageAncestors(path, tree);
		return ancestors.length > 0 ? ancestors.map((a) => a.title).join(' / ') : name;
	};
	const moreCount = more.needle === needle ? more.count : 0;
	const visited = visitedTargets(recent, tree);
	const options = searchOptions(query, targets, isTemplate, tree, where, moreCount, visited);
	const isHidden =
		query.trigger === '@' && !options.some((o) => o.kind !== 'new') && needle.includes(' ');
	return { needle, options, isHidden };
}

/**
 * The rows for what was typed: for `@` dates first, then pages; for `[[` pages, then a new page. Pages show `more`
 * past the first few, and a row says how many more match.
 */
function searchOptions(
	query: TLinkQuery,
	pages: string[],
	isTemplate: boolean,
	tree: TLinkTree,
	where: (path: string) => string,
	more: number,
	recent: readonly string[]
): TOption[] {
	const title = (path: string): string => tree.pageTitle(path);
	const typed = query.query.trim();
	const needle = foldText(typed);
	const found = matchPages(pages, needle, title, Infinity, recent);
	const matches = found.slice(0, (query.trigger === '@' ? 6 : 8) + more);
	const hidden = found.length - matches.length;
	const moreOption: TOption[] =
		hidden > 0
			? [
					{
						kind: 'more',
						value: '',
						label: counted(hidden, 'more result', 'more results'),
						name: 'More results',
						detail: '',
						group: 'Link to page'
					}
				]
			: [];
	const pageOptions = matches.map((path): TOption => ({
		kind: 'page',
		value: linkOf(tree, path),
		label: title(path),
		name: title(path),
		detail: '',
		where: where(path),
		path,
		group: 'Link to page'
	}));
	// Both end in a new page by the typed title while no page has it, as Notion's @ menu does
	const hasExact = found.some((path) => foldText(baseName(path)) === needle);
	const create: TOption[] =
		needle !== '' && !hasExact
			? [
					{
						kind: 'new',
						value: typed,
						label: typed,
						name: `New page ${typed}`,
						detail: '',
						group: 'Link to page'
					}
				]
			: [];
	if (query.trigger === '[[') {
		return [...pageOptions, ...moreOption, ...create];
	}
	return [...dateOptions(needle, isTemplate), ...pageOptions, ...moreOption, ...create];
}

/** Today, Tomorrow and Yesterday while their names match, then the day the text means when it is another */
function dateOptions(needle: string, isTemplate: boolean): TOption[] {
	const today = isoDay(new Date());
	const option = (day: string, label: string | null): TOption => {
		const isTemplateToday = isTemplate && day === today;
		return {
			kind: 'date',
			value: day,
			isTemplateDay: isTemplateToday,
			label: label ?? fullDay(day),
			name: label ?? fullDay(day),
			detail: isTemplateToday ? 'When used' : label != null ? fullDay(day) : weekday(day),
			group: 'Date'
		};
	};
	const days = NEAR_DAYS.filter((near) => foldText(near.label).startsWith(needle)).map((near) =>
		addDays(today, near.offset)
	);
	const typed = parseDateText(needle, today);
	if (typed != null && !days.includes(typed)) {
		days.push(typed);
	}
	return days.map((day) => option(day, nearDay(day, today)));
}
