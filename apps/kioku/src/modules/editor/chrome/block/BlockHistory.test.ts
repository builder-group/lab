// @vitest-environment happy-dom
import type { Node } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { toasts } from '@/components';
import { BUILT_IN_BLOCKS } from '../../blocks';
import { KernelEditorCx } from '../../KernelEditorCx';
import type { TPageChange } from '../../spec/host';
import { BlockRegistry } from '../../spec/registry';
import { crateHost } from '../../testing/crate-host';
import { BlockHistory } from './BlockHistory';

const host = crateHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);

afterAll(() => host.close());

describe('BlockHistory class', () => {
	it('should hold ⌘Z pressed while Rust writes a change, then take back that change', async () => {
		// Prepare: a step of typing, then a change on its way
		const { editor, view, history } = await mount('One\n');
		type(view, 'One', '!');
		await editor.settle();
		let write = (): void => undefined;
		const written = new Promise<void>((resolve) => {
			write = resolve;
		});
		const taking = history.takeFrom(
			async () => {
				await written;
				return change('One!\n\nTwo\n');
			},
			() => ({ what: 'the change' })
		);

		// Act
		const isHeld = history.holdKey(undoKey());
		write();
		await taking;
		await editor.settle();

		// Assert: the change came and went; the typing before it stays
		expect(isHeld).toBe(true);
		expect(editor.currentText()).toBe('One!\n');
		expect(history.holdKey(undoKey())).toBe(false);
	});

	it('should read the page again and say what was done without Undo for a change the editor didn’t take', async () => {
		// Prepare
		const onDisk = 'One\n\nMoved here\n';
		const { editor, history } = await mount('One\n', {
			readText: () => Promise.resolve(onDisk),
			receiveStep: () => Promise.resolve(false)
		});
		const add = vi.spyOn(toasts, 'add');

		// Act
		await history.takeFrom(
			() => Promise.resolve(change(onDisk)),
			() => ({ title: 'Moved to Garden plan', what: 'the move' })
		);
		await editor.settle();

		// Assert
		expect(editor.currentText()).toBe(onDisk);
		expect(add).toHaveBeenCalledWith({ title: 'Moved to Garden plan', type: 'success' });
		add.mockRestore();
	});
});

function change(text: string): TPageChange {
	return { text, elsewhere: { undo: () => Promise.resolve(), redo: () => Promise.resolve() } };
}

/** ⌘Z on a Mac, Ctrl+Z elsewhere */
function undoKey(): KeyboardEvent {
	return new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', metaKey: true, ctrlKey: true });
}

async function mount(
	text: string,
	options: {
		readText?: () => Promise<string | null>;
		receiveStep?: () => Promise<boolean>;
	} = {}
): Promise<{ editor: KernelEditorCx; view: EditorView; history: BlockHistory }> {
	const editor = new KernelEditorCx({
		registry,
		host,
		rememberAs: 'Page.md',
		label: 'Page text',
		plugins: [],
		isReadOnly: () => false,
		hasTitleKey: () => false,
		onChange: () => undefined,
		readText: options.readText,
		onSaveRefused: (error) => {
			throw error;
		},
		onError: (error) => {
			throw error;
		}
	});
	const root = document.createElement('div');
	document.body.append(root);
	editor.mount(root, text);
	await editor.ready();
	const view = (editor as unknown as { view: EditorView }).view;
	const history = new BlockHistory(
		{ view, frame: null },
		{
			receiveStep: options.receiveStep ?? ((next, step) => editor.receiveStep(next, step)),
			tieTo: (next) => editor.tieTo(next),
			reload: () => editor.reload()
		}
	);
	return { editor, view, history };
}

function type(view: EditorView, line: string, text: string): void {
	view.dispatch(view.state.tr.insertText(text, lineEnd(view.state.doc, line)));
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
