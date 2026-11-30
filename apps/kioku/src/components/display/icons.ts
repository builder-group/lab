import { createLucideIcon } from 'lucide-react';

// Kioku's own icons where Lucide has none, drawn on Lucide's 24px grid with its stroke so they sit beside its icons

// A window with the page it opens drawn filled inside, as Notion shows where a database row opens
const WINDOW = [
	'rect',
	{ x: '3', y: '5', width: '18', height: '14', rx: '2', key: 'window' }
] as const;
const FILLED = { fill: 'currentColor', stroke: 'none' } as const;

/** Opens a page in the side peek: the page on the window's right */
export const SidePeekIcon = createLucideIcon('side-peek', [
	[...WINDOW],
	['rect', { x: '12', y: '8', width: '6', height: '8', rx: '1', ...FILLED, key: 'page' }]
]);

/** Opens a page in the center peek: the page in the window's middle */
export const CenterPeekIcon = createLucideIcon('center-peek', [
	[...WINDOW],
	['rect', { x: '8', y: '9.5', width: '8', height: '5', rx: '1', ...FILLED, key: 'page' }]
]);

/** Opens a page as a full page: the page filling the window */
export const FullPageIcon = createLucideIcon('full-page', [
	[...WINDOW],
	['rect', { x: '5.5', y: '7.5', width: '13', height: '9', rx: '0.5', ...FILLED, key: 'page' }]
]);

/** The page panel: a column on the window's right holding a page's details */
export const PagePanelIcon = createLucideIcon('page-panel', [
	[...WINDOW],
	['path', { d: 'M13 5v14', key: 'divider' }],
	['path', { d: 'M16 9.5h2', key: 'line-1' }],
	['path', { d: 'M16 13h2', key: 'line-2' }]
]);
