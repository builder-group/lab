import { createLucideIcon, type LucideIconNode } from 'lucide-react';
import React from 'react';
import type { TIconProps } from '@/components';

/*
 * Kioku's own glyphs, drawn on Lucide's 24px grid with its round caps and joins, in the `lucide` class, so their
 * stroke follows `--icon-stroke` as Lucide's do and they sit beside Lucide's icons without showing a seam
 */

/**
 * A change made outside Kioku, by another editor, a script or git: a page with a dashed edge, since Kioku didn't
 * write it, and a pen
 */
export const OutsideEditIcon: React.FC<TIconProps> = (props) => {
	const { size = 24, absoluteStrokeWidth: _, className, ...rest } = props;
	return (
		<svg
			className={className == null ? 'lucide' : `lucide ${className}`}
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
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

// The sidebar toggle's window, SF's, so every window drawn is one shape and as large as Lucide's glyphs beside it, with
// the page it opens filled inside, as Notion shows where a database row opens
const WINDOW = [
	'rect',
	{ x: '2', y: '4.5', width: '20', height: '15', rx: '3', key: 'window' }
] as const;
const FILLED = { fill: 'currentColor', stroke: 'none' } as const;

/** Opens a page in the side peek: the page on the window's right */
export const SidePeekIcon = createLucideIcon('side-peek', [
	[...WINDOW],
	['rect', { x: '13', y: '8', width: '6', height: '8', rx: '1', ...FILLED, key: 'page' }]
]);

/** Opens a page in the center peek: the page in the window's middle */
export const CenterPeekIcon = createLucideIcon('center-peek', [
	[...WINDOW],
	['rect', { x: '8', y: '8.5', width: '8', height: '7', rx: '1', ...FILLED, key: 'page' }]
]);

/**
 * Opens a page as a full page: the page filling the window, tinted, since as much solid fill would outweigh every other
 * glyph
 */
export const FullPageIcon = createLucideIcon('full-page', [
	[...WINDOW],
	[
		'rect',
		{
			x: '5',
			y: '7.5',
			width: '14',
			height: '9',
			rx: '1',
			...FILLED,
			fillOpacity: '0.25',
			key: 'page'
		}
	]
]);

/** The page panel: a column on the window's right holding a page's details */
export const PagePanelIcon = createLucideIcon('page-panel', [
	[...WINDOW],
	['path', { d: 'M15 4.5v15', key: 'divider' }],
	['path', { d: 'M17.75 8.5h1.5', key: 'line-1' }],
	['path', { d: 'M17.75 11.5h1.5', key: 'line-2' }]
]);

/*
 * Toggle headings' icons, like Notion's: a triangle before Lucide's heading glyph, whose H moves right to make room.
 * The level's digit is Lucide's own.
 */

const TRIANGLE: LucideIconNode = ['path', { d: 'm3 9.5 2.5 2.5L3 14.5', key: 'triangle' }];
const H: LucideIconNode[] = [
	['path', { d: 'M8 12h6', key: 'bar' }],
	['path', { d: 'M8 18V6', key: 'left' }],
	['path', { d: 'M14 18V6', key: 'right' }]
];

export const ToggleHeading1Icon = createLucideIcon('ToggleHeading1', [
	TRIANGLE,
	...H,
	['path', { d: 'm17 12 3-2v8', key: 'one' }]
]);

export const ToggleHeading2Icon = createLucideIcon('ToggleHeading2', [
	TRIANGLE,
	...H,
	['path', { d: 'M21 18h-4c0-4 4-3 4-6 0-1.5-2-2.5-4-1', key: 'two' }]
]);

export const ToggleHeading3Icon = createLucideIcon('ToggleHeading3', [
	TRIANGLE,
	...H,
	['path', { d: 'M17.5 10.5c1.7-1 3.5 0 3.5 1.5a2 2 0 0 1-2 2', key: 'three-top' }],
	['path', { d: 'M17 17.5c2 1.5 4 .3 4-1.5a2 2 0 0 0-2-2', key: 'three-bottom' }]
]);
