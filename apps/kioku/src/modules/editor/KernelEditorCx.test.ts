// @vitest-environment happy-dom
import { undo } from 'prosemirror-history';
import { Fragment, type Node } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from './blocks';
import { KernelEditorCx } from './KernelEditorCx';
import type { TMarkdownHost } from './markdown/host';
import { emptyBlock } from './model/read';
import { newBlock } from './ops/blocks';
import { BlockRegistry } from './spec/registry';
import { isOpen, setOpen } from './state/view-state';
import { crateHost } from './testing/crate-host';
import { openEditor } from './testing/test-editor';

const host = crateHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);

afterAll(() => host.close());

describe('KernelEditorCx class', () => {
	it('should save typing through the engine and report the new text', async () => {
		// Prepare
		const { editor, view, changes } = await mount('One\n\n- Two\n');

		// Act
		type(view, 'Two', '!');
		await editor.settle();

		// Assert
		expect(changes).toEqual(['One\n\n- Two!\n']);
		expect(editor.currentText()).toBe('One\n\n- Two!\n');
	});

	it('should apply an outside change to changed blocks only, keeping the others and the caret', async () => {
		// Prepare
		const page = ':::toggle Tog\nInside\n:::\n\nMiddle\n\nLast\n';
		const { editor, view } = await mount(page);
		const toggle = view.nodeDOM(0);
		view.dispatch(setOpen(view.state.tr, [0], true));
		const last = lineEnd(view.state.doc, 'Last');
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, last)));

		// Act
		editor.receive(page.replace('Middle', 'Middle, by an agent'));
		await until(() => view.state.doc.child(1).textContent === 'Middle, by an agent');

		// Assert
		expect(view.nodeDOM(0)).toBe(toggle);
		expect(isOpen(view.state, 0)).toBe(true);
		expect(view.state.selection.from).toBe(lineEnd(view.state.doc, 'Last'));
		type(view, 'Last', '.');
		await editor.settle();
		expect(editor.currentText()).toBe(
			page.replace('Middle', 'Middle, by an agent').replace('Last', 'Last.')
		);
	});

	it('should keep a save when the page hands back the text from before it while it is written', async () => {
		// Prepare
		const page = 'One\n\nTwo\n';
		const { editor, view } = await mount(page);
		type(view, 'Two', '!');
		const saved = editor.settle();

		// Act
		const received = editor.receive(page);
		await saved;

		// Assert
		expect(await received).toBe('unchanged');
		expect(view.state.doc.child(1).textContent).toBe('Two!');
		expect(editor.currentText()).toBe('One\n\nTwo!\n');
	});

	it('should take no outside text read before a save the editor reported meanwhile', async () => {
		// Prepare
		const { editor, view } = await mount('One\n\nTwo\n');
		type(view, 'Two', '!');
		const saved = editor.settle();

		// Act: an agent's change, read before the typing reached the file
		const received = editor.receive('One, by an agent\n\nTwo\n');
		await saved;

		// Assert
		expect(await received).toBe('stale');
		expect(lines(view)).toEqual(['One', 'Two!']);
	});

	it('should keep typing not saved yet past an outside change in another block, and undo only the typing', async () => {
		// Prepare
		const { editor, view } = await mount('One\n\nTwo\n\nThree\n');
		type(view, 'One', ' typed');
		const caret = lineEnd(view.state.doc, 'One typed');
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, caret)));

		// Act
		const received = await editor.receive('One\n\nTwo\n\nThree, by an agent\n');

		// Assert
		expect(received).toBe('applied');
		expect(lines(view)).toEqual(['One typed', 'Two', 'Three, by an agent']);
		expect(view.state.selection.from).toBe(caret);
		undo(view.state, view.dispatch);
		expect(lines(view)).toEqual(['One', 'Two', 'Three, by an agent']);
		await editor.settle();
		expect(editor.currentText()).toBe('One\n\nTwo\n\nThree, by an agent\n');
	});

	it('should keep the person’s text where an outside change changed the block they type in', async () => {
		// Prepare
		const { editor, view } = await mount('One\n\nTwo\n\nThree\n');
		type(view, 'Two', ' typed');

		// Act
		const received = await editor.receive('One\n\nTwo, by an agent\n\nThree, by an agent\n');

		// Assert
		expect(received).toBe('conflict');
		expect(lines(view)).toEqual(['One', 'Two typed', 'Three, by an agent']);
		await editor.settle();
		expect(editor.currentText()).toBe('One\n\nTwo typed\n\nThree, by an agent\n');
	});

	it('should wait for an IME to end its composition before taking an outside change', async () => {
		// Prepare
		const { editor, view } = await mount('One\n\nTwo\n');
		view.dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
		expect(view.composing).toBe(true);

		// Act
		const received = editor.receive('One\n\nTwo, by an agent\n');
		await new Promise((resolve) => setTimeout(resolve, 150));
		const whileComposing = lines(view);
		view.dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }));

		// Assert
		expect(whileComposing).toEqual(['One', 'Two']);
		expect(await received).toBe('applied');
		expect(lines(view)).toEqual(['One', 'Two, by an agent']);
	});

	it('should save typing into an empty line saved before', async () => {
		// Prepare: a new empty line, saved while it writes nothing
		const { editor, view, changes } = await mount('One\n\nTwo\n');
		const end = view.state.doc.child(0).nodeSize;
		view.dispatch(view.state.tr.insert(end, emptyBlock()));
		await editor.settle();

		// Act
		view.dispatch(view.state.tr.insertText('New', end + 2));
		await editor.settle();

		// Assert
		expect(changes.at(-1)).toBe('One\n\nNew\n\nTwo\n');
	});

	it('should save typing elsewhere after an empty line was saved', async () => {
		// Prepare
		const { editor, view, changes } = await mount('One\n\nTwo\n');
		const end = view.state.doc.child(0).nodeSize;
		view.dispatch(view.state.tr.insert(end, emptyBlock()));
		await editor.settle();

		// Act
		type(view, 'Two', '!');
		await editor.settle();

		// Assert
		expect(changes.at(-1)).toBe('One\n\nTwo!\n');
	});

	it('should save a line the / menu turned into a to-do while the line’s first save was on its way', async () => {
		// Prepare: the first save's answer waits until the line is a to-do
		let release = (): void => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		let saves = 0;
		const slow: TMarkdownHost = {
			parse: (text) => host.parse(text),
			serialize: async (edit, original) => {
				saves += 1;
				if (saves === 1) {
					await held;
				}
				return host.serialize(edit, original);
			}
		};
		const page = await openEditor('Notes\n', { host: slow, registry });
		page.caret('Notes');
		page.press('Enter');
		page.type('/todo');
		const first = page.saved();
		await until(() => saves === 1);

		// Act: the empty to-do is saved before its text is typed
		page.pick('todo');
		release();
		await first;
		await page.saved();
		page.type('Return it');

		// Assert
		expect(await page.saved()).toBe('Notes\n\n- [ ] Return it\n');
	});

	it('should give a block’s bytes after text beyond ASCII, whose spans count bytes', async () => {
		// Prepare: Ü takes two bytes and the emoji four, one and two UTF-16 units
		const { editor, view } = await mount('Über 🌱\n\n- Water\n\nLast\n');
		const item = view.state.doc.child(1);

		// Act
		const bytes = editor.bytesOf([item]);
		const lines = editor.linesOf([item]);

		// Assert
		expect(bytes).toBe('- Water');
		expect(lines).toMatchObject({ from: 3, to: 3 });
	});

	it('should take an outside change to a block after text beyond ASCII', async () => {
		// Prepare
		const { editor, view } = await mount('Über 🌱\n\nOne\n\nTwo\n');
		const first = view.nodeDOM(0);

		// Act
		const received = await editor.receive('Über 🌱\n\nOne\n\nTwo, by an agent\n');

		// Assert
		expect(received).toBe('applied');
		expect(lines(view)).toEqual(['Über 🌱', 'One', 'Two, by an agent']);
		expect(view.nodeDOM(0)).toBe(first);
	});

	it('should keep a toggle open when an outside change writes into it', async () => {
		// Prepare
		const page = 'Before\n\n:::toggle Tog\nInside\n:::\n';
		const { editor, view } = await mount(page);
		const at = view.state.doc.child(0).nodeSize;
		view.dispatch(setOpen(view.state.tr, [at], true));

		// Act
		await editor.receive('Before\n\n:::toggle Tog\nInside\n\nMore inside\n:::\n');

		// Assert
		expect(view.state.doc.child(1).textContent).toContain('More inside');
		expect(isOpen(view.state, at)).toBe(true);
	});

	it('should list headings and toggle headings as typed, and count words', async () => {
		// Prepare
		// The text after a frontmatter with `title:`, whose leading level-1 heading is an ordinary heading
		const page = '# Plan\n\nSome words here\n\n:::toggle Details {level=2}\n### Inside\n:::\n';
		const { editor, view } = await mount(page, { hasTitleKey: true });

		// Act
		view.dispatch(view.state.tr.insert(view.state.doc.content.size, heading('Next', 2)));

		// Assert
		expect(editor.outline().map((h) => [h.level, h.text])).toEqual([
			[1, 'Plan'],
			[2, 'Details'],
			[3, 'Inside'],
			[2, 'Next']
		]);
		expect(editor.words()).toBe(7);
	});

	it('should leave out a leading level-1 heading while it is the title, and keep it on a save', async () => {
		// Prepare
		const { editor, view, changes } = await mount('# Plan\n\nBeds\n');

		// Act
		type(view, 'Beds', '!');
		await editor.settle();

		// Assert
		expect(lines(view)).toEqual(['Beds!']);
		expect(editor.outline()).toEqual([]);
		expect(changes).toEqual(['# Plan\n\nBeds!\n']);
	});

	it('should reveal a heading in a closed toggle without moving the caret', async () => {
		// Prepare
		const { editor, view } = await mount('First\n\n:::toggle Tog\n## Hidden\n:::\n');
		const caret = lineEnd(view.state.doc, 'First');
		view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, caret)));
		const hidden = editor.outline().find((h) => h.text === 'Hidden');
		const toggleAt = view.state.doc.child(0).nodeSize;

		// Act
		editor.reveal(hidden?.pos ?? -1);

		// Assert
		expect(isOpen(view.state, toggleAt)).toBe(true);
		expect(view.state.selection.from).toBe(caret);
	});
});

/** A heading block made as the `/` menu makes one */
function heading(text: string, level: number): Node {
	const block = registry.get('heading');
	if (block == null) {
		throw new Error('No heading block');
	}
	return newBlock(block, { level }, Fragment.from(emptyBlock().type.schema.text(text)));
}

function lines(view: EditorView): string[] {
	const texts: string[] = [];
	view.state.doc.forEach((node) => texts.push(node.textContent));
	return texts;
}

async function mount(
	text: string,
	options: { hasTitleKey?: boolean } = {}
): Promise<{ editor: KernelEditorCx; view: EditorView; changes: string[] }> {
	const changes: string[] = [];
	const editor = new KernelEditorCx({
		registry,
		host,
		rememberAs: 'Page.md',
		label: 'Page text',
		plugins: [],
		isReadOnly: () => false,
		hasTitleKey: () => options.hasTitleKey ?? false,
		onChange: (next) => changes.push(next),
		onError: (error) => {
			throw error;
		}
	});
	const root = document.createElement('div');
	document.body.append(root);
	const mounted = editor.mount(root, text);
	await mounted.ready;
	const view = (editor as unknown as { view: EditorView }).view;
	return { editor, view, changes };
}

function lineEnd(doc: Node, line: string): number {
	let at = -1;
	doc.descendants((node, pos) => {
		if (at < 0 && node.type.name === 'line' && node.textContent === line) {
			at = pos + 1 + node.content.size;
		}
		return at < 0;
	});
	return at;
}

function type(view: EditorView, line: string, text: string): void {
	view.dispatch(view.state.tr.insertText(text, lineEnd(view.state.doc, line)));
}

async function until(check: () => boolean): Promise<void> {
	for (let i = 0; i < 50 && !check(); i++) {
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
}
