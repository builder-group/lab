import { describe, expect, it } from 'vitest';
import { splitPage } from '../versions/hunks';
import { blocksOf, blocksText, diffSegments, rowsOf, type TDiffSegment } from './diff-rows';

describe('diffSegments function', () => {
	it('should keep a callout with a changed line as one block in one marked section', () => {
		const before = '> [!note] Pillars\n> Everything links up.\n\n## Pillars\n';
		const after = '> [!note] Pillars\n> Everything links up, to a value.\n\n## Pillars\n';

		const segments = diffSegments(splitPage(before, after), true);

		const change = segments.find((s) => s.kind === 'change');
		expect(change?.blocks.map((b) => b.kind)).toEqual(['callout']);
		expect(change?.blocks[0]?.rows.map((r) => r.kind)).toEqual(['same', 'edited']);
		expect(change?.kind === 'change' && change.mark).toBe('change');
	});

	it('should show every unchanged line of the whole page but its frontmatter', () => {
		const lines = Array.from({ length: 12 }, (_, i) => `Line ${i + 1}`).join('\n\n');
		const before = `---\nStatus: Done\n---\n${lines}\n`;
		const after = before.replace('Line 6', 'Line six');

		const segments = diffSegments(splitPage(before, after), true);

		const same = segments.filter((s) => s.kind === 'same');
		expect(segments.some((s) => s.blocks.some((b) => b.kind === 'skip'))).toBe(false);
		expect(blocksText(same[0]?.blocks ?? [])).not.toContain('Status');
		expect(blocksText(same[0]?.blocks ?? [])).toContain('Line 1');
	});

	it('should collapse unchanged lines beyond two next to a change, counting the frontmatter', () => {
		const body = Array.from({ length: 10 }, (_, i) => `Line ${i + 1}`).join('\n');
		const before = `---\nStatus: Done\n---\n${body}\n`;
		const after = before.replace('Line 10', 'Line ten');

		const rows = rowsOf(splitPage(before, after), false);

		// Three frontmatter lines and nine body lines, two of them shown above the change
		const skip = rows.find((r) => r.kind === 'skip');
		expect(skip?.kind === 'skip' && skip.lines.length).toBe(10);
		expect(rows.filter((r) => r.kind === 'same').map((r) => r.kind === 'same' && r.text)).toEqual([
			'Line 8',
			'Line 9'
		]);
	});

	it('should mark a section that only adds or only removes in the diff colours', () => {
		const added = diffSegments(splitPage('One\n', 'One\n\nTwo\n'), true);
		const removed = diffSegments(splitPage('One\n\nTwo\n', 'One\n'), true);

		expect(markOf(added)).toBe('add');
		expect(markOf(removed)).toBe('del');
	});

	it('should end a code block whose opening line is collapsed before the next change', () => {
		const view = '```kioku-view\ndatabase: Pillars\nview: Active\n```\n';
		const before = `Intro\n\n## Pillars\n\n${view}\n## In focus\n`;
		const after = before.replace('Intro', 'Intro, longer').replace('In focus', 'Focus');

		const blocks = blocksOf(rowsOf(splitPage(before, after), false));

		const heading = blocks.find((b) => b.rows.some((r) => r.kind === 'removed'));
		expect(heading?.kind).toBe('line');
		expect(blocks.some((b) => b.kind === 'fence')).toBe(true);
	});

	it('should keep an indented line with the list item above it', () => {
		const before = '- Parent\n  - Child\n\nAfter\n';
		const after = '- Parent, renamed\n  - Child\n\nAfter\n';

		const segments = diffSegments(splitPage(before, after), true);

		const change = segments.find((s) => s.kind === 'change');
		expect(change?.blocks[0]?.rows).toHaveLength(2);
		expect(blocksText(segments.at(-1)?.blocks ?? [])).toBe('\nAfter\n');
	});
});

function markOf(segments: TDiffSegment[]): string | null {
	const change = segments.find((s) => s.kind === 'change');
	return change?.kind === 'change' ? change.mark : null;
}
