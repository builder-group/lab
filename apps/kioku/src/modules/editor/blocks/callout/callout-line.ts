import { isColor, type TColor } from '../../chrome/colors';

/*
 * A callout's first line as written, `> [!note] Title {background=red icon=🌱}`: GitHub's and Obsidian's form, with
 * its colour and an emoji other than its kind's in Pandoc's attributes at its end. Obsidian's `[!note|red]` reads
 * as a red background. The kernel reads callouts through the Markdown engine; the source view's diff reads the
 * line here to show it as the page does.
 */

/** The emoji a callout of each kind shows, like Notion's callout icon */
export const CALLOUT_ICONS: Record<string, string> = {
	note: '💡',
	info: 'ℹ️',
	tip: '✅',
	important: '❗️',
	warning: '⚠️',
	caution: '🛑',
	danger: '🛑'
};

const CALLOUT_MARKER = /^\[!([A-Za-z][\w-]*)(?:\|([^\]\n]*))?\]([+-]?)[ \t]*/;

/** The emoji a callout shows: its own, or its kind's */
export function calloutIcon(attrs: Record<string, unknown>): string {
	const icon = attrs['icon'];
	if (typeof icon === 'string' && icon !== '') {
		return icon;
	}
	const kind = String(attrs['kind']).toLowerCase();
	return CALLOUT_ICONS[kind] ?? CALLOUT_ICONS['note'] ?? '';
}

/**
 * How a callout's first line as written, `> [!kind|meta] Title {…}`, looks on the page: its emoji and colours,
 * and how many characters of markup start and end it. `null` when the line doesn't start a callout.
 */
export function readCalloutLine(line: string): TCalloutLine | null {
	const quote = /^>[ \t]?/.exec(line)?.[0] ?? null;
	const marker = quote == null ? null : CALLOUT_MARKER.exec(line.slice(quote.length));
	if (quote == null || marker == null) {
		return null;
	}
	const prefix = quote.length + marker[0].length;
	const rest = line.slice(prefix);
	// The marker took the space before a `{…}` without a title, which the attributes need
	const trailing = splitTrailingAttributes(` ${rest}`);
	const titleLength = Math.max((trailing?.text.length ?? rest.length + 1) - 1, 0);
	const { icon, color, background } =
		withMetaColor(trailing?.attributes ?? null, marker[2] ?? '')?.values ?? {};
	const isShown = (value: string | undefined): value is TColor =>
		value != null && isColor(value) && value !== 'default';
	return {
		icon: calloutIcon({ kind: marker[1], icon }),
		color: isShown(color) ? color : null,
		background: isShown(background) ? background : null,
		prefix,
		suffix: rest.length - titleLength
	};
}

export interface TCalloutLine {
	icon: string;
	color: TColor | null;
	background: TColor | null;
	/** Characters of markup before the title, `> [!note] ` */
	prefix: number;
	/** Characters of markup after it, ` {background=red}` */
	suffix: number;
}

// MARK: - Attributes

/** Attributes as read: `key=value` pairs in the order written, then other tokens, such as `#id`, as written */
interface TAttributes {
	values: Record<string, string>;
	tokens: string[];
}

function withMetaColor(attributes: TAttributes | null, meta: string): TAttributes | null {
	const color = meta.trim();
	if (!isColor(color) || attributes?.values['background'] != null) {
		return attributes;
	}
	return {
		values: { background: color, ...attributes?.values },
		tokens: attributes?.tokens ?? []
	};
}

/** Attributes written at the end of a line after a space, `Title {color=red}`, and the line without them */
function splitTrailingAttributes(line: string): { text: string; attributes: TAttributes } | null {
	const match = TRAILING.exec(line);
	const attributes = match != null ? parseAttributes(match[1] ?? '') : null;
	if (match == null || attributes == null) {
		return null;
	}
	return { text: line.slice(0, match.index), attributes };
}

const TRAILING = /[ \t]+\{([^{}\n]*)\}[ \t]*$/;

/**
 * The attributes inside `{` … `}`, `null` when the text isn't attributes, such as `{5}` or `{a b}`, so it stays
 * text
 */
function parseAttributes(inner: string): TAttributes | null {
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
