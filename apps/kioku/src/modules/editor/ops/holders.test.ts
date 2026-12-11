// @vitest-environment happy-dom
import { TextSelection } from 'prosemirror-state';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../blocks';
import { BlockRegistry } from '../spec/registry';
import { crateHost } from '../testing/crate-host';
import { openEditor } from '../testing/test-editor';

const host = crateHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);

afterAll(() => host.close());

describe('holdersPlugin function', () => {
	it('should move a toggle’s blocks out when its title is deleted into a line of text', async () => {
		// Prepare
		const editor = await openEditor('Text\n\n:::toggle Plan\n\nInside\n\n:::\n', {
			host,
			registry
		});
		const { view } = editor;
		editor.caretBefore('Plan');
		const to = view.state.selection.from + 2;
		editor.caret('Text');
		const from = view.state.selection.from - 2;

		// Act
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
		editor.press('Backspace');
		const saved = await editor.saved();

		// Assert
		expect(saved).toBe('Tean\n\nInside\n');
	});
});
