import type { PartAuthor, Piece } from '@/environment';
import { parsePageFile } from '../workspace';
import type { TAuthor } from './authors';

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
			kind: part.isProperties ? 'properties' : part.isView ? 'view' : 'change',
			index: index++,
			before: part.before,
			after: part.after,
			id: part.id,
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
}

/** The properties a frontmatter change sets, adds or removes, each side read as the page reads its frontmatter */
export function propertyChanges(before: string, after: string): TPropertyChange[] {
	const old = parsePageFile(before).properties;
	const next = parsePageFile(after).properties;
	const names = [...new Set([...Object.keys(old), ...Object.keys(next)])];
	return names
		.filter((name) => JSON.stringify(old[name]) !== JSON.stringify(next[name]))
		.map((name) => ({ name, before: valueText(old, name), after: valueText(next, name) }));
}

/** A property's value as the review shows it, a list's items joined, `null` when the page doesn't have it */
function valueText(properties: Record<string, unknown>, name: string): string | null {
	if (!Object.hasOwn(properties, name)) {
		return null;
	}
	const value = properties[name];
	const text = (item: unknown): string =>
		item == null ? '' : typeof item === 'object' ? JSON.stringify(item) : String(item);
	return Array.isArray(value) ? value.map(text).join(', ') : text(value);
}
