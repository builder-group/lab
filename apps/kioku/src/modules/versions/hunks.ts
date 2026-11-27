import { diffLines } from 'diff';

/**
 * A suggested edit split into parts the person keeps or undoes one at a time. Unchanged text and changed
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

/** `line` is where the part starts in the base, from 0 */
export function splitParts(
	base: string,
	proposed: string,
	firstIndex = 0,
	firstLine = 0
): TSuggestionPart[] {
	const parts: TSuggestionPart[] = [];
	let line = firstLine;
	let index = firstIndex;
	for (const change of diffLines(base, proposed)) {
		const last = parts.at(-1);
		if (!change.added && !change.removed) {
			parts.push({ kind: 'same', text: change.value, line });
			line += change.count;
			continue;
		}
		// A removal and an addition next to each other are one change
		const current =
			last?.kind === 'change'
				? last
				: { kind: 'change' as const, index: index++, before: '', after: '', line };
		if (current !== last) {
			parts.push(current);
		}
		if (change.removed) {
			current.before += change.value;
			line += change.count;
		} else {
			current.after += change.value;
		}
	}
	return parts;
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
