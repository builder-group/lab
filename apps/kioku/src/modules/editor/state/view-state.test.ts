import { EditorState, type Transaction } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { emptyBlock } from '../model/read';
import { nodeType, schema } from '../model/schema';
import { insertInto } from '../ops/blocks';
import {
	blockKey,
	findBlock,
	isOpen,
	keepOpenByKey,
	rememberOpen,
	setOpen,
	viewStatePlugin
} from './view-state';

describe('view state', () => {
	it('should keep a toggle open while blocks move around it, without touching the document', () => {
		// Prepare
		const state = page('Moving.md');
		const toggle = state.doc.child(0).nodeSize;
		const opened = state.apply(setOpen(state.tr, [toggle], true));

		// Act
		const moved = opened.apply(opened.tr.insert(0, emptyBlock('text')));

		// Assert
		expect(isOpen(moved, toggle + emptyBlock('text').nodeSize)).toBe(true);
		expect(moved.doc.child(2).attrs).toEqual(state.doc.child(1).attrs);
	});

	it('should open the same toggles when the page opens again in the session', () => {
		// Prepare
		const state = page('Again.md');
		const nested = nestedToggle(state);
		const opened = state.apply(setOpen(state.tr, [nested], true));

		// Act
		rememberOpen('Again.md', opened);
		const again = page('Again.md');

		// Assert
		expect(isOpen(again, nested)).toBe(true);
		expect(isOpen(page('Other.md'), nested)).toBe(false);
	});

	it('should open the same toggle again after blocks were added above it while the page was closed', () => {
		// Prepare
		const state = titled('Above.md', ['Plans', 'Ideas']);
		const ideas = state.doc.child(0).nodeSize;
		rememberOpen('Above.md', state.apply(setOpen(state.tr, [ideas], true)));

		// Act: another toggle named Plans and a line came in above
		const again = titled('Above.md', ['Plans', 'Note', 'Plans', 'Ideas'], ['toggle', 'text']);

		// Assert
		const moved =
			again.doc.child(0).nodeSize + again.doc.child(1).nodeSize + again.doc.child(2).nodeSize;
		expect(isOpen(again, moved)).toBe(true);
		expect(isOpen(again, 0)).toBe(false);
	});

	it('should find a block by its key past blocks added above it, or `null` once it is gone', () => {
		// Prepare
		const state = titled('Keys.md', ['One', 'Two']);
		const key = blockKey(state.doc, state.doc.child(0).nodeSize);

		// Act
		const later = titled('Keys.md', ['New', 'One', 'Two']);
		const gone = titled('Keys.md', ['One']);

		// Assert
		expect(findBlock(later.doc, key)).toBe(
			later.doc.child(0).nodeSize + later.doc.child(1).nodeSize
		);
		expect(findBlock(gone.doc, key)).toBeNull();
	});

	it('should keep a toggle open that an outside change replaced with one of the same key', () => {
		// Prepare
		const state = titled('Replaced.md', ['Intro', 'Plans']);
		const plans = state.doc.child(0).nodeSize;
		const opened = state.apply(setOpen(state.tr, [plans], true));
		const replacement = titled('Replaced.md', ['Intro!', 'Plans']).doc.content;
		const replace = (): Transaction =>
			opened.tr.replaceWith(0, opened.doc.content.size, replacement);

		// Act
		const kept = opened.apply(keepOpenByKey(replace()));
		const typed = opened.apply(replace());

		// Assert
		const now = kept.doc.child(0).nodeSize;
		expect(isOpen(kept, now)).toBe(true);
		expect(isOpen(typed, now)).toBe(false);
	});
});

/** A page of toggles with these titles, or blocks of `kinds` by index, the rest toggles */
function titled(path: string, titles: string[], kinds: string[] = []): EditorState {
	const blocks = titles.map((title, i) =>
		nodeType('block').create({ kind: kinds[i] ?? 'toggle' }, [
			nodeType('line').create(null, schema.text(title))
		])
	);
	const doc = nodeType('doc').create(null, blocks);
	return EditorState.create({ doc, plugins: [viewStatePlugin(path)] });
}

/** A page of a text block, then a toggle holding a toggle */
function page(path: string): EditorState {
	const doc = nodeType('doc').create(null, [emptyBlock('text'), emptyBlock('toggle')]);
	const state = EditorState.create({ doc, plugins: [viewStatePlugin(path)] });
	const tr = state.tr;
	insertInto(tr, doc.child(0).nodeSize, [emptyBlock('toggle')], true);
	return EditorState.create({ doc: tr.doc, plugins: [viewStatePlugin(path)] });
}

function nestedToggle(state: EditorState): number {
	const outer = state.doc.child(0).nodeSize;
	// The outer toggle's line, then its group
	return outer + 1 + state.doc.child(1).child(0).nodeSize + 1;
}
