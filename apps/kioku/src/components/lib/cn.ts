import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/*
 * The app's own type sizes beyond Tailwind's scale, so `text-value` replaces `text-sm` rather than a text color, and
 * the size bundles, glyph recipes and regions of tokens.css's "Sizes by place" as one group each, so a later one wins
 */
const twMerge = extendTailwindMerge<'control-size' | 'density' | 'rows' | 'glyph'>({
	extend: {
		theme: { text: ['value'] },
		classGroups: {
			'control-size': [{ control: ['small', 'regular', 'large', 'xl'] }],
			'density': [{ density: ['pane', 'page', 'bar', 'sidebar', 'panel', 'popup', 'palette'] }],
			'rows': [{ rows: ['menu', 'sidebar', 'list'] }],
			'glyph': [{ glyph: ['bar', 'tool', 'block', 'action', 'disclosure'] }]
		}
	}
});

export function cn(...inputs: ClassValue[]): string {
	return twMerge(clsx(inputs));
}
