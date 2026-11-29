import type { CSSProperties } from 'react';

/**
 * Covers that ship with Kioku, named in frontmatter as `cover: sand`. Any other value is an image path relative
 * to the page, like an image in the page's text.
 */
export const COVERS: TCover[] = [
	{
		name: 'sand',
		label: 'Sand',
		background: 'linear-gradient(135deg, oklch(93% 0.03 80), oklch(86% 0.05 60))'
	},
	{
		name: 'dusk',
		label: 'Dusk',
		background: 'linear-gradient(135deg, oklch(80% 0.08 300), oklch(72% 0.12 20))'
	},
	{
		name: 'sea',
		label: 'Sea',
		background: 'linear-gradient(135deg, oklch(86% 0.06 200), oklch(68% 0.1 240))'
	},
	{
		name: 'moss',
		label: 'Moss',
		background: 'linear-gradient(135deg, oklch(88% 0.06 140), oklch(70% 0.09 160))'
	},
	{
		name: 'ink',
		label: 'Ink',
		background: 'linear-gradient(135deg, oklch(42% 0.03 270), oklch(24% 0.02 270))'
	},
	{ name: 'rose', label: 'Rose', background: 'oklch(88% 0.05 10)' },
	{ name: 'sky', label: 'Sky', background: 'oklch(88% 0.05 235)' },
	{ name: 'stone', label: 'Stone', background: 'oklch(90% 0.005 290)' }
];

export interface TCover {
	name: string;
	label: string;
	background: string;
}

/** The style of a built-in cover, or `null` for an image cover */
export function coverStyle(cover: string): CSSProperties | null {
	const preset = COVERS.find((c) => c.name === cover);
	return preset == null ? null : { background: preset.background };
}
