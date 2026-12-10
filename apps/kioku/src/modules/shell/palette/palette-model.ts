import type { TIcon } from '@/components';
import { foldText, rankMatch } from '@/lib';
import type { TAncestor, TPageIcon } from '../../workspace';

/*
 * ⌘K's rows and how they rank, apart from where they come from: the workspace's pages, actions and settings, or
 * Home's workspaces. See docs/decisions/commands-in-search.md.
 */

/** What a row is, which says what ↵ does to it and how the row reads */
export type TItemKind = 'page' | 'action' | 'setting' | 'workspace' | 'change' | 'version';

export interface TItem {
	id: string;
	kind: TItemKind;
	icon: TIcon;
	/** The page or database of the open workspace it opens, which the preview shows and ⌘↵ and ⌥↵ open */
	path?: string;
	/** The page's `icon:`, shown instead of `icon` */
	pageIcon?: TPageIcon;
	/** The folders above the page, shown muted after its title */
	ancestors?: TAncestor[];
	/** How many ancestors tell this page apart from another of its title in the list, see `toldApart` */
	trailDepth?: number;
	label: string;
	/** Characters of the label the query matched */
	matches?: number[];
	/** Text around a match inside the page */
	snippet?: string;
	/** An action's shortcut, at the row's end */
	hint?: string;
	/** A setting's current value, muted at the row's end, such as "Dark" */
	value?: string;
	/** Other words it is found by, such as "changes" for Show versions */
	keywords?: string[];
	/** Shown only for a matching query, never suggested before typing */
	isSearchOnly?: boolean;
	/** Where it is, muted after the label, for what isn't a page, such as "Kioku settings › General" */
	trail?: string;
	/** What it is or does, which the preview shows in a page's place, so the preview is never blank */
	description?: string;
	run: () => void;
}

export interface TGroup {
	label: string;
	items: TItem[];
}

/**
 * The chip at the field's start, which keeps typed results to one kind. It filters and never boosts: without it the
 * same results rank the same, among everything else.
 */
export type TPaletteScope = 'settings' | 'versions';

/** The chip's words */
export function scopeLabel(scope: TPaletteScope): string {
	return scope === 'settings' ? 'Settings' : 'Versions';
}

/** The field's words, naming what a search there finds */
export function placeholderOf(scope: TPaletteScope | null): string {
	switch (scope) {
		case 'settings':
			return 'Search settings';
		case 'versions':
			return 'Search versions';
		case null:
			return 'Search or run an action';
	}
}

/** What ↵ does to a row, which the footer names: a page opens, an action runs, a setting is gone to */
export function enterVerb(item: TItem | undefined): string {
	if (item == null) {
		return 'Open';
	}
	return item.kind === 'action' ? 'Run' : item.kind === 'setting' ? 'Go to setting' : 'Open';
}

/** Rows a search finds at most per kind of page, so a big workspace still answers at once */
export const LIST_LIMIT = 60;

/**
 * Rows whose name matches, best first, then those found by one of their other words, so "chang" finds Show versions.
 * `isNamed` when a query of three letters or more starts the name, one of its other words or a word of either, as
 * "dark" does Use dark appearance and "chang" Show versions by "changes": the person asked for an action, so the
 * actions list above the pages.
 */
export function rankNamed(items: TItem[], query: string): { items: TItem[]; isNamed: boolean } {
	const isLongEnough = foldText(query.trim()).length >= 3;
	const isStart = (found: ReturnType<typeof rankMatch>): boolean =>
		isLongEnough && (found?.kind === 'prefix' || found?.kind === 'word');
	let isNamed = false;
	const ranked = items
		.flatMap((item) => {
			const found = rankMatch(item.label, query, { wordStarts: true });
			if (found != null) {
				isNamed = isNamed || isStart(found);
				return [{ item: { ...item, matches: found.positions }, score: found.score }];
			}
			const byKeyword = (item.keywords ?? []).map((word) => rankMatch(word, query));
			isNamed = isNamed || byKeyword.some(isStart);
			// Below every match by name
			return byKeyword.some((f) => f != null) ? [{ item, score: -1 }] : [];
		})
		.sort((a, b) => b.score - a.score)
		.map((s) => s.item);
	return { items: ranked, isNamed };
}

/**
 * The groups with the first one holding a name that is the query, a page's, an action's or a setting's, moved to the
 * top, as Spotlight's top hit and Notion's search put an exact title first, so typing a whole name and ↵ runs it.
 * Each group already ranks an exact name first among its own.
 */
export function exactFirst(groups: TGroup[], query: string): TGroup[] {
	const folded = foldText(query.trim());
	if (folded === '') {
		return groups;
	}
	const at = groups.findIndex((group) =>
		group.items.some((item) => foldText(item.label) === folded)
	);
	if (at <= 0) {
		return groups;
	}
	return [groups[at] as TGroup, ...groups.filter((_group, i) => i !== at)];
}

/**
 * The ancestors a database's row shows in the group its database names: only those inside the database, so the rows
 * don't repeat it as their trail
 */
export function trailWithin(ancestors: TAncestor[], database: string): TAncestor[] {
	return ancestors.filter((ancestor) => ancestor.folder.startsWith(`${database}/`));
}

/**
 * Pages of the same title shown in one list, each with as many of its ancestors as tell it apart from the others,
 * at least the two every row shows: "Projects / Notes" and "Archive / Notes" rather than "Notes" twice
 */
export function toldApart(items: TItem[]): TItem[] {
	const byTitle = new Map<string, TItem[]>();
	for (const item of items) {
		if (item.ancestors != null) {
			byTitle.set(item.label, [...(byTitle.get(item.label) ?? []), item]);
		}
	}
	return items.map((item) => {
		const same = byTitle.get(item.label) ?? [];
		if (same.length < 2 || item.ancestors == null) {
			return item;
		}
		const trail = (other: TItem, depth: number): string =>
			(other.ancestors ?? [])
				.slice(-depth)
				.map((ancestor) => ancestor.title)
				.join('/');
		let depth = 1;
		while (
			depth < item.ancestors.length &&
			same.some((other) => other !== item && trail(other, depth) === trail(item, depth))
		) {
			depth++;
		}
		return { ...item, trailDepth: Math.max(2, depth) };
	});
}

/**
 * Typed results in their one order, everywhere: actions above pages when the query names one, else after them, with
 * Home's workspaces after the pages, then settings, changes and versions, then pages by their text and partial
 * matches. A scope keeps only its own groups of these, in the same order, so a result ranks the same with the chip and
 * without it. On a database its own rows come before the other pages, and its own actions after every page, since a
 * search there is for a page first.
 */
export function typedOrder(input: TTypedGroups): TGroup[] {
	const { pages, workspaces = [], actions, isActionNamed, settings, changes, versions } = input;
	const { database, byText, partial } = input;
	const actionGroup: TGroup = { label: 'Actions', items: actions };
	return [
		...(isActionNamed ? [actionGroup] : []),
		...(database != null ? [{ label: database.name, items: toldApart(database.rows) }] : []),
		{ label: 'Pages', items: toldApart(pages) },
		{ label: 'Workspaces', items: workspaces },
		...(isActionNamed ? [] : [actionGroup]),
		...(database != null ? [{ label: 'This database', items: database.actions }] : []),
		{ label: 'Settings', items: settings },
		{ label: 'Changes', items: toldApart(changes) },
		{ label: 'Versions', items: versions },
		{ label: 'In page text', items: toldApart(byText) },
		{ label: 'Partial matches', items: toldApart(partial) }
	];
}

export interface TTypedGroups {
	/** The database the tab shows, with its own rows and actions, which the other groups leave out */
	database?: { name: string; rows: TItem[]; actions: TItem[] };
	pages: TItem[];
	/** Home's, the workspaces this device remembers */
	workspaces?: TItem[];
	actions: TItem[];
	/** Whether the query names an action, see `rankNamed` */
	isActionNamed: boolean;
	settings: TItem[];
	changes: TItem[];
	versions: TItem[];
	byText: TItem[];
	partial: TItem[];
}

/** The groups that show: those with rows, with an exact name first */
export function shownGroups(groups: TGroup[], query: string): TGroup[] {
	return exactFirst(
		groups.filter((group) => group.items.length > 0),
		query
	);
}
