import { diffArrays } from 'diff';
import type { TSuggestionNote } from '@/environment';

/**
 * A suggested edit split into parts the person keeps or discards one at a time. Unchanged text and changed
 * runs of lines alternate; joining every part's `before` gives the base, every part's `after` the suggestion.
 */
export type TSuggestionPart =
	| { kind: 'same'; text: string; line: number; isFrontmatter?: boolean }
	| { kind: 'change' | 'properties'; index: number; before: string; after: string; line: number };

/**
 * Splits a page's suggested edit: a frontmatter change is one part shown as property changes, and the body
 * splits by lines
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
 * befores still join to the base and their afters to the suggestion.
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

/**
 * Whether a note's edit is in this part of a suggestion on `base`: the part's new text and the edit's
 * replacement hold one another. An edit that only removes has no new text to find, so it is in the part that
 * removes the line where its text starts in the base; when that text isn't in the base exactly once, the note
 * is about the whole file.
 */
export function noteMatches(note: TSuggestionNote, part: TSuggestionPart, base: string): boolean {
	if (part.kind === 'same' || note.find == null) {
		return false;
	}
	const replace = (note.replace ?? '').trim();
	if (replace === '') {
		const line = removedLine(base, note.find);
		const end = part.line + lineCount([part.before]);
		return line != null && part.before !== '' && part.line <= line && line < end;
	}
	const after = part.after.trim();
	return after !== '' && (after.includes(replace) || replace.includes(after));
}

/** The line, from 0, where `find`'s text starts in `base`, if it is there exactly once */
function removedLine(base: string, find: string): number | null {
	const at = base.indexOf(find);
	if (find.trim() === '' || at < 0 || base.includes(find, at + 1)) {
		return null;
	}
	const start = at + find.length - find.trimStart().length;
	return base.slice(0, start).split('\n').length - 1;
}

/**
 * Where each change ends on both sides, as 1-based line numbers, so a line diff can show something below it: the
 * last line it adds, or the last it removes when it only removes
 */
export function changeEnds(parts: TSuggestionPart[]): Map<number, TChangeEnd> {
	const lines = (text: string): number => (text === '' ? 0 : lineCount([text]));
	const ends = new Map<number, TChangeEnd>();
	let oldLine = 0;
	let newLine = 0;
	for (const part of parts) {
		if (part.kind === 'same') {
			oldLine += lines(part.text);
			newLine += lines(part.text);
			continue;
		}
		oldLine += lines(part.before);
		newLine += lines(part.after);
		const isRemoval = part.after === '';
		ends.set(part.index, {
			side: isRemoval ? 'deletions' : 'additions',
			line: isRemoval ? oldLine : newLine
		});
	}
	return ends;
}

export interface TChangeEnd {
	side: 'additions' | 'deletions';
	line: number;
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
