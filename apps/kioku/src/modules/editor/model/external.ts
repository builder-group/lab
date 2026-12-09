import { diffArrays } from 'diff';
import type { Node } from 'prosemirror-model';
import { shown } from './shown';

/**
 * How an outside change of the page's text goes into the editor, worked out per top-level block from three lists:
 * `base`, the blocks' bytes in the text the editor last read or saved; `theirs`, in the new text; and `ours`, the
 * editor's blocks now, each with the block of `base` it stands for and whether the person changed it since.
 *
 * Blocks of `base` the new text keeps stay as they are, also when the person changed them. Blocks it changed,
 * removed or added between are replaced in the editor, unless the person changed, removed or added blocks in the
 * same place: then the editor keeps the person's blocks and counts a conflict, which the next save resolves the way
 * `save_page` merges, typing first.
 *
 * A block of `base` written as nothing, an empty line, is the editor's alone: no text read again holds it, so it stays
 * out of the comparison and where it is. Else a change beside it, such as the anchor Rust gives a synced block just
 * made on the line after it, would replace it with the change and take the caret past both.
 */
export function planExternal(
	base: readonly string[],
	theirs: readonly string[],
	ours: readonly TOursBlock[]
): TExternalPlan {
	// Where each base block is in the editor; one that shows twice, such as a copy, counts as the person's change
	const oursOf = new Map<number, number[]>();
	ours.forEach((block, index) => {
		if (block.base != null) {
			oursOf.set(block.base, [...(oursOf.get(block.base) ?? []), index]);
		}
	});
	const isChanged = (index: number): boolean => {
		const block = ours[index];
		return (
			block == null ||
			block.isChanged ||
			(block.base != null && (oursOf.get(block.base)?.length ?? 0) > 1)
		);
	};

	// The blocks of `base` the text holds, which the hunks count in
	const written = base.flatMap((text, index) => (text !== '' ? [index] : []));
	const oursAt = (at: number): number[] | undefined => {
		const index = written[at];
		return index != null ? oursOf.get(index) : undefined;
	};

	const plan: TExternalPlan = { kept: [], replace: [], conflicts: 0, clashes: [] };
	for (const hunk of hunksOf(
		written.map((index) => base[index] ?? ''),
		theirs
	)) {
		if (hunk.kind === 'same') {
			for (let i = 0; i < hunk.count; i++) {
				for (const index of oursAt(hunk.base + i) ?? []) {
					plan.kept.push({ ours: index, theirs: hunk.theirs + i });
				}
			}
			continue;
		}
		const run = range(hunk.base, hunk.base + hunk.baseCount).flatMap((b) => oursAt(b) ?? []);
		const theirsRange: [number, number] = [hunk.theirs, hunk.theirs + hunk.theirsCount];
		if (run.length === 0 && hunk.baseCount === 0) {
			const at = insertionPoint(hunk.base, written.length, oursAt, ours.length);
			if (at == null) {
				plan.conflicts += 1;
			} else {
				plan.replace.push({ from: at, to: at, theirs: theirsRange });
			}
			continue;
		}
		const sorted = [...run].sort((a, b) => a - b);
		const from = sorted[0] ?? 0;
		const to = (sorted.at(-1) ?? -1) + 1;
		const isRemovedByPerson = range(hunk.base, hunk.base + hunk.baseCount).some(
			(b) => oursAt(b) == null
		);
		const isTogether = to - from === sorted.length;
		const isUntouched = sorted.every((index) => !isChanged(index));
		// Both removed the same blocks: nothing is left to do
		if (run.length === 0 && hunk.theirsCount === 0) {
			continue;
		}
		if (!isTogether || !isUntouched || (isRemovedByPerson && hunk.theirsCount > 0)) {
			plan.conflicts += 1;
			if (
				sorted.length === 1 &&
				hunk.baseCount === 1 &&
				hunk.theirsCount === 1 &&
				!isRemovedByPerson
			) {
				plan.clashes.push({
					ours: from,
					base: written[hunk.base] ?? hunk.base,
					theirs: hunk.theirs
				});
			}
			continue;
		}
		plan.replace.push({ from, to, theirs: theirsRange });
	}
	return plan;
}

/**
 * The `ours` list by what the blocks show rather than by their spans, for when the spans can't be trusted, as after a
 * refused save: each of the editor's blocks that shows as a block of `base` does, `base` being the text the editor
 * last read or saved read again, stands for that block, in order; every other block counts as the person's change.
 */
export function oursByContent(ours: readonly Node[], base: readonly Node[]): TOursBlock[] {
	const matched: TOursBlock[] = [];
	let b = 0;
	for (const change of diffArrays(ours.map(shown), base.map(shown), {
		comparator: (a, z) => a.eq(z)
	})) {
		for (let i = 0; i < change.count; i++) {
			if (change.added) {
				b++;
			} else if (change.removed) {
				matched.push({ base: null, isChanged: true });
			} else {
				matched.push({ base: b++, isChanged: false });
			}
		}
	}
	return matched;
}

export interface TOursBlock {
	/** The block of `base` this one was read or saved as, `null` for a block the person made since */
	base: number | null;
	/** The person changed it since the editor last read or saved the page */
	isChanged: boolean;
}

export interface TExternalPlan {
	/** The editor's blocks that stay, by index, each with the block of the new text holding the same bytes */
	kept: { ours: number; theirs: number }[];
	/** Runs of the editor's blocks, `from` to before `to`, that the new text's blocks `theirs` replace, in order */
	replace: { from: number; to: number; theirs: [number, number] }[];
	/** Changes of the new text left out, because the person changed the same blocks or the blocks around them */
	conflicts: number;
	/**
	 * The conflicts of one block the person changed that the new text changed too, each by its index in the editor,
	 * `base` and the new text, for a caller that can take part of the new block, such as an anchor Rust added
	 */
	clashes: { ours: number; base: number; theirs: number }[];
}

type THunk =
	| { kind: 'same'; base: number; theirs: number; count: number }
	| { kind: 'changed'; base: number; baseCount: number; theirs: number; theirsCount: number };

/** The two lists as runs of the same blocks and runs that differ, with the same blocks first and last kept apart */
function hunksOf(base: readonly string[], theirs: readonly string[]): THunk[] {
	let start = 0;
	while (start < base.length && start < theirs.length && base[start] === theirs[start]) {
		start++;
	}
	let end = 0;
	while (
		end < base.length - start &&
		end < theirs.length - start &&
		base[base.length - 1 - end] === theirs[theirs.length - 1 - end]
	) {
		end++;
	}
	const hunks: THunk[] = [];
	if (start > 0) {
		hunks.push({ kind: 'same', base: 0, theirs: 0, count: start });
	}
	let b = start;
	let t = start;
	const middle = diffArrays(
		base.slice(start, base.length - end),
		theirs.slice(start, theirs.length - end)
	);
	let pending: Extract<THunk, { kind: 'changed' }> | null = null;
	const close = (): void => {
		const hunk: Extract<THunk, { kind: 'changed' }> | null = pending;
		pending = null;
		if (hunk == null) {
			return;
		}
		// As many blocks for as many read as changed one by one, so typing in one leaves the others to change
		if (hunk.baseCount === hunk.theirsCount) {
			for (let i = 0; i < hunk.baseCount; i++) {
				hunks.push({
					kind: 'changed',
					base: hunk.base + i,
					baseCount: 1,
					theirs: hunk.theirs + i,
					theirsCount: 1
				});
			}
		} else {
			hunks.push(hunk);
		}
	};
	for (const change of middle) {
		const count = change.count;
		if (!change.added && !change.removed) {
			close();
			hunks.push({ kind: 'same', base: b, theirs: t, count });
			b += count;
			t += count;
			continue;
		}
		pending ??= { kind: 'changed', base: b, baseCount: 0, theirs: t, theirsCount: 0 };
		if (change.removed) {
			pending.baseCount += count;
			b += count;
		} else {
			pending.theirsCount += count;
			t += count;
		}
	}
	close();
	if (end > 0) {
		hunks.push({ kind: 'same', base: b, theirs: t, count: end });
	}
	return hunks;
}

/**
 * Where blocks the new text adds before base block `at` go in the editor: before that block, else after the one
 * before it, `null` when the person removed both
 */
function insertionPoint(
	at: number,
	baseCount: number,
	oursAt: (at: number) => number[] | undefined,
	oursCount: number
): number | null {
	const next = oursAt(at);
	if (next != null) {
		return Math.min(...next);
	}
	const previous = oursAt(at - 1);
	if (previous != null) {
		return Math.max(...previous) + 1;
	}
	if (at === 0) {
		return 0;
	}
	return at === baseCount && baseCount === 0 ? oursCount : null;
}

function range(from: number, to: number): number[] {
	return Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
}
