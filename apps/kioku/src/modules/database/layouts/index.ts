import type { TView } from '../database';
import { board } from './board/board';
import { gallery } from './gallery/gallery';
import { list } from './list/list';
import { table } from './table/table';
import type { TLayout } from './types';

export type * from './types';

/*
 * The layouts a view shows its rows in, one folder each with its descriptor, see `TLayout` and `docs/extending.md`.
 * Only the code that picks a layout imports this list: the layouts' parts, which every layout builds on, are given
 * the layout they need, so they never import the layouts.
 */

/** Every layout, in the order the view menu offers them, as Rust's `VIEW_TYPES` lists them */
export const LAYOUTS: readonly TLayout[] = [table, board, list, gallery];

/** The view's layout; a view without `type:` is a table, as database.yaml reads it */
export function layoutOf(view: Pick<TView, 'type'>): TLayout {
	return LAYOUTS.find((layout) => layout.type === view.type) ?? table;
}
