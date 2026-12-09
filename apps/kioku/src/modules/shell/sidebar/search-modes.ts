import type { TTabMode } from '../../workspace';

/**
 * What the sidebar's search field says in each mode: ⌘K's words for the chip it opens with there, Versions' and
 * Settings', which keep its results to that kind until ⌫ widens them, see docs/decisions/commands-in-search.md
 */
export const SEARCH_PLACEHOLDERS: Record<TTabMode, string> = {
	pages: 'Search',
	versions: 'Search versions',
	settings: 'Search settings'
};
