import { useCompute, useEventCallback, useFeatureState } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import { CalendarDaysIcon, matchEmoji, PlusIcon } from '@/components';
import { OVERLAY_LABEL, OVERLAY_ROW, OVERLAY_SURFACE } from '@/components/overlay';
import {
	addDays,
	cn,
	foldText,
	fullDay,
	isoDay,
	NEAR_DAYS,
	nearDay,
	parseDateText,
	weekday
} from '@/lib';
import { placeAtLine, type TLinkQuery, type TLinkSearch } from '../editor';
import { baseName, PageIcon, parentPath, useWorkspace } from '../workspace';
import { linkOf, linkTargets, matchPages, type TLinkTree } from './page-search';

/**
 * The page search typing `[[` opens, and the mention menu typing `@` opens, like Notion's: Today, Tomorrow and
 * Yesterday, the day typed text means, such as "next fri", then pages, each with its icon and "in" the page or folder
 * it is in, and last a new page by the typed title. Enter picks the highlighted row.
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
	const needle = foldText(query?.query.trim() ?? '');
	// The highlight goes back to the first row whenever the search changes
	const [highlightFor, setHighlightFor] = React.useState({ needle, index: 0 });
	const highlight = highlightFor.needle === needle ? highlightFor.index : 0;
	const setHighlight = (index: number): void => setHighlightFor({ needle, index });
	const options = React.useMemo(
		() => (query == null ? [] : searchOptions(query, pages, isTemplate, workspace.tree)),
		[query, pages, isTemplate, workspace.tree]
	);
	const active = Math.min(highlight, Math.max(0, options.length - 1));
	// A mention menu that finds no day or page once a space is typed was likely just an @ in text, so it steps aside
	const isHidden =
		query?.trigger === '@' && !options.some((o) => o.kind !== 'new') && needle.includes(' ');

	const pick = (option: TOption): void => {
		if (option.kind === 'date') {
			search.pick('date_mention', option.isTemplateDay === true ? null : option.value);
		} else {
			search.pick('wiki_link', option.value);
		}
	};

	const onKey = useEventCallback((key: string): boolean => {
		if (isHidden) {
			return false;
		}
		if (key === 'ArrowDown' || key === 'ArrowUp') {
			const step = key === 'ArrowDown' ? 1 : -1;
			setHighlight((active + step + options.length) % Math.max(1, options.length));
			return true;
		}
		if (key === 'Enter' || key === 'Tab') {
			const option = options[active];
			if (option == null) {
				return false;
			}
			pick(option);
			return true;
		}
		return key === 'Escape';
	});

	React.useEffect(() => search.handleKeys(onKey), [search, onKey]);

	if (query == null || isHidden) {
		return null;
	}
	// Below the line, as Notion's, and above it only when not even four rows fit below
	const place = placeAtLine(query, query.bounds, {
		width: 352,
		maxHeight: 320,
		minBelow: 150,
		gap: 4
	});
	const label = query.trigger === '@' ? 'Mention' : 'Link to page';
	return createPortal(
		<div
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
			className={cn(
				OVERLAY_SURFACE,
				'fixed z-(--z-popup) w-(--w-menu-xl) overflow-y-auto overscroll-contain p-1'
			)}
			onPointerDown={(e) => e.preventDefault()}
		>
			{options.map((option, index) => (
				<React.Fragment key={`${option.kind}:${option.value}`}>
					{option.group !== options[index - 1]?.group ? (
						<div className={OVERLAY_LABEL}>{option.group}</div>
					) : null}
					<div
						role="option"
						aria-selected={index === active}
						aria-label={option.name}
						data-highlighted={index === active ? '' : undefined}
						onPointerMove={() => setHighlight(index)}
						onClick={() => pick(option)}
						className={OVERLAY_ROW}
					>
						{option.kind === 'new' ? (
							<PlusIcon />
						) : option.kind === 'date' ? (
							<CalendarDaysIcon />
						) : (
							<PageIcon
								path={option.path ?? ''}
								kind={
									workspace.tree.entry(option.path ?? '')?.kind === 'database' ? 'database' : 'page'
								}
							/>
						)}
						<span className="min-w-0 flex-1 truncate">
							{option.kind === 'new' ? `New page “${option.value}”` : option.label}
						</span>
						{option.detail !== '' ? (
							<span className="text-faint max-w-36 shrink-0 truncate text-xs">{option.detail}</span>
						) : null}
					</div>
				</React.Fragment>
			))}
			{!options.length ? (
				<p className="text-subtle px-2 py-1.5 text-sm">
					{query.trigger === '@' ? 'No results' : 'Type a page name'}
				</p>
			) : null}
		</div>,
		document.body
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
	return createPortal(
		<div
			role="listbox"
			aria-label="Emoji"
			aria-orientation="horizontal"
			style={
				place.isAbove
					? { left: place.left, bottom: window.innerHeight - place.edge }
					: { left: place.left, top: place.edge }
			}
			className={cn(OVERLAY_SURFACE, 'fixed z-(--z-popup) grid grid-cols-10 gap-0.5 p-1.5')}
			onPointerDown={(e) => e.preventDefault()}
		>
			{emoji.map((item, index) => (
				<div
					key={item.emoji}
					role="option"
					aria-selected={index === active}
					aria-label={item.label}
					title={item.label}
					data-highlighted={index === active ? '' : undefined}
					onPointerMove={() => setHighlight({ needle, index })}
					onClick={() => pick(item.emoji)}
					className="data-highlighted:bg-base-content/6 flex size-8 cursor-pointer items-center justify-center rounded text-xl leading-none"
				>
					{item.emoji}
				</div>
			))}
		</div>,
		document.body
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

interface TOption {
	kind: 'page' | 'new' | 'date';
	/** A page link's target, or a date mention's day */
	value: string;
	/** A template's Today, which mentions the day a page is made from it */
	isTemplateDay?: boolean;
	label: string;
	/** What the row is called for screen readers and tests: a page's title, a date as shown */
	name: string;
	/** Muted text at the row's end: where a page is, a date's day */
	detail: string;
	/** A page's file, for its icon */
	path?: string;
	group: string;
}

/** The rows for what was typed: for `@` dates first, then pages; for `[[` pages, then a new page */
function searchOptions(
	query: TLinkQuery,
	pages: string[],
	isTemplate: boolean,
	tree: TLinkTree
): TOption[] {
	const title = (path: string): string => tree.pageTitle(path);
	const typed = query.query.trim();
	const needle = foldText(typed);
	const matches = matchPages(pages, needle, title, query.trigger === '@' ? 6 : 8);
	const pageOptions = matches.map((path): TOption => ({
		kind: 'page',
		value: linkOf(tree, path),
		label: title(path),
		name: title(path),
		detail: parentPath(path) === '' ? '' : `in ${title(parentPath(path))}`,
		path,
		group: 'Link to page'
	}));
	// Both end in a new page by the typed title while no page has it, as Notion's @ menu does
	const hasExact = matches.some((path) => foldText(baseName(path)) === needle);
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
		return [...pageOptions, ...create];
	}
	return [...dateOptions(needle, isTemplate), ...pageOptions, ...create];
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
