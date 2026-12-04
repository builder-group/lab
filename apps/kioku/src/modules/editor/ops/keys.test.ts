import { Fragment } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { describe, expect, it } from 'vitest';
import { SquareIcon } from '@/components';
import { BUILT_IN_BLOCKS } from '../blocks';
import { blockAttrs, schema } from '../model/schema';
import { BlockRegistry } from '../spec/registry';
import { defineBlock } from '../spec/types';
import { isOpen, viewStatePlugin } from '../state/view-state';
import { newBlock } from './blocks';
import { keysPlugin } from './keys';

// A block no built-in is, which gets a toggle's keys by declaring its traits
const box = defineBlock({
	id: 'box',
	label: 'Box',
	description: 'A box of blocks that folds.',
	examples: [':::box Plan\n\nInside\n\n:::\n'],
	icon: SquareIcon,
	markdown: { directive: 'box' },
	content: { line: 'richText', holds: 'blocks' },
	traits: { open: { whenNew: true }, exitsWhenEmpty: true }
});

const registry = new BlockRegistry([...BUILT_IN_BLOCKS, box]);

describe('keysPlugin function', () => {
	it('should open and close a block with the open trait on ⌘Enter', () => {
		// Prepare
		const state = boxPage('Plan');

		// Act
		const opened = press(state, 'Enter', true);
		const closed = press(opened, 'Enter', true);

		// Assert
		expect(isOpen(opened, 0)).toBe(true);
		expect(isOpen(closed, 0)).toBe(false);
	});

	it('should turn an empty block with the exitsWhenEmpty trait into text on Enter', () => {
		// Prepare
		const state = boxPage('');

		// Act
		const next = press(state, 'Enter');

		// Assert
		expect(blockAttrs(next.doc.child(0)).kind).toBe('text');
		expect(next.doc.childCount).toBe(1);
	});
});

/** A page holding one box reading `text`, with the caret at its line's start */
function boxPage(text: string): EditorState {
	const line = text !== '' ? Fragment.from(schema.text(text)) : undefined;
	const doc = schema.node('doc', null, [newBlock(box, {}, line)]);
	return EditorState.create({
		doc,
		selection: TextSelection.create(doc, 2),
		plugins: [...keysPlugin(registry), viewStatePlugin(null)]
	});
}

/** The state after a key press the editor's keymaps handle, with ⌘ on macOS or Ctrl elsewhere for `isMod` */
function press(state: EditorState, key: string, isMod = false): EditorState {
	let current = state;
	const view = {
		get state() {
			return current;
		},
		dispatch: (tr: Parameters<EditorView['dispatch']>[0]) => {
			current = current.apply(tr);
		}
	} as unknown as EditorView;
	const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
	const event = {
		key,
		metaKey: isMod && isMac,
		ctrlKey: isMod && !isMac,
		altKey: false,
		shiftKey: false
	} as KeyboardEvent;
	const isHandled = state.plugins.some((plugin) =>
		plugin.props.handleKeyDown?.call(plugin, view, event)
	);
	if (!isHandled) {
		throw new Error(`Nothing handled ${key}`);
	}
	return current;
}
