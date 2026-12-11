import type { SearchHit } from '@/environment';
import { rankPages } from '../../workspace';
import {
	LIST_LIMIT,
	rankNamed,
	shownGroups,
	toldApart,
	trailWithin,
	typedOrder,
	type TGroup,
	type TItem,
	type TPaletteScope
} from './palette-model';
import type { TPalettePage } from './palette-pages';
import type { TPaletteScreen } from './palette-screen';
import { commonSettings } from './palette-settings';

/** What ⌘K suggests on `screen` before typing */
export function suggestedGroups(screen: TPaletteScreen, rows: TPaletteRows): TGroup[] {
	const { pages, pageItem, openPage, recent, actions, sections, settings, changes, versions } =
		rows;
	const listed = new Set(pages.map((page) => page.path));
	const recentIn = (isIn: (path: string) => boolean): TItem[] =>
		recent
			.filter((path) => listed.has(path) && path !== openPage && isIn(path))
			.slice(0, RECENT_PAGES)
			.map((path) => pageItem(path, `recent:${path}`));
	const suggested = (screenOf: TAction['screen']): TItem[] =>
		actions
			.filter((action) => action.screen === screenOf && action.item.isSearchOnly !== true)
			.map((action) => action.item);
	switch (screen.kind) {
		case 'settings':
			return shownGroups(
				[
					{ label: 'Sections', items: sections },
					{ label: 'Common settings', items: commonSettings(settings) }
				],
				''
			);
		case 'versions':
			return shownGroups(
				[
					{ label: 'Changes', items: suggested('versions') },
					{ label: 'Waiting', items: toldApart(changes.slice(0, WAITING_COUNT)) },
					{ label: 'Latest versions', items: versions.slice(0, VERSIONS_COUNT) }
				],
				''
			);
		case 'database':
			return shownGroups(
				[
					{ label: 'This database', items: suggested('database') },
					{
						label: 'Recent rows',
						items: toldApart(
							recentIn((path) => isRowOf(screen.path, path)).map((item) =>
								rowItem(item, screen.path)
							)
						)
					}
				],
				''
			);
		default: {
			// As Notion's: the pages opened last, without the one open; a workspace opened for the first time has
			// none yet, so its first pages show instead
			const recentItems = recentIn(() => true);
			const first =
				recentItems.length > 0
					? []
					: pages
							.filter((page) => page.path !== openPage)
							.slice(0, RECENT_PAGES)
							.map((page) => pageItem(page.path));
			return shownGroups(
				[
					{ label: 'Recent', items: toldApart(recentItems) },
					{ label: 'Pages', items: first },
					{ label: 'This page', items: suggested('page') }
				],
				''
			);
		}
	}
}

/** What `query` finds, kept to `scope` */
export function typedGroups(
	query: string,
	{ screen, scope }: { screen: TPaletteScreen; scope: TPaletteScope | null },
	rows: TPaletteRows
): TGroup[] {
	const { pages, pageItem, recent, edited, hits, actions, sections, settings, changes, versions } =
		rows;
	const isIn = inScope(scope);
	const database = screen.kind === 'database' ? screen : null;
	const matching = (isListed: (path: string) => boolean): TItem[] =>
		rankPages(
			pages.filter((page) => isIn.pages && isListed(page.path)),
			query,
			LIST_LIMIT,
			{ recent, edited }
		).map(({ path, positions }): TItem => ({ ...pageItem(path), matches: positions }));
	const isOwnRow = (path: string): boolean => database != null && isRowOf(database.path, path);
	const ownRows = matching(isOwnRow);
	const matchingPages = matching((path) => !isOwnRow(path));
	const shown = new Set([...ownRows, ...matchingPages].map((item) => item.id));
	// Pages whose text matches come last, unless their name already matched, in Rust's order of relevance. When no
	// page has every word, Rust answers the pages with most of them instead, which show as partial matches.
	const textHits = hits
		.filter((hit) => !shown.has(hit.path) && isIn.pages)
		.map((hit): { isPartial: boolean; item: TItem } => ({
			isPartial: hit.partial,
			item: { ...pageItem(hit.path, `text:${hit.path}`), snippet: hit.snippet }
		}));
	const rankActions = (isListed: (action: TAction) => boolean): ReturnType<typeof rankNamed> =>
		rankNamed(
			actions
				.filter((action) => isIn.action(action.screen) && isListed(action))
				.map((action) => action.item),
			query
		);
	const matchingActions = rankActions((action) => action.screen !== 'database');
	return shownGroups(
		typedOrder({
			database:
				database != null
					? {
							name: database.name,
							rows: ownRows.map((item) => rowItem(item, database.path)),
							actions: rankActions((action) => action.screen === 'database').items
						}
					: undefined,
			pages: matchingPages,
			actions: matchingActions.items,
			isActionNamed: matchingActions.isNamed,
			settings: isIn.settings ? rankNamed([...sections, ...settings], query).items : [],
			changes: isIn.versions ? rankNamed(changes, query).items : [],
			versions: isIn.versions ? rankNamed(versions, query).items : [],
			byText: textHits.filter((hit) => !hit.isPartial).map((hit) => hit.item),
			partial: textHits.filter((hit) => hit.isPartial).map((hit) => hit.item)
		}),
		query
	);
}

/** What ⌘K can list with a workspace open */
export interface TPaletteRows {
	pages: TPalettePage[];
	/** The row of the page at `path`, with an id of its own where the page may show twice */
	pageItem: (path: string, id?: string) => TItem;
	/** The page open as ⌘K opened, which its recent pages leave out */
	openPage: string | null;
	/** The pages opened last, the latest first */
	recent: string[];
	/** Each page's and database's place by its last edit, the latest 0 */
	edited: ReadonlyMap<string, number>;
	/** The pages whose text matches, in Rust's order */
	hits: SearchHit[];
	actions: TAction[];
	sections: TItem[];
	settings: TItem[];
	changes: TItem[];
	versions: TItem[];
}

/** An action with the screen it belongs to, where it is suggested and kept under the screen's chip */
export interface TAction {
	screen?: 'page' | 'database' | 'versions';
	item: TItem;
}

/** Whether the page at `path` is in the database at `database`, one of its rows or a page inside one */
function isRowOf(database: string, path: string): boolean {
	return path.startsWith(`${database}/`);
}

/** A database's row under its database's name, see `trailWithin` */
function rowItem(item: TItem, database: string): TItem {
	return { ...item, ancestors: trailWithin(item.ancestors ?? [], database) };
}

/** What a scope keeps of the typed results: Versions' or the settings */
function inScope(scope: TPaletteScope | null): {
	pages: boolean;
	action: (screen: TAction['screen']) => boolean;
	settings: boolean;
	versions: boolean;
} {
	switch (scope) {
		case null:
			return { pages: true, action: () => true, settings: true, versions: true };
		case 'settings':
			return { pages: false, action: () => false, settings: true, versions: false };
		case 'versions':
			return {
				pages: false,
				action: (screen) => screen === 'versions',
				settings: false,
				versions: true
			};
	}
}

// Recent pages and rows shown before typing, Notion's handful, changes waiting and the latest versions in Versions
const RECENT_PAGES = 6;
const WAITING_COUNT = 8;
const VERSIONS_COUNT = 5;
