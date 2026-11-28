import type React from 'react';
import type { TProperty } from './database';

/** Notion's option colours, by the name `color:` takes in database.yaml */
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

// Colours an option without `color:` gets from its name; `default` only shows when written
const PICKED: readonly TOptionColor[] = OPTION_COLORS.slice(1);
/** A status option's dot shows its group, whatever the option's colour: gray, blue or green like Notion's */
export const GROUP_COLORS = { todo: 'gray', doing: 'blue', done: 'green' } as const;

export function isOptionColor(value: unknown): value is TOptionColor {
	return OPTION_COLORS.includes(value as TOptionColor);
}

/**
 * An option's colour: its `color:` in database.yaml, or one picked from its name, so the same option has the
 * same colour everywhere and after every restart, and options of one status group still differ
 */
export function optionColor(property: TProperty, option: string): TOptionColor {
	const chosen = property.colors?.[option];
	if (chosen != null) {
		return chosen;
	}
	return PICKED[hash(option.trim().toLowerCase()) % PICKED.length] ?? 'gray';
}

/**
 * The colour as CSS variables for `OPTION_PILL`: `--option` is the colour, which the fill and text mix with the
 * surface and the text colour, see `--option-fill` in styles.css
 */
export function optionStyle(color: TOptionColor): React.CSSProperties {
	return { '--option': `var(--option-${color})` } as React.CSSProperties;
}

export const OPTION_PILL =
	'bg-[color-mix(in_oklch,var(--option)_var(--option-fill),transparent)] text-[color-mix(in_oklch,var(--option)_var(--option-ink),var(--fg))]';

// FNV-1a, small and stable across runs
function hash(text: string): number {
	let value = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		value ^= text.charCodeAt(i);
		value = Math.imul(value, 0x01000193);
	}
	return value >>> 0;
}
