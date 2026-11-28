import { Schema, type Node } from '@milkdown/kit/prose/model';
import { EditorState, type Transaction } from '@milkdown/kit/prose/state';
import { describe, expect, it } from 'vitest';
import {
	blockAround,
	blockRange,
	deleteBlocks,
	moveBlocks,
	replaceBlock,
	shiftBlocks,
	type TBlockRange
} from './block-ops';

// The node names Milkdown's presets use, which is all the block edits rely on
const schema = new Schema({
	nodes: {
		doc: { content: 'block+' },
		paragraph: { group: 'block', content: 'text*' },
		heading: { group: 'block', content: 'text*', attrs: { level: { default: 1 } } },
		bullet_list: { group: 'block', content: 'list_item+' },
		ordered_list: { group: 'block', content: 'list_item+' },
		list_item: {
			content: 'paragraph block*',
			attrs: { listType: { default: 'bullet' }, checked: { default: null } }
		},
		text: {}
	}
});

const p = (text: string): Node =>
	schema.node('paragraph', null, text !== '' ? schema.text(text) : undefined);
const h = (text: string): Node => schema.node('heading', { level: 1 }, schema.text(text));
const li = (text: string): Node => schema.node('list_item', null, [p(text)]);
const ul = (...items: Node[]): Node => schema.node('bullet_list', null, items);
const doc = (...blocks: Node[]): Node => schema.node('doc', null, blocks);

/** Runs an edit on a document and reads the result as an outline, one line per block */
function edit(start: Node, run: (tr: Transaction) => void): string[] {
	const tr = EditorState.create({ doc: start }).tr;
	run(tr);
	return outline(tr.doc);
}

/** The block whose first line reads `text` */
function blockOf(node: Node, text: string): TBlockRange {
	let inside = -1;
	node.descendants((child, pos) => {
		if (inside < 0 && child.isTextblock && child.textContent === text) {
			inside = pos + 1;
		}
		return inside < 0;
	});
	const block = blockAround(node, inside);
	if (block == null) {
		throw new Error(`No block reads ${text}`);
	}
	return blockRange(block);
}

function outline(node: Node, indent = ''): string[] {
	const lines: string[] = [];
	node.forEach((child) => {
		if (child.type.name === 'list_item') {
			lines.push(`${indent}- ${child.textContent}`);
		} else if (child.isTextblock) {
			lines.push(`${indent}${child.type.name} ${child.textContent}`);
		} else {
			lines.push(`${indent}${child.type.name}`, ...outline(child, `${indent}  `));
		}
	});
	return lines;
}

describe('block edits', () => {
	it('should move a paragraph below another', () => {
		const result = edit(doc(p('a'), p('b'), p('c')), (tr) => {
			moveBlocks(tr, blockOf(tr.doc, 'a'), tr.doc.content.size);
		});
		expect(result).toEqual(['paragraph b', 'paragraph c', 'paragraph a']);
	});

	it('should wrap a list item moved out of its list in a list of its own', () => {
		const result = edit(doc(ul(li('x'), li('y')), p('z')), (tr) => {
			moveBlocks(tr, blockOf(tr.doc, 'y'), tr.doc.content.size);
		});
		expect(result).toEqual(['bullet_list', '  - x', 'paragraph z', 'bullet_list', '  - y']);
	});

	it('should split a list around a paragraph dropped between its items', () => {
		const result = edit(doc(ul(li('a'), li('b')), p('c')), (tr) => {
			moveBlocks(tr, blockOf(tr.doc, 'c'), blockOf(tr.doc, 'b').from);
		});
		expect(result).toEqual(['bullet_list', '  - a', 'paragraph c', 'bullet_list', '  - b']);
	});

	it('should join a list moved next to a list of the same kind', () => {
		const result = edit(doc(ul(li('a')), p('b'), ul(li('c'))), (tr) => {
			const list = tr.doc.resolve(blockOf(tr.doc, 'c').from);
			shiftBlocks(tr, { from: list.before(), to: list.after() }, -1);
		});
		expect(result).toEqual(['bullet_list', '  - a', '  - c', 'paragraph b']);
	});

	it('should take a list item turned into a heading out of its list', () => {
		const result = edit(doc(ul(li('a'), li('b'), li('c'))), (tr) => {
			replaceBlock(tr, blockOf(tr.doc, 'b').from, [h('b')]);
		});
		expect(result).toEqual(['bullet_list', '  - a', 'heading b', 'bullet_list', '  - c']);
	});

	it('should join a paragraph turned into a list item with the list above', () => {
		const result = edit(doc(ul(li('a')), p('b')), (tr) => {
			replaceBlock(tr, blockOf(tr.doc, 'b').from, [li('b')]);
		});
		expect(result).toEqual(['bullet_list', '  - a', '  - b']);
	});

	it('should remove a list with its last item, and keep one paragraph on an empty page', () => {
		const withoutList = edit(doc(p('a'), ul(li('b'))), (tr) => {
			deleteBlocks(tr, blockOf(tr.doc, 'b'));
		});
		expect(withoutList).toEqual(['paragraph a']);
		const empty = edit(doc(p('only')), (tr) => {
			deleteBlocks(tr, blockOf(tr.doc, 'only'));
		});
		expect(empty).toEqual(['paragraph ']);
	});
});
