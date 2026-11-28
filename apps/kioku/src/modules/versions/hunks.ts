import { diffArrays } from 'diff';

/**
 * An edit split into parts that show, and can be discarded, one at a time. Unchanged text and changed runs of
 * lines alternate; joining every part's `before` gives the old text, every part's `after` the new one.
 */
export type TSuggestionPart =
	| { kind: 'same'; text: string; line: number; isFrontmatter?: boolean }
	| { kind: 'change' | 'properties'; index: number; before: string; after: string; line: number };

/**
 * Splits a page's edit: a frontmatter change is one part shown as property changes, and the body splits by
 * lines
 */
export function splitPage(base: string, proposed: string): TSuggestionPart[] {
	const [frontBefore, bodyBefore] = splitFrontmatter(base);
	const [frontAfter, bodyAfter] = splitFrontmatter(proposed);
	const line = frontBefore === '' ? 0 : frontBefore.split('\n').length - 1;
	if (frontBefore === frontAfter) {
		const front: TSuggestionPart[] =
			frontBefore === '' ? [] : [{ kind: 'same', text: frontBefore, line: 0, isFrontmatter: true }];
		return [...front, ...splitParts(bodyBefore, bodyAfter, 0, line)];
	}
	return [
		{ kind: 'properties', index: 0, before: frontBefore, after: frontAfter, line: 0 },
		...splitParts(bodyBefore, bodyAfter, 1, line)
	];
}

/** The frontmatter block with its `---` lines, and the rest */
export function splitFrontmatter(text: string): [string, string] {
	const match = /^---\n(?:[\s\S]*?\n)?---(?:\n|$)/.exec(text);
	return match == null ? ['', text] : [match[0], text.slice(match[0].length)];
}

/**
 * `line` is where the part starts in the base, from 0. Text splits by lines, but a ` ```kioku-view ` block is one
 * piece and a change of its own, so review can say what the view becomes.
 */
export function splitParts(
	base: string,
	proposed: string,
	firstIndex = 0,
	firstLine = 0
): TSuggestionPart[] {
	const parts: TSuggestionPart[] = [];
	let line = firstLine;
	let index = firstIndex;
	let run: [string[], string[]] | null = null;
	const endRun = (): void => {
		if (run == null) {
			return;
		}
		for (const [before, after] of splitAtViews(run[0], run[1])) {
			parts.push({
				kind: 'change',
				index: index++,
				before: before.join(''),
				after: after.join(''),
				line
			});
			line += lineCount(before);
		}
		run = null;
	};
	for (const change of diffArrays(pieces(base), pieces(proposed))) {
		if (!change.added && !change.removed) {
			endRun();
			parts.push({ kind: 'same', text: change.value.join(''), line });
			line += lineCount(change.value);
			continue;
		}
		// A removal and an addition next to each other are one change
		run ??= [[], []];
		run[change.removed ? 0 : 1].push(...change.value);
	}
	endRun();
	return parts;
}

/** Lines with their line breaks, as `diffLines` reads them, with each ` ```kioku-view ` block as one piece */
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

function lineCount(pieces: string[]): number {
	return pieces.reduce((sum, piece) => {
		const breaks = piece.split('\n').length - 1;
		return sum + (piece.endsWith('\n') ? breaks : breaks + 1);
	}, 0);
}

export function changeCount(parts: TSuggestionPart[]): number {
	return parts.filter((p) => p.kind !== 'same').length;
}

/** The base with only the changes `include` picks applied */
export function applyParts(parts: TSuggestionPart[], include: (index: number) => boolean): string {
	return parts
		.map((part) => {
			if (part.kind === 'same') {
				return part.text;
			}
			return include(part.index) ? part.after : part.before;
		})
		.join('');
}

/**
 * The changes with the line each starts at in the new text, counted from 0, for discarding them in Rust, which checks
 * each one's `after` is there. See `commands::discard_parts`.
 */
export function partsAt(parts: TSuggestionPart[]): TPartAt[] {
	const result: TPartAt[] = [];
	let line = 0;
	for (const part of parts) {
		const text = part.kind === 'same' ? part.text : part.after;
		if (part.kind !== 'same') {
			result.push({ index: part.index, line, before: part.before, after: part.after });
		}
		line += text.split('\n').length - 1;
	}
	return result;
}

export interface TPartAt {
	index: number;
	line: number;
	before: string;
	after: string;
}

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
