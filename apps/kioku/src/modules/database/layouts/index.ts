import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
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

/**
 * The layouts the workspace's apps add, such as Habits' Year, which the apps module keeps as the apps change, see
 * `docs/apps.md`. One window shows one workspace, so one list serves it.
 */
export const $appLayouts = createState<readonly TLayout[]>([]);

/** Every layout the view menus offer: the built-ins, then the apps' */
export function useLayouts(): readonly TLayout[] {
	const apps = useFeatureState($appLayouts);
	return apps.length === 0 ? LAYOUTS : [...LAYOUTS, ...apps];
}

/** `layoutOf`, drawn again when the apps' layouts change, such as when they are first listed */
export function useLayoutOf(view: Pick<TView, 'type' | 'otherType'>): TLayout {
	useFeatureState($appLayouts);
	return layoutOf(view);
}

/** What tells a layout from the others in a menu: its `type:`, an app's own included */
export function layoutKey(layout: TLayout): string {
	return layout.appType ?? layout.type;
}

/**
 * The view's layout; a view without `type:` is a table, as database.yaml reads it, and so is one of an app the
 * workspace doesn't have
 */
export function layoutOf(view: Pick<TView, 'type' | 'otherType'>): TLayout {
	if (view.otherType != null) {
		return $appLayouts.get().find((layout) => layout.appType === view.otherType) ?? table;
	}
	return LAYOUTS.find((layout) => layout.type === view.type) ?? table;
}
