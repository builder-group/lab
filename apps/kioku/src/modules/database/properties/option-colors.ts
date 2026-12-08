import type React from 'react';
import type { OptionColor } from '@/environment';
import type { TProperty } from '../database';

/**
 * An option's color as it shows, as Rust works it out for each option (`optionColors`, see
 * `definition::option_colors`): its `color:` in database.yaml, a status option's group color like Notion's, or one
 * picked from its name. A value that isn't one of the property's options shows in `default`.
 */
export function optionColor(property: TProperty, option: string): OptionColor {
	return property.optionColors?.[option] ?? 'default';
}

/** The color as CSS variables for `OPTION_PILL`, a fill and a text color per theme, see option-colors.css */
export function optionStyle(color: OptionColor): React.CSSProperties {
	return {
		'--option-bg': `var(--option-${color}-bg)`,
		'--option-fg': `var(--option-${color}-fg)`
	} as React.CSSProperties;
}

/**
 * An option's fill, as an image over `--row-value-surface`, so a translucent one, Default's, keeps its look on a
 * highlighted row's blue rather than tinting with it
 */
export const OPTION_FILL =
	'bg-(--row-value-surface,transparent) bg-[image:linear-gradient(var(--option-bg),var(--option-bg))]';

export const OPTION_PILL = `${OPTION_FILL} text-(--option-fg)`;
