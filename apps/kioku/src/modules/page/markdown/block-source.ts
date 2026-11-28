import type { Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { blockRemarkPlugins, type TBlockSource } from '../../blocks';

export interface TBlock {
	/** The mdast type, or `details` for a toggle */
	type: string;
	start: number;
	end: number;
}

// Reads blocks as the editor does, so a toggle or a directive container counts as one block in both
const processor = unified().use(remarkParse).use(remarkGfm).use(blockRemarkPlugins());

/** The top-level blocks of a Markdown text with their offsets, each of Kioku's blocks counting as one */
export function splitBlocks(text: string): TBlock[] {
	const tree = processor.runSync(processor.parse(text)) as Root;
	return tree.children.flatMap((node) => {
		const start = node.position?.start.offset;
		const end = node.position?.end.offset;
		return start == null || end == null ? [] : [{ type: node.type, start, end }];
	});
}

/**
 * The lines, counted from 1, that blocks take in `text`, the page's Markdown as `source` gives the blocks' own.
 * Top-level blocks are found by their index when the text has as many top-level blocks as the editor; blocks
 * inside one, such as list items, by the line holding their first line's text within it, as long as their
 * Markdown is. Otherwise the blocks' Markdown is looked up in the text. `null` when they can't be found.
 */
export function blockLines(
	text: string,
	blocks: TBlockSource,
	source: string
): { from: number; to: number } | null {
	const lineAt = (offset: number): number => text.slice(0, offset).split('\n').length;
	const split = splitBlocks(text);
	const top = split.length === blocks.total ? split[blocks.top] : undefined;
	if (top != null && blocks.count > 0) {
		const last = split[blocks.top + blocks.count - 1] ?? top;
		return { from: lineAt(top.start), to: lineAt(Math.max(top.start, last.end - 1)) };
	}
	if (top != null) {
		const from = lineAt(top.start);
		const to = lineAt(Math.max(top.start, top.end - 1));
		const lines = text.split('\n');
		const needle = blocks.firstLine.trim();
		let start = from;
		for (let line = from; needle !== '' && line <= to; line++) {
			if (lines[line - 1]?.includes(needle) === true) {
				start = line;
				break;
			}
		}
		return { from: start, to: Math.min(to, start + source.split('\n').length - 1) };
	}
	const at = text.indexOf(source.trim());
	if (at < 0 || source.trim() === '') {
		return null;
	}
	return { from: lineAt(at), to: lineAt(at + source.trim().length - 1) };
}

/**
 * The edited text with the original source of every top-level block the person didn't change.
 *
 * The editor normalizes Markdown (list markers, escapes, table padding), so its output for an unedited page is
 * `baseline`, not `original`. Blocks of `edited` that equal a block of `baseline`, matched in order and then
 * among the rest so moved blocks count too, are written as their original text, with the original spacing
 * between neighbours that stayed neighbours. Edited and new blocks are written as the editor wrote them. When the original and the baseline don't have the same blocks,
 * such as when the editor merged two lists, the edited text is returned as it is.
 */
export function preserveBlocks(original: string, baseline: string, edited: string): string {
	if (edited === baseline) {
		return original;
	}
	const source = splitBlocks(original);
	const normal = splitBlocks(baseline);
	const next = splitBlocks(edited);
	const isAligned =
		source.length === normal.length && source.every((b, i) => b.type === normal[i]?.type);
	if (!isAligned || !next.length) {
		return edited;
	}
	const slice = (text: string, block: TBlock): string => text.slice(block.start, block.end);
	const normalTexts = normal.map((b) => slice(baseline, b));
	const nextTexts = next.map((b) => slice(edited, b));
	const matches = matchMoved(normalTexts, nextTexts, matchInOrder(normalTexts, nextTexts));

	let out = '';
	next.forEach((block, j) => {
		const i = matches[j];
		const previous = j > 0 ? matches[j - 1] : undefined;
		const previousBlock = next[j - 1];
		if (previousBlock == null) {
			out += i === 0 ? original.slice(0, source[0]?.start ?? 0) : edited.slice(0, block.start);
		} else if (i != null && previous != null && i === previous + 1) {
			out += original.slice(source[previous]?.end ?? 0, source[i]?.start ?? 0);
		} else {
			out += edited.slice(previousBlock.end, block.start);
		}
		const sourceBlock = i == null ? undefined : source[i];
		out += sourceBlock != null ? slice(original, sourceBlock) : slice(edited, block);
	});
	// The file's ending, such as its trailing newlines, stays as written whichever block is last now
	const originalEnd = original.slice(source[source.length - 1]?.end ?? original.length);
	const editedEnd = edited.slice(next[next.length - 1]?.end ?? edited.length);
	out += source.length > 0 && originalEnd.trim() === '' ? originalEnd : editedEnd;
	return out;
}

/** Pairs blocks left over by the in-order match with an equal unpaired block, so a moved block keeps its text */
function matchMoved(
	a: string[],
	b: string[],
	matches: (number | undefined)[]
): (number | undefined)[] {
	const used = new Set(matches.filter((i) => i != null));
	return matches.map((match, j) => {
		if (match != null) {
			return match;
		}
		const i = a.findIndex((text, index) => !used.has(index) && text === b[j]);
		if (i < 0) {
			return undefined;
		}
		used.add(i);
		return i;
	});
}

/** For each item of `b`, the index of the equal item of `a` it is paired with, by longest common subsequence */
function matchInOrder(a: string[], b: string[]): (number | undefined)[] {
	const n = a.length;
	const m = b.length;
	const width = m + 1;
	const lengths = new Uint32Array((n + 1) * width);
	for (let i = n - 1; i >= 0; i--) {
		for (let j = m - 1; j >= 0; j--) {
			lengths[i * width + j] =
				a[i] === b[j]
					? (lengths[(i + 1) * width + j + 1] ?? 0) + 1
					: Math.max(lengths[(i + 1) * width + j] ?? 0, lengths[i * width + j + 1] ?? 0);
		}
	}
	const matches: (number | undefined)[] = new Array<number | undefined>(m).fill(undefined);
	let i = 0;
	let j = 0;
	while (i < n && j < m) {
		if (a[i] === b[j]) {
			matches[j] = i;
			i++;
			j++;
		} else if ((lengths[(i + 1) * width + j] ?? 0) >= (lengths[i * width + j + 1] ?? 0)) {
			i++;
		} else {
			j++;
		}
	}
	return matches;
}
