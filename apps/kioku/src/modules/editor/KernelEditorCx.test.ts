// @vitest-environment happy-dom
import type { Node } from '@milkdown/kit/prose/model';
import { TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from './blocks';
import { KernelEditorCx } from './KernelEditorCx';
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
		editor.receive(page);
		await saved;
		// The outside change's turn, after the save
		await new Promise((resolve) => setTimeout(resolve, 50));

		// Assert
		expect(view.state.doc.child(1).textContent).toBe('Two!');
		expect(editor.currentText()).toBe('One\n\nTwo!\n');
	});
});

async function mount(
	text: string
): Promise<{ editor: KernelEditorCx; view: EditorView; changes: string[] }> {
	const changes: string[] = [];
	const editor = new KernelEditorCx({
		registry,
		host,
		path: 'Page.md',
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
