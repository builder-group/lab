import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge, validators } from 'tailwind-merge';

/*
 * The type scale by name, the app's own sizes included, so `text-value` replaces `text-sm` rather than a text color,
 * and the size bundles, glyph recipes and regions of tokens.css's "Sizes by place" as one group each, so a later one
 * wins. A size of the scale sets its line height with it and replaces a `leading-*` before it; one of its own,
 * such as a `text-(length:…)`, sets only the size, so the `leading-*` stays.
 */
const twMerge = extendTailwindMerge<'type-scale' | 'control-size' | 'density' | 'rows' | 'glyph'>({
	override: {
		classGroups: {
			'font-size': [{ text: [validators.isArbitraryVariableLength, validators.isArbitraryLength] }]
		},
		conflictingClassGroups: { 'font-size': ['type-scale'] }
	},
	extend: {
		conflictingClassGroups: { 'type-scale': ['font-size', 'leading'] },
		classGroups: {
			'type-scale': [{ text: ['xs', 'sm', 'base', 'lg', 'xl', '2xl', 'value', 'code-block'] }],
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
