import type { Node } from 'prosemirror-model';
import { describe, expect, it } from 'vitest';
import type { TMdInline } from '../markdown/ast';
import { titleSchema } from '../model/schema';
import { titleKey, TitleReading } from './title-reading';

function title(...content: Node[]): string {
	return titleKey(titleSchema.node('doc', null, content));
}

const text = (value: string): Node => titleSchema.text(value);

describe('TitleReading class', () => {
	it('should rename a title emptied right after it was named, before the name’s reading arrives', () => {
		// Prepare: a new page read untitled, then named
		const reading = new TitleReading();
		reading.receive(title(), false);
		reading.leave(title(text('Garden')));

		// Act: emptied again while the rename to Garden is on its way
		const isChanged = reading.isChanged(title());

		// Assert: compared with the title as left, not the older reading, so it renames to untitled
		expect(isChanged).toBe(true);
	});

	it('should show neither the reading from before a rename nor the one of the rename landing', () => {
		// Prepare
		const reading = new TitleReading();
		reading.receive(title(text('Ideas')), false);
		reading.leave(title(text('Garden')));

		// Act, assert: the file before its rename, then after it
		expect(reading.receive(title(text('Ideas')), false)).toBe(false);
		expect(reading.receive(title(text('Garden')), false)).toBe(false);
		// A change made elsewhere afterwards shows
		expect(reading.receive(title(text('Garden plan')), false)).toBe(true);
	});

	it('should know its own landed rename of a mention by what it says, not how it was written', () => {
		// Prepare: a day typed with the `@` menu, which has no Markdown of its own, and the same day as Rust reads it
		const md = { type: 'date', start: '2026-12-04' } as TMdInline;
		const typed = title(
			text('Review '),
			titleSchema.node('date', { start: '2026-12-04', end: null, md: null })
		);
		const read = title(
			text('Review '),
			titleSchema.node('date', { start: '2026-12-04', end: null, md })
		);
		const reading = new TitleReading();
		reading.receive(title(text('Review')), false);
		reading.leave(typed);

		// Act
		const isShown = reading.receive(read, false);

		// Assert
		expect(read).toBe(typed);
		expect(isShown).toBe(false);
	});

	it('should show the title from before it was left once its rename is refused', () => {
		const reading = new TitleReading();
		reading.receive(title(text('Ideas')), false);
		reading.leave(title(text('Garden')));

		expect(reading.reset()).toBe(title(text('Ideas')));
		expect(reading.isChanged(title(text('Ideas')))).toBe(false);
	});
});
