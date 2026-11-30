import { describe, expect, it } from 'vitest';
import {
	blocksText,
	diffSegments,
	isWordless,
	lineBlocks,
	rowsOf,
	sideText,
	type TDiffSegment
} from './diff-rows';
import { partsText, type TPart } from './parts';

describe('diffSegments function', () => {
	it('should keep a change inside a toggle in one section with the whole toggle', () => {
		const before = page(':::toggle Plan\nWater on Sundays.\nWeed on Mondays.\n:::', 'After.');
		const after = page(':::toggle Plan\nWater on Sundays and Thursdays.\n:::', 'After.');
		// As Rust splits it
		const parts: TPart[] = [
			{ kind: 'same', text: ':::toggle Plan\n' },
			{
				kind: 'change',
				index: 0,
				before: 'Water on Sundays.\nWeed on Mondays.\n',
				after: 'Water on Sundays and Thursdays.\n'
			},
			{ kind: 'same', text: ':::\n\nAfter.\n' }
		];
		expect([partsText(parts, 'before'), partsText(parts, 'after')]).toEqual([
			before.text,
			after.text
		]);

		const segments = diffSegments(parts, {
			before: lineBlocks(before.text, before.spans),
			after: lineBlocks(after.text, after.spans)
		});

		expect(segments.map((s) => s.kind)).toEqual(['change', 'same']);
		const blocks = segments[0]?.blocks ?? [];
		expect(sideText(blocks, 'before')).toBe(
			':::toggle Plan\nWater on Sundays.\nWeed on Mondays.\n:::\n'
		);
		expect(sideText(blocks, 'after')).toBe(
			':::toggle Plan\nWater on Sundays and Thursdays.\n:::\n'
		);
		expect(blocksText(segments[1]?.blocks ?? [])).toBe('\nAfter.\n');
	});

	it('should mark a section that only adds or only removes in the diff colours', () => {
		const noBlocks = { before: [], after: [] };
		const added = diffSegments(
			[
				{ kind: 'same', text: 'One\n' },
				{ kind: 'change', index: 0, before: '', after: '\nTwo\n' }
			],
			noBlocks
		);
		const removed = diffSegments(
			[
				{ kind: 'same', text: 'One\n' },
				{ kind: 'change', index: 0, before: '\nTwo\n', after: '' }
			],
			noBlocks
		);

		expect(markOf(added)).toBe('add');
		expect(markOf(removed)).toBe('del');
	});
});

describe('rowsOf function', () => {
	const body = Array.from({ length: 10 }, (_, i) => `Line ${i + 1}\n`);
	const parts: TPart[] = [
		{ kind: 'same', text: '---\nStatus: Done\n---\n', isFrontmatter: true },
		{ kind: 'same', text: body.slice(0, 9).join('') },
		{ kind: 'change', index: 0, before: 'Line 10\n', after: 'Line ten\n' }
	];

	it('should show every unchanged line of the whole page but its frontmatter', () => {
		const rows = rowsOf(parts, true);

		expect(rows.some((r) => r.kind === 'skip')).toBe(false);
		expect(rows.filter((r) => r.kind === 'same')).toHaveLength(9);
	});

	it('should collapse unchanged lines beyond two next to a change, counting the frontmatter', () => {
		const rows = rowsOf(parts, false);

		// Three frontmatter lines and nine body lines, two of them shown above the change
		const skip = rows.find((r) => r.kind === 'skip');
		expect(skip?.kind === 'skip' && skip.lines.length).toBe(10);
		expect(rows.filter((r) => r.kind === 'same').map((r) => r.kind === 'same' && r.text)).toEqual([
			'Line 8',
			'Line 9'
		]);
	});
});

describe('isWordless function', () => {
	it('should tell empty list items, to-dos and lines from blocks with words or a divider', () => {
		expect(isWordless('- \n- [ ]\n\n> \n## \n1. \n')).toBe(true);
		expect(isWordless('- Milk\n')).toBe(false);
		expect(isWordless('---\n')).toBe(false);
		expect(isWordless('![](photo.png)\n')).toBe(false);
	});
});

/** A page of top-level blocks between blank lines, with each block's byte span as the crate reads it */
function page(...blocks: string[]): { text: string; spans: [number, number][] } {
	const spans: [number, number][] = [];
	let at = 0;
	for (const block of blocks) {
		spans.push([at, at + block.length]);
		at += block.length + 2;
	}
	return { text: `${blocks.join('\n\n')}\n`, spans };
}

function markOf(segments: TDiffSegment[]): string | null {
	const change = segments.find((s) => s.kind === 'change');
	return change?.kind === 'change' ? change.mark : null;
}
