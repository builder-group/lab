import type { TTabMode } from '../../workspace';

/**
 * What the sidebar's search field and ⌘K say in each mode. Results are always the whole workspace's; the mode only
 * puts its own kind first, see docs/decisions/tabs-and-modes.md.
 */
export const SEARCH_PLACEHOLDERS: Record<TTabMode, string> = {
	pages: 'Search',
	versions: 'Search versions',
	settings: 'Search settings'
};
