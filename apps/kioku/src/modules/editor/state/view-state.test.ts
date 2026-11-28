import { EditorState } from '@milkdown/kit/prose/state';
import { describe, expect, it } from 'vitest';
import { emptyBlock } from '../model/read';
import { schema } from '../model/schema';
import { insertInto } from '../ops/blocks';
import { isOpen, rememberOpen, setOpen, viewStatePlugin } from './view-state';

describe('view state', () => {
	it('should keep a toggle open while blocks move around it, without touching the document', () => {
		// Prepare
		const state = page('Moving.md');
		const toggle = state.doc.child(0).nodeSize;
		const opened = state.apply(setOpen(state.tr, [toggle], true));

		// Act
		const moved = opened.apply(opened.tr.insert(0, emptyBlock()));

		// Assert
		expect(isOpen(moved, toggle + emptyBlock().nodeSize)).toBe(true);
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
});

/** A page of a text block, then a toggle holding a toggle */
function page(path: string): EditorState {
	const doc = schema.nodes['doc']!.create(null, [emptyBlock(), emptyBlock('toggle')]);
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
