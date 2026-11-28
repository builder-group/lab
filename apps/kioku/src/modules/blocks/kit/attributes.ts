/*
 * Attributes in Pandoc's `{key=value}` form, the one syntax for what Markdown has no syntax for, such as Notion's
 * colours: `[text]{color=red}` around text, and `{background=gray}` at the end of a block's first line. Kioku
 * reads Pandoc's `.red` class as `color=red` and keeps keys it doesn't know as written; it writes colours first,
 * always as `color=` and `background=`.
 */

/** Notion's colours, the values `color=` and `background=` take */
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

/** Attributes as read: `key=value` pairs in the order written, then other tokens, such as `#id`, as written */
export interface TAttributes {
	values: Record<string, string>;
	tokens: string[];
}

export function isColor(value: string): value is TColor {
	return (COLORS as readonly string[]).includes(value);
}

/**
 * The attributes inside `{` … `}`, `null` when the text isn't attributes, such as `{5}` or `{a b}`, so it stays
 * text
 */
export function parseAttributes(inner: string): TAttributes | null {
	const attributes: TAttributes = { values: {}, tokens: [] };
	let rest = inner.trim();
	if (rest === '') {
		return null;
	}
	while (rest !== '') {
		const match = TOKEN.exec(rest);
		if (match == null) {
			return null;
		}
		const [token, key, double, single, bare] = match;
		if (key != null) {
			attributes.values[key] = double ?? single ?? bare ?? '';
		} else if (token.startsWith('.') && isColor(token.slice(1)) && token !== '.default') {
			attributes.values['color'] ??= token.slice(1);
		} else {
			attributes.tokens.push(token);
		}
		rest = rest.slice(token.length).trimStart();
	}
	return attributes;
}

// `key=value`, `key="value"`, `key='value'`, `.class` or `#id`
const TOKEN =
	/^(?:([A-Za-z_][\w-]*)=(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|([^\s"'{}]+))|[.#][A-Za-z_][\w-]*)/;

/** `{color=red …}`, colours first, or an empty string when there is nothing to write */
export function serializeAttributes(attributes: TAttributes): string {
	const { color, background, ...others } = attributes.values;
	const pairs = [
		...(color != null ? [['color', color] as const] : []),
		...(background != null ? [['background', background] as const] : []),
		...Object.entries(others)
	].map(([key, value]) => `${key}=${quote(value)}`);
	const parts = [...pairs, ...attributes.tokens];
	return parts.length > 0 ? `{${parts.join(' ')}}` : '';
}

function quote(value: string): string {
	return value !== '' && /^[^\s"'{}]+$/.test(value)
		? value
		: `"${value.replace(/["\\]/g, (c) => `\\${c}`)}"`;
}

/** Attributes written at the end of a line after a space, `Title {color=red}`, and the line without them */
export function splitTrailingAttributes(
	line: string
): { text: string; attributes: TAttributes } | null {
	const match = TRAILING.exec(line);
	const attributes = match != null ? parseAttributes(match[1] ?? '') : null;
	if (match == null || attributes == null) {
		return null;
	}
	return { text: line.slice(0, match.index), attributes };
}

const TRAILING = /[ \t]+\{([^{}\n]*)\}[ \t]*$/;

// MARK: - Editor nodes

/**
 * The editor attributes of a block or text that takes colours: Notion's text colour and background, and the rest of
 * its attributes as Kioku writes them, without braces, so they survive editing
 */
export interface TColorAttrs {
	color: string | null;
	background: string | null;
	attributes: string;
}

/** ProseMirror attribute specs for `TColorAttrs` */
export const COLOR_ATTR_SPECS = {
	color: { default: null },
	background: { default: null },
	attributes: { default: '', validate: 'string' }
};

/** What a node or mark stores of attributes read from Markdown */
export function toColorAttrs(attributes: TAttributes | null | undefined): TColorAttrs {
	if (attributes == null) {
		return { color: null, background: null, attributes: '' };
	}
	const { color, background, ...values } = attributes.values;
	return {
		color: color ?? null,
		background: background ?? null,
		attributes: serializeAttributes({ values, tokens: attributes.tokens }).slice(1, -1)
	};
}

/** The attributes a node or mark writes back, `{color=red …}` or an empty string */
export function colorAttrsText(attrs: Record<string, unknown>): string {
	const rest = parseAttributes(String(attrs['attributes'] ?? '')) ?? { values: {}, tokens: [] };
	const color = attrs['color'];
	const background = attrs['background'];
	return serializeAttributes({
		values: {
			...(typeof color === 'string' ? { color } : {}),
			...(typeof background === 'string' ? { background } : {}),
			...rest.values
		},
		tokens: rest.tokens
	});
}

/** `data-color` and `data-background` for the DOM, which styles.css colours */
export function colorDOMAttrs(attrs: Record<string, unknown>): Record<string, string> {
	const dom: Record<string, string> = {};
	if (typeof attrs['color'] === 'string') {
		dom['data-color'] = attrs['color'];
	}
	if (typeof attrs['background'] === 'string') {
		dom['data-background'] = attrs['background'];
	}
	return dom;
}

/** Sets `data-color` and `data-background` on a node view's element, as `colorDOMAttrs` gives them */
export function setColorDataset(dom: HTMLElement, attrs: Record<string, unknown>): void {
	for (const key of ['color', 'background']) {
		const value = attrs[key];
		if (typeof value === 'string') {
			dom.setAttribute(`data-${key}`, value);
		} else {
			dom.removeAttribute(`data-${key}`);
		}
	}
}

/**
 * Notion's colour choice: a text colour or a background, never both, so picking one clears the other. `default`
 * clears both.
 */
export function pickColor(
	attrs: Record<string, unknown>,
	key: 'color' | 'background',
	color: TColor
): Record<string, unknown> {
	return {
		...attrs,
		color: key === 'color' && color !== 'default' ? color : null,
		background: key === 'background' && color !== 'default' ? color : null
	};
}
