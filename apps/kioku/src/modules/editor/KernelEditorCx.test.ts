// @vitest-environment happy-dom
import { undo } from '@milkdown/kit/prose/history';
import type { Node } from '@milkdown/kit/prose/model';
import { TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from './blocks';
import { KernelEditorCx } from './KernelEditorCx';
import { emptyBlock } from './model/read';
import { BlockRegistry } from './spec/registry';
import { isOpen, setOpen } from './state/view-state';
import { fixtureHost } from './testing/fixture-host';

const host = fixtureHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);

afterAll(() => host.flush());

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
});

function lines(view: EditorView): string[] {
	const texts: string[] = [];
	view.state.doc.forEach((node) => texts.push(node.textContent));
	return texts;
}

async function mount(
	text: string
): Promise<{ editor: KernelEditorCx; view: EditorView; changes: string[] }> {
	const changes: string[] = [];
	const editor = new KernelEditorCx({
		registry,
		host,
		rememberAs: 'Page.md',
		label: 'Page text',
		plugins: [],
		isReadOnly: () => false,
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
