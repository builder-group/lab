import type { PartAuthor, Piece, ViewPart } from '@/environment';
import { dateText } from '@/lib';
import { FULL_WIDTH_KEY, LOCKED_KEY } from '../../workspace';
import type { TAuthor } from '../authors';

/**
 * A change in pieces, as the review renders it: unchanged text and changed parts alternate, and joining every part's
 * `before` gives the old text, every part's `after` the new one. `index` is the part's place among the changes. The
 * pieces come from Rust: a change not in a version yet from `change_parts`, with who made each part, and diffs
 * nothing acts on, such as a version against the one before, from `split_texts`. `properties` is the frontmatter's
 * change and `view` a ` ```kioku-view ` block's, which the review says in words.
 */
export type TPart =
	| { kind: 'same'; text: string; isFrontmatter?: boolean }
	| {
			kind: 'change' | 'properties' | 'view';
			index: number;
			before: string;
			after: string;
			id?: string;
			author?: TAuthor;
			// For a view block's change, the block before and now as Rust reads it
			view?: ViewPart;
	  };

/**
 * Rust's pieces of a change as the review renders them, each part led by its first author. `user` names you, `null`
 * for pieces nothing credited, from `split_texts`.
 */
export function partsOf(pieces: Piece[], user: string | null): TPart[] {
	let index = 0;
	return pieces.map((piece): TPart => {
		if (piece.kind === 'same') {
			return { kind: 'same', text: piece.text, isFrontmatter: piece.isFrontmatter };
		}
		const { part } = piece;
		const first = part.authors[0];
		return {
			kind: part.isProperties ? 'properties' : part.view != null ? 'view' : 'change',
			index: index++,
			before: part.before,
			after: part.after,
			id: part.id,
			...(part.view != null ? { view: part.view } : {}),
			author: first == null || user == null ? undefined : authorOf(first, user)
		};
	});
}

function authorOf(author: PartAuthor, user: string): TAuthor {
	switch (author.kind) {
		case 'agent':
			return { kind: 'agent', name: author.agent, session: author.session };
		case 'outside':
			return { kind: 'outside' };
		default:
			return { kind: 'you', name: user };
	}
}

/** The text the parts join to on one side */
export function partsText(parts: TPart[], side: 'before' | 'after'): string {
	return parts.map((part) => (part.kind === 'same' ? part.text : part[side])).join('');
}

/** The ids of the parts at `indexes`, for Keep and Discard */
export function partIds(parts: TPart[], indexes: number[]): string[] {
	return parts.flatMap((part) =>
		part.kind !== 'same' && part.id != null && indexes.includes(part.index) ? [part.id] : []
	);
}

export function changeCount(parts: TPart[]): number {
	return parts.filter((p) => p.kind !== 'same').length;
}

// MARK: - Properties

export interface TPropertyChange {
	name: string;
	before: string | null;
	after: string | null;
	/** The change said as a whole instead of its values, such as "Sidebar order changed" */
	summary?: string;
}

/**
 * The properties a frontmatter change sets, adds or removes, each side read as the page shows it, like Notion's page
 * history: "Status: Doing → Done", a link by its page's title and a date as a date. The page's own keys, the ones
 * `PAGE_OWN_KEYS` from Rust lists, read in the words its header and ⋯ menu use: "Icon: ☀️", "Cover added",
 * "Full width on", "Locked" and "Sidebar order changed".
 */
export function propertyChanges(
	old: Record<string, unknown>,
	next: Record<string, unknown>,
	pageTitle: (path: string) => string
): TPropertyChange[] {
	const names = [...new Set([...Object.keys(old), ...Object.keys(next)])];
	return names
		.filter((name) => JSON.stringify(old[name]) !== JSON.stringify(next[name]))
		.map(
			(name): TPropertyChange =>
				ownKeyChange(name, old, next, pageTitle) ?? {
					name,
					before: valueText(old, name, pageTitle),
					after: valueText(next, name, pageTitle)
				}
		);
}

/** A change of one of the page's own keys in words, `null` for a property */
function ownKeyChange(
	name: string,
	old: Record<string, unknown>,
	next: Record<string, unknown>,
	pageTitle: (path: string) => string
): TPropertyChange | null {
	const said = (label: string, summary: string): TPropertyChange => ({
		name: label,
		before: null,
		after: null,
		summary
	});
	const has = (properties: Record<string, unknown>): boolean =>
		Object.hasOwn(properties, name) && properties[name] != null;
	switch (name) {
		case 'icon':
		case 'created':
			return {
				name: name === 'icon' ? 'Icon' : 'Created',
				before: valueText(old, name, pageTitle),
				after: valueText(next, name, pageTitle)
			};
		case 'cover':
			return said(
				'Cover',
				!has(old) ? 'Cover added' : !has(next) ? 'Cover removed' : 'Cover changed'
			);
		case FULL_WIDTH_KEY:
			// Only `true` widens the page, as the page reads it
			return said('Full width', next[name] === true ? 'Full width on' : 'Full width off');
		case LOCKED_KEY:
			return said('Lock page', next[name] === true ? 'Locked' : 'Unlocked');
		case 'order':
			return said('Sidebar order', 'Sidebar order changed');
		default:
			return null;
	}
}

/** A property's value as the review shows it, a list's items joined, `null` when the page doesn't have it */
function valueText(
	properties: Record<string, unknown>,
	name: string,
	pageTitle: (path: string) => string
): string | null {
	if (!Object.hasOwn(properties, name)) {
		return null;
	}
	const value = properties[name];
	return Array.isArray(value)
		? value.map((item) => itemText(item, pageTitle)).join(', ')
		: itemText(value, pageTitle);
}

/** One value as the page shows it: `[[2026-11-30]]` as "Monday, 30 November 2026", `2026-11-30` as "30 Nov 2026" */
function itemText(item: unknown, pageTitle: (path: string) => string): string {
	if (item == null) {
		return '';
	}
	if (typeof item === 'object') {
		return JSON.stringify(item);
	}
	const text = String(item);
	const link = /^\[\[([^\]|#]*)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]$/.exec(text.trim());
	if (link != null) {
		return link[2] ?? pageTitle(link[1] ?? '');
	}
	const date = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})(?::\d{2})?)?$/.exec(text.trim());
	if (date?.[1] == null) {
		return text;
	}
	return dateText({ start: date[2] != null ? `${date[1]}T${date[2]}` : date[1], end: null });
}
