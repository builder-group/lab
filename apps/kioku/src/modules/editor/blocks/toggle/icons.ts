import { createLucideIcon, type LucideIcon, type LucideIconNode } from 'lucide-react';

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

export const ToggleHeading1: LucideIcon = createLucideIcon('ToggleHeading1', [
	TRIANGLE,
	...H,
	['path', { d: 'm17 12 3-2v8', key: 'one' }]
]);

export const ToggleHeading2: LucideIcon = createLucideIcon('ToggleHeading2', [
	TRIANGLE,
	...H,
	['path', { d: 'M21 18h-4c0-4 4-3 4-6 0-1.5-2-2.5-4-1', key: 'two' }]
]);

export const ToggleHeading3: LucideIcon = createLucideIcon('ToggleHeading3', [
	TRIANGLE,
	...H,
	['path', { d: 'M17.5 10.5c1.7-1 3.5 0 3.5 1.5a2 2 0 0 1-2 2', key: 'three-top' }],
	['path', { d: 'M17 17.5c2 1.5 4 .3 4-1.5a2 2 0 0 0-2-2', key: 'three-bottom' }]
]);
