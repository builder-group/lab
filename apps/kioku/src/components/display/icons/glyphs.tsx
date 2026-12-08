import { createLucideIcon, type LucideIconNode } from 'lucide-react';
import React from 'react';
import type { TIconProps } from './types';

/*
 * Kioku's own glyphs, drawn for Kioku on Lucide's 24px grid with its round caps and joins, in the `lucide` class, so
 * their stroke follows `--icon-stroke` as Lucide's do and they sit beside Lucide's icons without showing a seam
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

/*
 * The Mac's own shapes where Lucide's read as a web app's, drawn after SF Symbols: the sidebar toggle, the settings gear
 * and the folder, see docs/decisions/icons.md
 */

/** Shows or hides the sidebar, SF's `sidebar.left`: a wide window with a narrow panel on its left */
export const PanelLeftIcon = createLucideIcon('panel-left', [
	['rect', { x: '2', y: '4.5', width: '20', height: '15', rx: '3', key: 'window' }],
	['path', { d: 'M9 4.5v15', key: 'divider' }],
	['path', { d: 'M4.75 8.5h1.5', key: 'line-1' }],
	['path', { d: 'M4.75 11.5h1.5', key: 'line-2' }]
]);

/** Settings, SF's `gearshape`: eight rounded teeth around a hole, after Phosphor's `gear` (MIT), as strokes */
export const SettingsIcon = createLucideIcon('settings', [
	[
		'path',
		{
			d: 'M10.19 4.72L10.26 2.15A10 10 0 0 1 13.74 2.15L13.81 4.72A7.5 7.5 0 0 1 15.86 5.57L17.74 3.81A10 10 0 0 1 20.19 6.26L18.43 8.14A7.5 7.5 0 0 1 19.28 10.19L21.85 10.26A10 10 0 0 1 21.85 13.74L19.28 13.81A7.5 7.5 0 0 1 18.43 15.86L20.19 17.74A10 10 0 0 1 17.74 20.19L15.86 18.43A7.5 7.5 0 0 1 13.81 19.28L13.74 21.85A10 10 0 0 1 10.26 21.85L10.19 19.28A7.5 7.5 0 0 1 8.14 18.43L6.26 20.19A10 10 0 0 1 3.81 17.74L5.57 15.86A7.5 7.5 0 0 1 4.72 13.81L2.15 13.74A10 10 0 0 1 2.15 10.26L4.72 10.19A7.5 7.5 0 0 1 5.57 8.14L3.81 6.26A10 10 0 0 1 6.26 3.81L8.14 5.57A7.5 7.5 0 0 1 10.19 4.72Z',
			key: 'teeth'
		}
	],
	['circle', { cx: '12', cy: '12', r: '3.25', key: 'hole' }]
]);

/** A pop-up button's glyph, SF's `chevron.up.chevron.down`: two flat chevrons close together, 8 by 11 at 14px */
export const PopUpChevronsIcon = createLucideIcon('pop-up-chevrons', [
	['path', { d: 'M6.5 9.75 12 4.75 17.5 9.75', key: 'up' }],
	['path', { d: 'M6.5 14.25 12 19.25 17.5 14.25', key: 'down' }]
]);

/** A folder, Lucide's widened to SF's `folder`, about 1.3 times as wide as tall */
export const FolderIcon = createLucideIcon('folder', [
	[
		'path',
		{
			d: 'M4 19.5h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-7.5a2 2 0 0 1-1.6-.8l-.8-.9a2 2 0 0 0-1.6-.8H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2Z',
			key: 'folder'
		}
	]
]);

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
	['rect', { x: '7', y: '8.5', width: '10', height: '7', rx: '1', ...FILLED, key: 'page' }]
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
