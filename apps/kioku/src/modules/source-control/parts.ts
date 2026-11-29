import { diffArrays } from 'diff';
import type { PartAuthor, Piece } from '@/environment';
import type { TAuthor } from './authors';

/**
 * A change in pieces, as the review renders it: unchanged text and changed parts alternate, and joining every part's
 * `before` gives the old text, every part's `after` the new one. `index` is the part's place among the changes. A
 * change not in a version yet comes from Rust's `change_parts` with each part's `id`, which Keep and Discard name,
 * and who made it. Diffs nothing acts on, such as a version against the one before, are split here by the same rules.
 */
export type TPart =
	| { kind: 'same'; text: string; isFrontmatter?: boolean }
	| {
			kind: 'change' | 'properties';
			index: number;
			before: string;
			after: string;
			id?: string;
			author?: TAuthor;
	  };

/** Rust's pieces of a change as the review renders them, each part led by its first author. `user` names you. */
export function partsOf(pieces: Piece[], user: string): TPart[] {
	let index = 0;
	return pieces.map((piece): TPart => {
		if (piece.kind === 'same') {
			return { kind: 'same', text: piece.text, isFrontmatter: piece.isFrontmatter };
		}
		const { part } = piece;
		const first = part.authors[0];
		return {
			kind: part.isProperties ? 'properties' : 'change',
			index: index++,
			before: part.before,
			after: part.after,
			id: part.id,
			author: first == null ? undefined : authorOf(first, user)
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

// MARK: - Splitting diffs nothing acts on

/**
 * Splits a page's change as `change_parts` does in Rust: a frontmatter change is one part shown as property
 * changes, and the body splits by lines
 */
export function splitPage(before: string, after: string): TPart[] {
	const [frontBefore, bodyBefore] = splitFrontmatter(before);
	const [frontAfter, bodyAfter] = splitFrontmatter(after);
	if (frontBefore === frontAfter) {
		const front: TPart[] =
			frontBefore === '' ? [] : [{ kind: 'same', text: frontBefore, isFrontmatter: true }];
		return [...front, ...splitParts(bodyBefore, bodyAfter)];
	}
	return [
		{ kind: 'properties', index: 0, before: frontBefore, after: frontAfter },
		...splitParts(bodyBefore, bodyAfter, 1)
	];
}

/** The frontmatter block with its `---` lines, and the rest */
function splitFrontmatter(text: string): [string, string] {
	const match = /^---\r?\n(?:[\s\S]*?\n)?---(?:\r?\n|$)/.exec(text);
	return match == null ? ['', text] : [match[0], text.slice(match[0].length)];
}

/** Text splits by lines, but a ` ```kioku-view ` block is one piece and a change of its own */
export function splitParts(before: string, after: string, firstIndex = 0): TPart[] {
	const parts: TPart[] = [];
	let index = firstIndex;
	let run: [string[], string[]] | null = null;
	const endRun = (): void => {
		if (run == null) {
			return;
		}
		for (const [removed, added] of splitAtViews(run[0], run[1])) {
			parts.push({
				kind: 'change',
				index: index++,
				before: removed.join(''),
				after: added.join('')
			});
		}
		run = null;
	};
	for (const change of diffArrays(pieces(before), pieces(after))) {
		if (!change.added && !change.removed) {
			endRun();
			parts.push({ kind: 'same', text: change.value.join('') });
			continue;
		}
		// A removal and an addition next to each other are one change
		run ??= [[], []];
		run[change.removed ? 0 : 1].push(...change.value);
	}
	endRun();
	return parts;
}

/** Lines with their line breaks, with each ` ```kioku-view ` block as one piece */
function pieces(text: string): string[] {
	const split = text.split(/(\n|\r\n)/);
	if (split.at(-1) === '') {
		split.pop();
	}
	const result: string[] = [];
	let view: string | null = null;
	for (let i = 0; i < split.length; i += 2) {
		const line = `${split[i] ?? ''}${split[i + 1] ?? ''}`;
		if (view != null) {
			view += line;
			if (/^```\s*$/.test(line)) {
				result.push(view);
				view = null;
			}
		} else if (isViewBlock(line)) {
			view = line;
		} else {
			result.push(line);
		}
	}
	if (view != null) {
		result.push(view);
	}
	return result;
}

/** Whether a piece of a page starts a ` ```kioku-view ` block */
export function isViewBlock(text: string): boolean {
	return /^```kioku-view[ \t]*(\r?\n|$)/.test(text);
}

/**
 * A changed run split so each view block is a change of its own. Both sides keep their order, so the parts'
 * befores still join to the old text and their afters to the new one.
 */
function splitAtViews(before: string[], after: string[]): [string[], string[]][] {
	const old = segments(before);
	const next = segments(after);
	const count = Math.max(old.views.length, next.views.length);
	if (count === 0) {
		return [[before, after]];
	}
	// Text after a side's last view waits for the end, after the other side's remaining views
	const text = (side: TSegments, i: number): string[] =>
		i === count
			? (side.text[side.views.length] ?? [])
			: i < side.views.length
				? (side.text[i] ?? [])
				: [];
	const result: [string[], string[]][] = [];
	for (let i = 0; i <= count; i++) {
		result.push([text(old, i), text(next, i)]);
		if (i < count) {
			result.push([old.views.slice(i, i + 1), next.views.slice(i, i + 1)]);
		}
	}
	return result.filter(([b, a]) => b.length > 0 || a.length > 0);
}

interface TSegments {
	/** The text before the first view, between views, and after the last */
	text: string[][];
	views: string[];
}

function segments(side: string[]): TSegments {
	const result: TSegments = { text: [[]], views: [] };
	for (const piece of side) {
		if (isViewBlock(piece)) {
			result.views.push(piece);
			result.text.push([]);
		} else {
			result.text.at(-1)?.push(piece);
		}
	}
	return result;
}

// MARK: - Properties

export interface TPropertyChange {
	name: string;
	before: string | null;
	after: string | null;
}

/** Reads `Name: value` lines on each side of a frontmatter change as property changes */
export function propertyChanges(before: string, after: string): TPropertyChange[] {
	const read = (text: string): Map<string, string> => {
		const values = new Map<string, string>();
		let current: string | null = null;
		for (const line of text.split('\n')) {
			if (line.trim() === '---') {
				continue;
			}
			const match = /^([^\s:-][^:]*):\s?(.*)$/.exec(line);
			if (match?.[1] != null) {
				current = match[1].trim();
				values.set(current, unquote(match[2] ?? ''));
			} else if (current != null && line.trim() !== '') {
				// A block list item or nested line belongs to the property above it
				values.set(current, `${values.get(current) ?? ''} ${line.trim()}`.trim());
			}
		}
		return values;
	};
	const old = read(before);
	const next = read(after);
	const names = [...new Set([...old.keys(), ...next.keys()])];
	return names
		.map((name) => ({ name, before: old.get(name) ?? null, after: next.get(name) ?? null }))
		.filter((change) => change.before !== change.after);
}

function unquote(value: string): string {
	const trimmed = value.trim();
	if (/^"(?:[^"\\]|\\.)*"$/.test(trimmed)) {
		try {
			return JSON.parse(trimmed) as string;
		} catch {
			return trimmed;
		}
	}
	return trimmed.replace(/^'(.*)'$/, '$1');
}
