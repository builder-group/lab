import { createLucideIcon } from 'lucide-react';
import React from 'react';
import type { TIconProps } from './types';

/*
 * Kioku's own glyphs, drawn for Kioku on Lucide's 24px grid with its 2px round strokes, so they sit beside Lucide's
 * icons without showing a seam
 */

/**
 * A change made outside Kioku, by another editor, a script or git: a page with a dashed edge, since Kioku didn't
 * write it, and a pen
 */
export const OutsideEditIcon: React.FC<TIconProps> = (props) => {
	const { size = 24, strokeWidth = 2, absoluteStrokeWidth: _, ...rest } = props;
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={strokeWidth}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
			{...rest}
		>
			<path d="M10 22H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8l6 6v2" strokeDasharray="3 3.2" />
			<path d="M14 2v6h6" />
			<path d="M19.4 12.6a1.9 1.9 0 0 1 2.7 2.7L16 21.4l-3.5 1 1-3.5z" />
		</svg>
	);
};

// Where a page opens, and the page panel, drawn with Lucide's own `createLucideIcon`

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
