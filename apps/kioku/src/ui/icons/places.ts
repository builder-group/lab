import type { TIcon } from '@/components';
import { CenterPeekIcon, FullPageIcon, PagePanelIcon, SidePeekIcon } from './glyphs';

/** A place a page opens in: beside the tab's page, over it, in the tab itself, or the page panel beside a page */
export type TPagePlace = 'side_peek' | 'center_peek' | 'full_page' | 'page_panel';

/**
 * Each place's one icon, which every menu row, button and tooltip that opens the place shows, so an icon always says
 * where a page goes, as Notion's peek icons do. The peek modes share a view's "Open pages in" names, so a view's
 * setting reads its icon here too. Modules take a place's icon from here only, which `pnpm lint` keeps.
 */
export const PLACE_ICONS = {
	side_peek: SidePeekIcon,
	center_peek: CenterPeekIcon,
	full_page: FullPageIcon,
	page_panel: PagePanelIcon
} as const satisfies Record<TPagePlace, TIcon>;
