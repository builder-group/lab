// @vitest-environment happy-dom
import { Schema } from '@milkdown/kit/prose/model';
import { EditorState } from '@milkdown/kit/prose/state';
import { EditorView } from '@milkdown/kit/prose/view';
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

/** An editor with a paragraph and a code block, coloured by a tokenizer that colours the first word */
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

function colouredRuns(view: EditorView): number {
	return view.dom.querySelectorAll('code span[style]').length;
}

describe('codeHighlight function', () => {
	it('should colour a block when the tokenizer answers', async () => {
		const view = openEditor(async () => [[0, 5, '--shiki-light:#A82D39;--shiki-dark:#F97583']]);
		await vi.waitFor(() => expect(colouredRuns(view)).toBe(1));
		expect(view.dom.querySelector('code span')?.getAttribute('style')).toContain('--shiki-light');
	});

	it('should colour a block again when it moves, as the same node', async () => {
		// Prepare
		const tokenize = vi.fn(async () => [[0, 5, '--shiki-light:#A82D39'] as TTokenSpan]);
		const view = openEditor(tokenize);
		await vi.waitFor(() => expect(colouredRuns(view)).toBe(1));

		// Act: move the code block above the paragraph, as dragging it does
		const code = view.state.doc.child(1);
		const at = view.state.doc.child(0).nodeSize;
		view.dispatch(view.state.tr.delete(at, at + code.nodeSize).insert(0, code));

		// Assert
		await vi.waitFor(() => expect(colouredRuns(view)).toBe(1));
		expect(view.state.doc.child(0).type.name).toBe('code_block');
		expect(tokenize).toHaveBeenCalledTimes(1);
	});
});
