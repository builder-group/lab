import { diffLines, diffWordsWithSpace, type Change } from 'diff';
import type { TChangeKind } from '../change-colors';
import type { TPart } from './parts';

/**
 * A page's change as the rendered diff shows it: its lines, grouped into the page's top-level blocks as the crate
 * reads both texts, and the blocks into unchanged stretches and changed sections. A toggle, callout or list item with
 * a changed line stays one block, so the page's renderer draws it whole and the changed section marks all of it.
 */
export function diffSegments(parts: TPart[], blocks: TPageBlocks): TDiffSegment[] {
	return segmentsOf(blocksOf(rowsOf(parts, true), blocks));
}

/**
 * A line of the change, unchanged or in a change, a stretch of unchanged lines collapsed into one row, or a part
 * that reads in words. `at` is the line it starts at in the text before and in the text now, `null` on a side it
 * isn't on.
 */
export type TDiffRow = (
	| { kind: 'same'; text: string; change: null }
	| { kind: 'added' | 'removed'; text: string; change: number }
	| { kind: 'edited'; words: Change[]; change: number }
	| { kind: 'skip'; lines: string[]; change: null }
	| { kind: 'part'; part: TChangePart; change: number }
) & { at: TLineAt };

interface TLineAt {
	before: number | null;
	after: number | null;
}

export type TChangePart = Exclude<TPart, { kind: 'same' }>;

/** One of the page's top-level blocks with all its lines, or a line outside every block, such as a blank one */
export interface TDiffBlock {
	rows: TDiffRow[];
}

export type TDiffSegment =
	| { kind: 'same'; blocks: TDiffBlock[] }
	| { kind: 'change'; blocks: TDiffBlock[]; changes: number[]; mark: TChangeKind };

/** Unchanged lines a review shows next to each change. Source's line diff uses the same, so both count alike. */
export const CONTEXT_LINES = 2;

// MARK: - Rows

/**
 * The lines of every part. A review collapses unchanged lines beyond `CONTEXT_LINES` from a change like a line
 * diff does, counting frontmatter it never shows; the whole page shows every line but the frontmatter, whose
 * properties show above it. Properties and view blocks are changes in words, unless `isText` asks for every line as
 * written, frontmatter too.
 */
export function rowsOf(parts: TPart[], isWhole: boolean, isText = false): TDiffRow[] {
	const rows: TDiffRow[] = [];
	const at = new LineCounter();
	// Unchanged lines waiting for the next change
	let run: TSameLine[] = [];
	const endRun = (isLast: boolean): void => {
		if (isWhole) {
			rows.push(...run.filter((l) => !l.isHidden).map(sameRow));
		} else {
			rows.push(...collapse(run, !rows.length, isLast));
		}
		run = [];
	};
	for (const part of parts) {
		if (part.kind === 'same') {
			const isHidden = !isText && part.isFrontmatter === true;
			run.push(...lines(part.text).map((text) => ({ text, isHidden, at: at.next('same') })));
			continue;
		}
		endRun(false);
		if (part.kind !== 'change' && !isText) {
			const start: TLineAt = {
				before: part.before === '' ? null : at.before,
				after: part.after === '' ? null : at.after
			};
			at.skip(part.before, part.after);
			rows.push({ kind: 'part', part, change: part.index, at: start });
		} else {
			rows.push(...changeRows(part.before, part.after, part.index, at));
		}
	}
	endRun(true);
	return rows;
}

/** An unchanged line; `isHidden` for frontmatter, which only counts */
interface TSameLine {
	text: string;
	isHidden: boolean;
	at: TLineAt;
}

/** The next line on each side, as rows are made in order */
class LineCounter {
	before = 0;
	after = 0;

	next(kind: 'same' | 'added' | 'removed'): TLineAt {
		return {
			before: kind === 'added' ? null : this.before++,
			after: kind === 'removed' ? null : this.after++
		};
	}

	skip(before: string, after: string): void {
		this.before += lines(before).length;
		this.after += lines(after).length;
	}
}

function sameRow(line: TSameLine): TDiffRow {
	return { kind: 'same', text: line.text, change: null, at: line.at };
}

function collapse(run: TSameLine[], isFirst: boolean, isLast: boolean): TDiffRow[] {
	const keepStart = isFirst ? 0 : CONTEXT_LINES;
	const keepEnd = isLast ? 0 : CONTEXT_LINES;
	const shown = (slice: TSameLine[]): TDiffRow[] => slice.filter((l) => !l.isHidden).map(sameRow);
	if (run.length <= keepStart + keepEnd + 1) {
		return shown(run);
	}
	return [
		...shown(run.slice(0, keepStart)),
		{
			kind: 'skip',
			lines: run.slice(keepStart, run.length - keepEnd).map((l) => l.text),
			change: null,
			at: { before: null, after: null }
		},
		...shown(run.slice(run.length - keepEnd))
	];
}

/**
 * A changed run's lines. A removal right before an addition is an edit: lines pair up and show word by word, and
 * lines only one side has show as added or removed.
 */
function changeRows(before: string, after: string, change: number, at: LineCounter): TDiffRow[] {
	const rows: TDiffRow[] = [];
	const changes = diffLines(before, after);
	for (let i = 0; i < changes.length; i++) {
		const current = changes[i];
		if (current == null) {
			continue;
		}
		const next = changes[i + 1];
		if (current.removed && next?.added === true) {
			const removed = lines(current.value);
			const added = lines(next.value);
			const paired = Math.min(removed.length, added.length);
			for (let line = 0; line < paired; line++) {
				const old = removed[line] ?? '';
				const now = added[line] ?? '';
				const words = diffWordsWithSpace(old, now);
				const start = at.next('same');
				// A line rewritten through reads better as the old line and the new one than as mixed words
				if (isMostlyKept(words, old, now)) {
					rows.push({ kind: 'edited', words, change, at: start });
				} else {
					rows.push(
						{ kind: 'removed', text: old, change, at: { ...start, after: null } },
						{ kind: 'added', text: now, change, at: { ...start, before: null } }
					);
				}
			}
			for (const text of removed.slice(paired)) {
				rows.push({ kind: 'removed', text, change, at: at.next('removed') });
			}
			for (const text of added.slice(paired)) {
				rows.push({ kind: 'added', text, change, at: at.next('added') });
			}
			i++;
			continue;
		}
		const kind = current.added ? 'added' : current.removed ? 'removed' : null;
		for (const text of lines(current.value)) {
			rows.push(
				kind == null
					? { kind: 'same', text, change: null, at: at.next('same') }
					: { kind, text, change, at: at.next(kind) }
			);
		}
	}
	return rows;
}

/** Whether at least about half of the longer line stays, so marking words inside it helps */
function isMostlyKept(words: Change[], before: string, after: string): boolean {
	const kept = words
		.filter((w) => !w.added && !w.removed)
		.reduce((sum, w) => sum + w.value.trim().length, 0);
	return kept >= Math.max(before.trim().length, after.trim().length) * 0.45;
}

/** A text's lines, without the empty one after its last line break */
function lines(text: string): string[] {
	if (text === '') {
		return [];
	}
	return (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n');
}

// MARK: - Blocks

/**
 * Each line's top-level block in the crate's reading of the text before and of the text now, by the block's index,
 * -1 for a line outside every block, such as a blank line or the frontmatter
 */
export interface TPageBlocks {
	before: number[];
	after: number[];
}

/** Which top-level block each line of `text` is in, from the blocks' byte spans as the crate read the text */
export function lineBlocks(text: string, spans: [number, number][]): number[] {
	const bytes = new TextEncoder().encode(text);
	const result: number[] = [];
	let block = 0;
	for (let start = 0; start <= bytes.length;) {
		const found = bytes.indexOf(0x0a, start);
		const end = found === -1 ? bytes.length : found;
		while ((spans[block]?.[1] ?? Infinity) <= start) {
			block++;
		}
		const span = spans[block];
		result.push(span != null && span[0] <= end ? block : -1);
		start = end + 1;
	}
	return result;
}

/**
 * Groups rows into the page's top-level blocks: a row joins every row back to the first that holds a line of the
 * same block, on either side. So a block keeps its lines together when lines inside it change, and when a change
 * joins or splits blocks, both sides' blocks stay whole.
 */
export function blocksOf(rows: TDiffRow[], blocks: TPageBlocks): TDiffBlock[] {
	// The first row holding a line of each block, by side and the block's index
	const first = { before: new Map<number, number>(), after: new Map<number, number>() };
	const reaches = rows.map((row, i) => {
		let reach = i;
		for (const side of ['before', 'after'] as const) {
			const line = row.at[side];
			const block = line == null ? -1 : (blocks[side][line] ?? -1);
			if (block === -1) {
				continue;
			}
			const start = first[side].get(block);
			if (start == null) {
				first[side].set(block, i);
			} else {
				reach = Math.min(reach, start);
			}
		}
		return reach;
	});
	// A block starts at a row that no row after it reaches back past
	const isStart: boolean[] = [];
	let reach = rows.length;
	for (let i = rows.length - 1; i >= 0; i--) {
		reach = Math.min(reach, reaches[i] ?? i);
		isStart[i] = reach === i;
	}
	const result: TDiffBlock[] = [];
	rows.forEach((row, i) => {
		const last = result.at(-1);
		if (isStart[i] === true || last == null) {
			result.push({ rows: [row] });
		} else {
			last.rows.push(row);
		}
	});
	return result;
}

/** The line as the page will read it: the new text of an edited line */
function rowText(row: TDiffRow): string {
	switch (row.kind) {
		case 'edited':
			return row.words
				.filter((w) => !w.removed)
				.map((w) => w.value)
				.join('');
		case 'skip':
		case 'part':
			return '';
		default:
			return row.text;
	}
}

// MARK: - Segments

/** The changes a block holds lines of */
function blockChanges(block: TDiffBlock): number[] {
	return [...new Set(block.rows.flatMap((r) => (r.change == null ? [] : [r.change])))];
}

/**
 * Unchanged stretches and changed sections. Blocks next to each other that hold lines of the same change are one
 * section, marked as added when it only adds, removed when it only removes, and changed otherwise, see `CHANGE_BAR`.
 */
function segmentsOf(blocks: TDiffBlock[]): TDiffSegment[] {
	const segments: TDiffSegment[] = [];
	for (const block of blocks) {
		const changes = blockChanges(block);
		const last = segments.at(-1);
		if (!changes.length) {
			if (last?.kind === 'same') {
				last.blocks.push(block);
			} else {
				segments.push({ kind: 'same', blocks: [block] });
			}
			continue;
		}
		if (last?.kind === 'change' && changes.some((c) => last.changes.includes(c))) {
			last.blocks.push(block);
			last.changes = [...new Set([...last.changes, ...changes])];
		} else {
			segments.push({ kind: 'change', blocks: [block], changes, mark: 'change' });
		}
	}
	for (const segment of segments) {
		if (segment.kind === 'change') {
			segment.mark = markOf(segment.blocks.flatMap((b) => b.rows));
		}
	}
	return segments;
}

function markOf(rows: TDiffRow[]): TChangeKind {
	const adds = (r: TDiffRow): boolean =>
		r.kind === 'added' || r.kind === 'edited' || (r.kind === 'part' && r.part.after !== '');
	const removes = (r: TDiffRow): boolean =>
		r.kind === 'removed' || r.kind === 'edited' || (r.kind === 'part' && r.part.before !== '');
	const isAdding = rows.some(adds);
	const isRemoving = rows.some(removes);
	return isAdding && isRemoving ? 'change' : isAdding ? 'add' : 'del';
}

/** Whether the blocks hold no line on `side` but of the side's first top-level block, such as a leading heading */
export function holdsOnlyFirstBlock(
	blocks: TDiffBlock[],
	lines: TPageBlocks,
	side: 'before' | 'after'
): boolean {
	return blocks
		.flatMap((b) => b.rows)
		.every((row) => {
			const line = row.at[side];
			return line == null || (lines[side][line] ?? -1) <= 0;
		});
}

/** The Markdown of unchanged blocks, for the page's own renderer */
export function blocksText(blocks: TDiffBlock[]): string {
	return `${blocks
		.flatMap((b) => b.rows)
		.map(rowText)
		.join('\n')}\n`;
}

/** The Markdown of changed blocks as they were, `before`, or as they are now, `after` */
export function sideText(blocks: TDiffBlock[], side: 'before' | 'after'): string {
	const text = blocks
		.flatMap((b) => b.rows)
		.flatMap((row): string[] => {
			switch (row.kind) {
				case 'same':
					return [row.text];
				case 'added':
					return side === 'after' ? [row.text] : [];
				case 'removed':
					return side === 'before' ? [row.text] : [];
				case 'edited':
					return [
						row.words
							.filter((w) => (side === 'after' ? !w.removed : !w.added))
							.map((w) => w.value)
							.join('')
					];
				case 'part':
					// A view block in a block that changed around it, such as a toggle
					return lines(row.part[side]);
				default:
					return [];
			}
		});
	return `${text.join('\n')}\n`;
}

/** The one part of a section that is only the page's properties or a view block, which reads in words */
export function wordsPart(blocks: TDiffBlock[]): TChangePart | null {
	const rows = blocks.flatMap((b) => b.rows);
	const row = rows[0];
	return rows.length === 1 && row?.kind === 'part' ? row.part : null;
}

/**
 * Whether Markdown holds no words, only empty lines, list items, to-dos, quotes or headings, such as a template's
 * empty bullets: a change of only those shows nothing to read, so it gets no change bar beside blank space
 */
export function isWordless(markdown: string): boolean {
	return markdown.split('\n').every((line) => line.replace(EMPTY_BLOCK_MARKS, '').trim() === '');
}

// A line's quote markers, then a list item's marker with a to-do's box, or a heading's hashes
const EMPTY_BLOCK_MARKS = /^\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])(?:\s+\[[ xX]\])?\s*|#{1,6}\s*)?/;
