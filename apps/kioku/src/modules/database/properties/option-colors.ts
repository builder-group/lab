import type React from 'react';
import type { TProperty } from '../database';

/** Notion's option colors, by the name `color:` takes in database.yaml */
export const OPTION_COLORS = [
	'default',
	'gray',
	'brown',
	'orange',
	'yellow',
	'green',
	'blue',
	'purple',
	'pink',
	'red'
] as const;

export type TOptionColor = (typeof OPTION_COLORS)[number];

/**
 * An option's color as it shows, as Rust works it out for each option (`optionColors`, see
 * `definition::option_colors`): its `color:` in database.yaml, a status option's group color like Notion's, or one
 * picked from its name. A value that isn't one of the property's options shows in `default`.
 */
export function optionColor(property: TProperty, option: string): TOptionColor {
	return property.optionColors?.[option] ?? 'default';
}

/** The color as CSS variables for `OPTION_PILL`, a fill and a text color per theme, see styles.css */
export function optionStyle(color: TOptionColor): React.CSSProperties {
	return {
		'--option-bg': `var(--option-${color}-bg)`,
		'--option-fg': `var(--option-${color}-fg)`
	} as React.CSSProperties;
}

export const OPTION_PILL = 'bg-(--option-bg) text-(--option-fg)';
