import type { Node } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import type { DecorationSet } from 'prosemirror-view';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../blocks';
import { nodeType, schema } from '../model/schema';
import { BlockRegistry } from '../spec/registry';
import { decorationsPlugin } from './decorations';

const registry = new BlockRegistry(BUILT_IN_BLOCKS);

describe('decorationsPlugin function', () => {
	it('should count a numbered run from its first item’s number', () => {
		// Prepare
		const doc = page([
			block('text', 'Intro'),
			block('numbered', 'Third', { number: 3 }),
			block('numbered', 'Fourth', { number: 4 }),
			block('text', 'Between'),
			block('numbered', 'First')
		]);

		// Act
		const styles = attrsOf(doc, 'style');

		// Assert
		expect(styles).toEqual([
			['Third', 'counter-reset: kk-number 2'],
			['First', 'counter-reset: kk-number 0']
		]);
	});

	it('should count a run again when a change above it joins it to the run before', () => {
		// Prepare
		const plugin = decorationsPlugin(registry);
		const doc = page([
			block('numbered', 'First'),
			block('text', 'Between'),
			block('numbered', 'Second')
		]);
		let state = EditorState.create({ doc, plugins: [plugin] });
		const between = state.doc.child(0).nodeSize;

		// Act
		const node = state.doc.child(1);
		state = state.apply(
			state.tr.setNodeMarkup(between, undefined, { ...node.attrs, kind: 'numbered' })
		);
		const set = plugin.props.decorations?.call(plugin, state) as DecorationSet;

		// Assert
		const found = set.find() as unknown as Parameters<typeof attrs>[0][];
		const styles = found.filter((d) => attrs(d)['style'] != null);
		expect(styles).toHaveLength(1);
	});

	it('should make a text line holding only a page link a link row, and no other line', () => {
		// Prepare
		const link = nodeType('wiki_link').create({ target: 'Garden plan' });
		const doc = page([
			block('text', [link]),
			block('text', [schema.text('See '), link]),
			block('bullet', [link])
		]);

		// Act
		const rows = decorationsOf(doc).filter((d) => attrs(d)['class'] === 'kioku-link-row');

		// Assert
		expect(rows).toHaveLength(1);
		expect(rows[0]?.from).toBe(1);
	});

	it('should show a source while the caret is in its block only', () => {
		// Prepare
		const math = nodeType('block').create(
			{ kind: 'math' },
			nodeType('code_text').create(null, schema.text('x^2'))
		);
		const doc = page([block('text', 'Intro'), math]);
		const inMath = doc.child(0).nodeSize + 2;

		// Act
		const editing = decorationsOf(doc, inMath).filter((d) => attrs(d)['data-editing'] != null);
		const resting = decorationsOf(doc, 2).filter((d) => attrs(d)['data-editing'] != null);

		// Assert
		expect(editing.map((d) => d.from)).toEqual([doc.child(0).nodeSize]);
		expect(resting).toHaveLength(0);
	});

	it('should keep a source closed while the caret is where a page just opened puts it', () => {
		// Prepare
		const math = nodeType('block').create(
			{ kind: 'math' },
			nodeType('code_text').create(null, schema.text('x^2'))
		);
		const plugin = decorationsPlugin(registry);
		const state = EditorState.create({
			doc: page([math, block('text', 'After')]),
			plugins: [plugin]
		});

		// Act
		const set = plugin.props.decorations?.call(plugin, state) as DecorationSet;

		// Assert
		expect(set.find().filter((d) => attrs(d as never)['data-editing'] != null)).toHaveLength(0);
	});
});

function page(blocks: Node[]): Node {
	return nodeType('doc').create(null, blocks);
}

function block(kind: string, content: string | Node[], data: Record<string, unknown> = {}): Node {
	const inline = typeof content === 'string' ? [schema.text(content)] : content;
	return nodeType('block').create({ kind, data }, nodeType('line').create(null, inline));
}

function decorationsOf(
	doc: Node,
	caret = 2
): { from: number; to: number; type: { attrs?: Record<string, string> } }[] {
	const plugin = decorationsPlugin(registry);
	const state = EditorState.create({ doc, plugins: [plugin] });
	const at = state.apply(state.tr.setSelection(TextSelection.create(state.doc, caret)));
	const set = plugin.props.decorations?.call(plugin, at) as DecorationSet;
	return set.find() as unknown as {
		from: number;
		to: number;
		type: { attrs?: Record<string, string> };
	}[];
}

function attrs(decoration: { type: { attrs?: Record<string, string> } }): Record<string, string> {
	return decoration.type.attrs ?? {};
}

/** The decorated blocks' text and an attribute their decorations set */
function attrsOf(doc: Node, key: string): [string, string][] {
	return decorationsOf(doc).flatMap((d) => {
		const value = attrs(d)[key];
		return value != null
			? [[doc.nodeAt(d.from)?.textContent ?? '', value] as [string, string]]
			: [];
	});
}
