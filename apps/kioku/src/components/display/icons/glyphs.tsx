import { createLucideIcon } from 'lucide-react';

/*
 * The library's own glyphs, drawn on Lucide's 24px grid with its round caps and joins, in the `lucide` class, so their
 * stroke follows `--icon-stroke` as Lucide's do and they sit beside Lucide's icons without showing a seam
 */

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
