import type React from 'react';
import type { TProperty, TStatusGroup } from './database';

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

export function isOptionColor(value: unknown): value is TOptionColor {
	return OPTION_COLORS.includes(value as TOptionColor);
}

/**
 * An option's colour: its `color:` in database.yaml, a status option's group colour like Notion's, or one
 * picked from its name, so the same option has the same colour everywhere and after every restart. Options of
 * one select property take different colours while the palette lasts: one whose pick an option before it
 * already has takes the next free colour.
 */
export function optionColor(property: TProperty, option: string): TOptionColor {
	const colors = property.colors ?? {};
	const chosen = colors[option];
	if (chosen != null) {
		return chosen;
	}
	const group = property.type === 'status' ? property.groups?.[option] : undefined;
	if (group != null) {
		return GROUP_COLORS[group];
	}
	const options = property.options ?? [];
	if (!options.includes(option)) {
		return pick(option);
	}
	const taken = new Set<TOptionColor>(Object.values(colors));
	for (const name of options) {
		if (colors[name] != null) {
			continue;
		}
		let color = pick(name);
		for (let i = 1; taken.has(color) && i < PICKED.length; i++) {
			color = PICKED[(PICKED.indexOf(color) + 1) % PICKED.length] ?? color;
		}
		if (name === option) {
			return color;
		}
		taken.add(color);
	}
	return pick(option);
}

/** The colour as CSS variables for `OPTION_PILL`, a fill and a text colour per theme, see styles.css */
export function optionStyle(color: TOptionColor): React.CSSProperties {
	return {
		'--option-bg': `var(--option-${color}-bg)`,
		'--option-fg': `var(--option-${color}-fg)`
	} as React.CSSProperties;
}

// Notion's status colours: to-do gray, in progress blue, complete green
const GROUP_COLORS: Record<TStatusGroup, TOptionColor> = { todo: 'gray', doing: 'blue', done: 'green' };

export const OPTION_PILL = 'bg-(--option-bg) text-(--option-fg)';

function pick(option: string): TOptionColor {
	return PICKED[spread(hash(option.trim().toLowerCase())) % PICKED.length] ?? 'gray';
}

// FNV-1a, small and stable across runs
function hash(text: string): number {
	let value = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		value ^= text.charCodeAt(i);
		value = Math.imul(value, 0x01000193);
	}
	return value >>> 0;
}

// MurmurHash3's finalizer, since FNV-1a alone spread short names unevenly over the nine colours: Writing and
// Money shared one
function spread(value: number): number {
	let h = value;
	h ^= h >>> 16;
	h = Math.imul(h, 0x85ebca6b);
	h ^= h >>> 13;
	h = Math.imul(h, 0xc2b2ae35);
	h ^= h >>> 16;
	return h >>> 0;
}
