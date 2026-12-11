import type { Node } from 'prosemirror-model';
import { EditorState, type Transaction } from 'prosemirror-state';
import { Mapping } from 'prosemirror-transform';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../blocks';
import { PageSource } from '../model/page-source';
import { markType } from '../model/schema';
import { BlockRegistry } from '../spec/registry';
import { crateHost } from '../testing/crate-host';
import { newBlock } from './blocks';
import {
	addColumn,
	addRow,
	cellRange,
	clearColumn,
	clearRow,
	duplicateColumn,
	duplicateRow,
	removeRow,
	tableKeysPlugin
} from './table';

const host = crateHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);

afterAll(() => host.close());

const PAGE = [
	'Packing',
	'',
	'| Item   | Qty | Note |',
	'| :----- | --: | ---- |',
	'| Tent   |   1 | **big** |',
	'| Stove  |   2 | gas \\| petrol |',
	'',
	'After',
	''
].join('\n');

describe('tables', () => {
	it('should read a table as cells and write an edited cell as only its row', async () => {
		// Prepare
		const page = await open(PAGE);

		// Act
		const edited = page.edit((tr) => typeInCell(tr, 1, 0, ' (2p)'));
		const output = await page.save(edited);

		// Assert
		expect(page.doc.child(1).firstChild?.type.name).toBe('table');
		expect(output.text).toBe(PAGE.replace('| Tent   |', '| Tent (2p)   |'));
		expect(output.changes).toHaveLength(1);
	});

	it('should keep a row’s spacing through a second edit, from the answer’s cell spans', async () => {
		// Prepare
		const page = await open(PAGE);
		await page.save(page.edit((tr) => typeInCell(tr, 2, 0, '!')));

		// Act
		const output = await page.save(page.edit((tr) => typeInCell(tr, 2, 1, '0')));

		// Assert
		expect(output.text).toBe(PAGE.replace('| Stove  |   2 |', '| Stove!  |   20 |'));
	});

	it('should write a bold word and a pipe typed into a cell', async () => {
		// Prepare
		const page = await open(PAGE);

		// Act
		const edited = page.edit((tr) => {
			const range = cellAt(tr.doc, 2, 0);
			tr.insertText(' a|b', range.to);
			tr.addMark(range.to + 1, range.to + 2, markType('strong').create());
		});
		const output = await page.save(edited);

		// Assert
		expect(output.text).toBe(PAGE.replace('| Stove  |', '| Stove **a**\\|b  |'));
	});

	it('should add a row and a column, rewriting only what they touch', async () => {
		// Prepare
		const page = await open(PAGE);

		// Act
		const withRow = page.edit((tr) => {
			addRow(tr, tablePos(tr.doc), 3);
			tr.insertText('Mat', tr.selection.from);
		});
		const rowOutput = await page.save(withRow);
		const withColumn = page.edit((tr) => addColumn(tr, tablePos(tr.doc), 3));
		const columnOutput = await page.save(withColumn);

		// Assert
		expect(rowOutput.text).toBe(
			PAGE.replace('gas \\| petrol |', 'gas \\| petrol |\n| Mat |  |  |')
		);
		// A new column changes every row and the alignments; the text around the table stays
		expect(columnOutput.text).toContain('| Item   | Qty | Note |  |');
		expect(columnOutput.text.endsWith('|\n\nAfter\n')).toBe(true);
	});

	it('should remove a row by its bytes, leaving the rows around it', async () => {
		// Prepare
		const page = await open(PAGE);

		// Act
		const output = await page.save(page.edit((tr) => removeRow(tr, tablePos(tr.doc), 1)));

		// Assert
		expect(output.text).toBe(PAGE.replace('| Tent   |   1 | **big** |\n', ''));
	});

	it('should duplicate a row below it and a column right of it, with its alignment, as Notion’s menus do', async () => {
		// Prepare
		const page = await open(PAGE);

		// Act
		const rowOutput = await page.save(page.edit((tr) => duplicateRow(tr, tablePos(tr.doc), 1)));
		const columnOutput = await page.save(
			page.edit((tr) => duplicateColumn(tr, tablePos(tr.doc), 1))
		);

		// Assert
		expect(rowOutput.text).toBe(
			PAGE.replace(
				'| Tent   |   1 | **big** |\n',
				'| Tent   |   1 | **big** |\n| Tent   |   1 | **big** |\n'
			)
		);
		// The row the first edit made is copied too, and the column keeps its alignment
		expect(columnOutput.text).toContain(
			'| Item   | Qty | Qty | Note |\n| :-- | --: | --: | --- |\n'
		);
		expect(columnOutput.text).toContain('| Stove  |   2 | 2 | gas \\| petrol |\n');
	});

	it('should clear a row’s and a column’s cells, keeping the cells, as Notion’s Clear contents does', async () => {
		// Prepare
		const page = await open(PAGE);

		// Act
		const rowOutput = await page.save(page.edit((tr) => clearRow(tr, tablePos(tr.doc), 1)));
		const columnOutput = await page.save(page.edit((tr) => clearColumn(tr, tablePos(tr.doc), 2)));

		// Assert
		expect(rowOutput.text).toBe(PAGE.replace('| Tent   |   1 | **big** |', '|    |    |  |'));
		expect(columnOutput.text).toContain('| Item   | Qty |  |\n| :----- | --: | ---- |\n');
		expect(columnOutput.text).toContain('| Stove  |   2 |  |\n');
	});

	it('should give a row a cut left short its empty cells back', async () => {
		// Prepare
		const page = await open(PAGE);
		const state = EditorState.create({ doc: page.doc, plugins: tableKeysPlugin() });
		const range = cellAt(state.doc, 2, 2);

		// Act
		const { state: after } = state.applyTransaction(state.tr.delete(range.from - 1, range.to + 1));

		// Assert
		const table = after.doc.nodeAt(tablePos(after.doc));
		expect(table?.child(2).childCount).toBe(3);
		expect(table?.child(2).lastChild?.textContent).toBe('');
	});

	it('should put a row’s cells beyond the table’s columns in its last one', async () => {
		// Prepare
		const page = await open(PAGE);
		const state = EditorState.create({ doc: page.doc, plugins: tableKeysPlugin() });
		const table = state.doc.nodeAt(tablePos(state.doc));
		const align = (table?.attrs['align'] as string[]).slice(0, 2);

		// Act
		const { state: after } = state.applyTransaction(
			state.tr.setNodeMarkup(tablePos(state.doc), undefined, { align })
		);

		// Assert
		const rows = after.doc.nodeAt(tablePos(after.doc))?.children ?? [];
		expect(rows.map((row) => row.children.map((cell) => cell.textContent))).toEqual([
			['Item', 'Qty Note'],
			['Tent', '1 big'],
			['Stove', '2 gas | petrol']
		]);
	});

	it('should edit a table as its source when a row holds more cells than the header', async () => {
		// Prepare
		const text = '| a | b |\n| - | - |\n| 1 | 2 | 3 |\n';

		// Act
		const page = await open(text);

		// Assert
		expect(page.doc.child(0).firstChild?.type.name).toBe('code_text');
	});

	it('should make a new table of empty cells, its rows without padding', async () => {
		// Prepare
		const page = await open('Intro\n');

		// Act
		const output = await page.save(
			page.edit((tr) => tr.insert(tr.doc.content.size, newBlock(registry.require('table'))))
		);

		// Assert
		expect(output.text).toBe(
			['Intro', '', '|  |  |  |', '| --- | --- | --- |', '|  |  |  |', '|  |  |  |', ''].join('\n')
		);
	});
});

/** A page read into the editor's document, edited and saved as the kernel does, the answer placed after each save */
async function open(text: string): Promise<TPage> {
	const source = new PageSource(registry);
	let state = EditorState.create({ doc: source.read(await host.parse(text), text) });
	let original = text;
	const page: TPage = {
		get doc() {
			return state.doc;
		},
		edit: (change) => {
			const tr = state.tr;
			change(tr);
			state = state.apply(tr);
			return state.doc;
		},
		save: async (doc) => {
			const save = source.write(doc);
			const output = await host.serialize(save.edit, original);
			const tr = state.tr;
			const unchanged = source.place(tr, save, output, new Mapping());
			state = state.apply(tr);
			source.settle(state.doc, unchanged);
			original = output.text;
			return output;
		}
	};
	return page;
}

interface TPage {
	readonly doc: Node;
	edit: (change: (tr: Transaction) => void) => Node;
	save: (doc: Node) => Promise<{ text: string; changes: unknown[] }>;
}

function tablePos(doc: Node): number {
	let found: number | null = null;
	doc.descendants((node, pos) => {
		if (found == null && node.type.name === 'table') {
			found = pos;
		}
		return found == null;
	});
	if (found == null) {
		throw new Error('No table');
	}
	return found;
}

function cellAt(doc: Node, row: number, column: number): { from: number; to: number } {
	const pos = tablePos(doc);
	const table = doc.nodeAt(pos);
	const range = table != null ? cellRange(table, pos, row, column) : null;
	if (range == null) {
		throw new Error(`No cell ${String(row)}, ${String(column)}`);
	}
	return range;
}

function typeInCell(tr: Transaction, row: number, column: number, text: string): void {
	tr.insertText(text, cellAt(tr.doc, row, column).to);
}
