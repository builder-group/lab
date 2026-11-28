import { diffLines, diffWordsWithSpace, type Change } from 'diff';
import { isViewBlock, type TSuggestionPart } from '../versions/hunks';

/**
 * A page's change as the rendered diff shows it: its lines, grouped into the page's blocks, and the blocks into
 * unchanged stretches and changed sections. A callout or toggle with a changed line stays one block, so it keeps
 * its box, and the changed section marks the whole block.
 */
export function diffSegments(parts: TSuggestionPart[], isWhole: boolean): TDiffSegment[] {
	return segmentsOf(blocksOf(rowsOf(parts, isWhole)));
}

/** A line of the page, unchanged or in a change, or a stretch of unchanged lines collapsed into one row */
export type TDiffRow =
	| { kind: 'same'; text: string; change: null }
	| { kind: 'added' | 'removed'; text: string; change: number }
	| { kind: 'edited'; words: Change[]; change: number }
	| { kind: 'skip'; lines: string[]; change: null }
	| { kind: 'part'; part: TChangePart; change: number };

export type TChangePart = Exclude<TSuggestionPart, { kind: 'same' }>;

/** One of the page's blocks: a line, or a callout, quote, toggle, code block or table with all its lines */
export interface TDiffBlock {
	kind: 'line' | 'blank' | 'callout' | 'quote' | 'toggle' | 'fence' | 'table' | 'skip' | 'part';
	rows: TDiffRow[];
	/** A code block's fence, such as ```, which closes it */
	fence?: string;
}

export type TDiffSegment =
	| { kind: 'same'; blocks: TDiffBlock[] }
	| { kind: 'change'; blocks: TDiffBlock[]; changes: number[]; mark: 'add' | 'del' | 'change' };

/** Unchanged lines a review shows next to each change. Source's line diff uses the same, so both count alike. */
export const CONTEXT_LINES = 2;

// MARK: - Rows

/**
 * The lines of every part. A review collapses unchanged lines beyond `CONTEXT_LINES` from a change like a line
 * diff does, counting frontmatter it never shows; the whole page shows every line but the frontmatter, whose
 * properties show above it. Properties and view blocks are changes in words, unless `isText` asks for their lines.
 */
export function rowsOf(parts: TSuggestionPart[], isWhole: boolean, isText = false): TDiffRow[] {
	const rows: TDiffRow[] = [];
	// Unchanged lines waiting for the next change, `true` for those never shown
	let run: { text: string; isHidden: boolean }[] = [];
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
			run.push(
				...lines(part.text).map((text) => ({ text, isHidden: part.isFrontmatter === true }))
			);
			continue;
		}
		endRun(false);
		const isInWords =
			part.kind === 'properties' || isViewBlock(part.before) || isViewBlock(part.after);
		if (isInWords && !isText) {
			rows.push({ kind: 'part', part, change: part.index });
		} else {
			rows.push(...changeRows(part.before, part.after, part.index));
		}
	}
	endRun(true);
	return rows;
}

function sameRow(line: { text: string }): TDiffRow {
	return { kind: 'same', text: line.text, change: null };
}

function collapse(
	run: { text: string; isHidden: boolean }[],
	isFirst: boolean,
	isLast: boolean
): TDiffRow[] {
	const keepStart = isFirst ? 0 : CONTEXT_LINES;
	const keepEnd = isLast ? 0 : CONTEXT_LINES;
	const shown = (slice: typeof run): TDiffRow[] => slice.filter((l) => !l.isHidden).map(sameRow);
	if (run.length <= keepStart + keepEnd + 1) {
		return shown(run);
	}
	return [
		...shown(run.slice(0, keepStart)),
		{
			kind: 'skip',
			lines: run.slice(keepStart, run.length - keepEnd).map((l) => l.text),
			change: null
		},
		...shown(run.slice(run.length - keepEnd))
	];
}

/**
 * A changed run's lines. A removal right before an addition is an edit: lines pair up and show word by word, and
 * lines only one side has show as added or removed, so new bullets and headings still render like the page.
 */
function changeRows(before: string, after: string, change: number): TDiffRow[] {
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
				// A line rewritten through reads better as the old line and the new one than as mixed words
				if (isMostlyKept(words, old, now)) {
					rows.push({ kind: 'edited', words, change });
				} else {
					rows.push({ kind: 'removed', text: old, change }, { kind: 'added', text: now, change });
				}
			}
			rows.push(
				...removed.slice(paired).map((text) => ({ kind: 'removed' as const, text, change }))
			);
			rows.push(...added.slice(paired).map((text) => ({ kind: 'added' as const, text, change })));
			i++;
			continue;
		}
		const kind = current.added ? 'added' : current.removed ? 'removed' : null;
		rows.push(
			...lines(current.value).map((text): TDiffRow =>
				kind == null ? { kind: 'same', text, change: null } : { kind, text, change }
			)
		);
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

/** The line as the page will read it: the new text of an edited line */
export function rowText(row: TDiffRow): string {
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

/**
 * Groups rows into the page's blocks. Containers keep their lines together until they close, and an indented line
 * continues the block above it, such as a nested list item, so unchanged stretches always start at a block. Code
 * fences are followed through collapsed lines, so context that starts inside a code block stays code.
 */
export function blocksOf(rows: TDiffRow[]): TDiffBlock[] {
	const blocks: TDiffBlock[] = [];
	let open: TDiffBlock | null = null;
	// The fence of the code block the lines are in, through collapsed lines too
	let fence: string | null = null;
	const follow = (text: string): void => {
		const line = text.trim();
		if (fence == null) {
			fence = /^(```|~~~|\$\$)/.exec(line)?.[1] ?? null;
		} else if (line === fence) {
			fence = null;
		}
	};
	for (const row of rows) {
		if (row.kind === 'skip' || row.kind === 'part') {
			open = null;
			blocks.push({ kind: row.kind, rows: [row] });
			if (row.kind === 'skip') {
				row.lines.forEach(follow);
				if (fence != null) {
					open = { kind: 'fence', rows: [], fence };
					blocks.push(open);
				}
			}
			continue;
		}
		const text = rowText(row);
		if (row.kind !== 'removed') {
			follow(text);
		}
		if (open != null && continues(open, text)) {
			const isClosing = closes(open, text);
			open.rows.push(row);
			if (isClosing) {
				open = null;
			}
			continue;
		}
		open = null;
		if (text.trim() === '') {
			blocks.push({ kind: 'blank', rows: [row] });
			continue;
		}
		if (/^\s/.test(text)) {
			const above = lastContentBlock(blocks);
			if (above != null) {
				// Blank lines between join it too, like a loose list's
				const between = blocks.splice(blocks.indexOf(above) + 1);
				above.rows.push(...between.flatMap((b) => b.rows), row);
				continue;
			}
		}
		const kind = blockKind(text);
		const block: TDiffBlock = { kind, rows: [row] };
		if (kind === 'fence') {
			block.fence = fence ?? undefined;
		}
		blocks.push(block);
		// A toggle can open and close on one line
		if (kind !== 'line' && !(kind === 'toggle' && closes(block, text))) {
			open = block;
		}
	}
	return blocks;
}

function blockKind(text: string): TDiffBlock['kind'] {
	if (/^\s*(```|~~~|\$\$\s*$)/.test(text)) {
		return 'fence';
	}
	if (/^\s*<details/i.test(text)) {
		return 'toggle';
	}
	if (/^>\s?\[!/.test(text)) {
		return 'callout';
	}
	if (text.startsWith('>')) {
		return 'quote';
	}
	if (text.startsWith('|')) {
		return 'table';
	}
	return 'line';
}

/** Whether the next line belongs to an open container */
function continues(block: TDiffBlock, text: string): boolean {
	switch (block.kind) {
		case 'fence':
		case 'toggle':
			// Open until its closing line, blank lines included
			return true;
		case 'callout':
		case 'quote':
			return text.startsWith('>');
		case 'table':
			return text.startsWith('|');
		default:
			return false;
	}
}

function closes(block: TDiffBlock, text: string): boolean {
	if (block.kind === 'fence') {
		return text.trim() === block.fence;
	}
	if (block.kind === 'toggle') {
		return /<\/details>\s*$/i.test(text);
	}
	return false;
}

function lastContentBlock(blocks: TDiffBlock[]): TDiffBlock | null {
	for (let i = blocks.length - 1; i >= 0; i--) {
		const block = blocks[i];
		if (block == null || block.kind === 'skip' || block.kind === 'part') {
			return null;
		}
		if (block.kind !== 'blank') {
			return block;
		}
	}
	return null;
}

// MARK: - Segments

/** The changes a block holds lines of */
export function blockChanges(block: TDiffBlock): number[] {
	return [...new Set(block.rows.flatMap((r) => (r.change == null ? [] : [r.change])))];
}

/**
 * Unchanged stretches and changed sections. Blocks next to each other that hold lines of the same change are one
 * section, marked green when it only adds, red when it only removes, and in the review accent otherwise.
 */
export function segmentsOf(blocks: TDiffBlock[]): TDiffSegment[] {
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

function markOf(rows: TDiffRow[]): 'add' | 'del' | 'change' {
	const adds = (r: TDiffRow): boolean =>
		r.kind === 'added' || r.kind === 'edited' || (r.kind === 'part' && r.part.after !== '');
	const removes = (r: TDiffRow): boolean =>
		r.kind === 'removed' || r.kind === 'edited' || (r.kind === 'part' && r.part.before !== '');
	const isAdding = rows.some(adds);
	const isRemoving = rows.some(removes);
	return isAdding && isRemoving ? 'change' : isAdding ? 'add' : 'del';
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
	const lines = blocks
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
				default:
					return [];
			}
		});
	return `${lines.join('\n')}\n`;
}
