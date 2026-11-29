/** Notion's colours, the values `color=` and `background=` take, which Color in the menus sets */
export const COLORS = [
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

export type TColor = (typeof COLORS)[number];

export function isColor(value: string): value is TColor {
	return (COLORS as readonly string[]).includes(value);
}

/** A block's or text's colours as the menus show them: Notion's text colour or background, `null` for none */
export interface TColorAttrs {
	color: string | null;
	background: string | null;
}

/**
 * Notion's colour choice: a text colour or a background, never both, so picking one clears the other. `default`
 * clears both.
 */
export function pickColor(key: 'color' | 'background', color: TColor): TColorAttrs {
	return {
		color: key === 'color' && color !== 'default' ? color : null,
		background: key === 'background' && color !== 'default' ? color : null
	};
}
