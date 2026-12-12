import type { ViewRequest } from '@/environment';
import type { TDatabaseSchema, TView } from '../database';
import { viewRequest } from './view-query';

/** Where a database's view shows: on the database's own page, or in a view block in the page `thisPath` */
export type TViewPlace = { kind: 'page' } | { kind: 'block'; thisPath: string };

/** A database's own page, the one place of its kind */
export const PAGE_PLACE: TViewPlace = { kind: 'page' };

/** The page a view at `place` shows in, which `contains: $this` means, `null` on the database's own page */
export function thisPathOf(place: TViewPlace): string | null {
	return place.kind === 'block' ? place.thisPath : null;
}

/**
 * What `view` of the database at `folder` asks Rust to show at `place`, with `search` typed. A view and its read ahead
 * ask through it, so the answer read ahead is the one the view asks for.
 */
export function placeRequest(
	place: TViewPlace,
	folder: string,
	schema: TDatabaseSchema,
	view: TView,
	search = ''
): ViewRequest {
	return viewRequest(folder, schema, { kind: 'shown', view }, thisPathOf(place), search);
}

/** How many rows a view without a load limit of its own shows at `place`, `null` for all of them */
export function defaultLimitOf(place: TViewPlace): number | null {
	return place.kind === 'block' ? VIEW_BLOCK_ROWS : null;
}

/** How many rows `view` shows at `place` until "Load more", `null` for all of them */
export function limitOf(place: TViewPlace, view: TView): number | null {
	return view.limit ?? defaultLimitOf(place);
}

// Rows a view in a page shows before "Load more" while the view has no `limit`, Notion's load limit, so a page with
// several big views opens fast
const VIEW_BLOCK_ROWS = 10;
