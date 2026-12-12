// @vitest-environment happy-dom
import { Schema, type Node } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { codeHighlight, type TTokenSpan } from './highlight';

const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		paragraph: { group: 'block', content: 'text*', toDOM: () => ['p', 0] },
		code_block: {
			group: 'block',
			content: 'text*',
			code: true,
			attrs: { language: { default: 'ts' } },
			toDOM: () => ['pre', ['code', 0]]
		},
		text: {}
	}
});

const views: EditorView[] = [];

afterEach(() => {
	views.splice(0).forEach((view) => view.destroy());
	vi.useRealTimers();
});

/** An editor with a paragraph and a code block, colored by a tokenizer that colors the first word */
function openEditor(tokenize: (code: string) => Promise<TTokenSpan[]>): EditorView {
	const doc = schema.node('doc', null, [
		schema.node('paragraph', null, schema.text('Intro')),
		schema.node('code_block', null, schema.text('const a = 1;'))
	]);
	const view = new EditorView(document.createElement('div'), {
		state: EditorState.create({ doc, plugins: [codeHighlight('code_block', tokenize)] })
	});
	views.push(view);
	return view;
}

function coloredRuns(view: EditorView): number {
	return view.dom.querySelectorAll('code span[style]').length;
}

describe('codeHighlight function', () => {
	it('should color a block when the tokenizer answers', async () => {
		const view = openEditor(async () => [[0, 5, '--shiki-light:#A82D39;--shiki-dark:#F97583']]);
		await vi.waitFor(() => expect(coloredRuns(view)).toBe(1));
		expect(view.dom.querySelector('code span')?.getAttribute('style')).toContain('--shiki-light');
	});

	it('should color a block again when it moves, as the same node', async () => {
		// Prepare
		const tokenize = vi.fn(async () => [[0, 5, '--shiki-light:#A82D39'] as TTokenSpan]);
		const view = openEditor(tokenize);
		await vi.waitFor(() => expect(coloredRuns(view)).toBe(1));

		// Act: move the code block above the paragraph, as dragging it does
		const code = view.state.doc.child(1);
		const at = view.state.doc.child(0).nodeSize;
		view.dispatch(view.state.tr.delete(at, at + code.nodeSize).insert(0, code));

		// Assert
		await vi.waitFor(() => expect(coloredRuns(view)).toBe(1));
		expect(view.state.doc.child(0).type.name).toBe('code_block');
		expect(tokenize).toHaveBeenCalledTimes(1);
	});

	it('should read only the blocks a key changed, not the whole page', async () => {
		// Prepare: a long page of code blocks under a paragraph
		const read = vi.fn((node: Node) =>
			node.type.name === 'code_block' ? { code: node.textContent, language: 'ts', offset: 1 } : null
		);
		const blocks = Array.from({ length: 50 }, (_, i) =>
			schema.node('code_block', null, schema.text(`const a${i} = 1;`))
		);
		const doc = schema.node('doc', null, [
			schema.node('paragraph', null, schema.text('Intro')),
			...blocks
		]);
		const view = new EditorView(document.createElement('div'), {
			state: EditorState.create({
				doc,
				plugins: [codeHighlight({ read }, async () => [[0, 5, '--shiki-light:#A82D39']])]
			})
		});
		views.push(view);
		await vi.waitFor(() => expect(coloredRuns(view)).toBe(50));
		read.mockClear();

		// Act: a key in the paragraph and one in the last block
		view.dispatch(view.state.tr.insertText('!', 2));
		const last = view.state.doc.content.size - 2;
		view.dispatch(view.state.tr.insertText(' ', last));

		// Assert
		expect(read.mock.calls.length).toBeLessThan(5);
		await vi.waitFor(() => expect(coloredRuns(view)).toBe(50));
	});
});
