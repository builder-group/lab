import type React from 'react';
import {
	AppWindowIcon,
	DatabaseIcon,
	LayersIcon,
	PanelsTopLeftIcon,
	PenLineIcon,
	ShapesIcon,
	SwatchBookIcon,
	TextCursorInputIcon,
	type TIcon
} from '@/components';

/**
 * The categories of Settings › Components, each a part of the Settings tab, listed under Components in its sidebar
 * and found by ⌘K. A category's examples load when it first shows. The library's categories show `@/components` alone,
 * as another app would take it; Kioku's show the app's own parts built on it.
 */
export const DESIGN_CATEGORIES = [
	{
		id: 'foundations',
		group: 'library',
		label: 'Foundations',
		icon: SwatchBookIcon,
		description: 'The tokens everything is drawn from, read from the stylesheets as they are',
		load: () => import('./foundations/Foundations').then((m) => m.FOUNDATIONS)
	},
	{
		id: 'inputs',
		group: 'library',
		label: 'Inputs',
		icon: TextCursorInputIcon,
		description: 'Buttons, fields and the controls that pick a value',
		load: () => import('./inputs/Inputs').then((m) => m.INPUTS)
	},
	{
		id: 'overlays',
		group: 'library',
		label: 'Overlays and menus',
		icon: LayersIcon,
		description: 'Everything that floats: menus, popovers, lists, dialogs, tooltips and toasts',
		load: () => import('./overlays/Overlays').then((m) => m.OVERLAYS)
	},
	{
		id: 'display',
		group: 'library',
		label: 'Display',
		icon: ShapesIcon,
		description: 'Small parts that show a value or a state: badges, keys, avatars, chips',
		load: () => import('./display/Display').then((m) => m.DISPLAY)
	},
	{
		id: 'layout',
		group: 'library',
		label: 'Layout and shell',
		icon: PanelsTopLeftIcon,
		description:
			"The window's frame: cards, columns, headers, the sidebar's rows and the floating bar",
		load: () => import('./layout/Layout').then((m) => m.LAYOUT)
	},
	{
		id: 'editor',
		group: 'kioku',
		label: 'Editor surfaces',
		icon: PenLineIcon,
		description:
			"The page editor's own chrome: the handle, the / menu, the block menu and the toolbars",
		load: () => import('./editor/Editor').then((m) => m.EDITOR)
	},
	{
		id: 'database',
		group: 'kioku',
		label: 'Database surfaces',
		icon: DatabaseIcon,
		description:
			"A database's values, chips and headers, as table cells, cards and a page's properties",
		load: () => import('./database/Database').then((m) => m.DATABASE)
	},
	{
		id: 'composites',
		group: 'kioku',
		label: 'Composites',
		icon: AppWindowIcon,
		description:
			"The parts together as the window ships them, and Kioku's own: the page's frame, its icons and colors, authors' marks",
		load: () => import('./composites/Composites').then((m) => m.COMPOSITES)
	}
] as const satisfies readonly TDesignCategory[];

export type TDesignCategoryId = (typeof DESIGN_CATEGORIES)[number]['id'];

/** Whose parts a category shows: the UI library's, or Kioku's own on it */
export const DESIGN_GROUPS = { library: 'UI library', kioku: 'Kioku' } as const;
export type TDesignGroup = keyof typeof DESIGN_GROUPS;

export interface TDesignCategory {
	id: string;
	group: TDesignGroup;
	label: string;
	icon: TIcon;
	/** What it holds, in one line, under its title */
	description: string;
	load: () => Promise<TCategoryContent>;
}

/** What a category's file gives: its examples, and the library's parts they show, which the coverage test counts */
export interface TCategoryContent {
	Examples: React.FC;
	covers: readonly unknown[];
}

/** The category `id` names, the first for an unknown one */
export function designCategory(id: string | null): (typeof DESIGN_CATEGORIES)[number] {
	return DESIGN_CATEGORIES.find((category) => category.id === id) ?? DESIGN_CATEGORIES[0];
}
