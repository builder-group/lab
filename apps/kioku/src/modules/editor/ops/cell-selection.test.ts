// @vitest-environment happy-dom
import { TextSelection } from 'prosemirror-state';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../blocks';
import { BlockRegistry } from '../spec/registry';
import { crateHost } from '../testing/crate-host';
import { openEditor, type TTestEditor } from '../testing/test-editor';
import { CellSelection, cellSelectionKey, pasteCells } from './cell-selection';

const host = crateHost();
const registry = new BlockRegistry(BUILT_IN_BLOCKS);

afterAll(() => host.close());

const TABLE = [
	'| Fruit | Color | Count |',
	'| --- | --- | --- |',
	'| Apple | Red | 3 |',
	'| Banana | Yellow | 12 |',
	''
].join('\n');

describe('selected cells', () => {
	it('should select the cells a text selection goes across, and keep one in a single cell as text', async () => {
		// Prepare
		const page = await open(TABLE);

		// Act
		select(page, 'Banana', 'Red');
		const across = page.view.state.selection;
		select(page, 'Banana', 'Banana');

		// Assert
		expect(across).toBeInstanceOf(CellSelection);
		expect((across as CellSelection).area).toMatchObject({ top: 1, bottom: 2, left: 0, right: 1 });
		expect(page.view.state.selection).toBeInstanceOf(TextSelection);
	});

	it('should copy as the lines and tabs spreadsheets read', async () => {
		// Prepare
		const page = await open(TABLE);

		// Act
		select(page, 'Apple', 'Yellow');

		// Assert
		expect((page.view.state.selection as CellSelection).text()).toBe('Apple\tRed\nBanana\tYellow');
	});

	it('should clear every cell on Backspace and keep them selected, also after ⌘Z', async () => {
		// Prepare
		const page = await open(TABLE);
		select(page, 'Apple', 'Yellow');

		// Act
		const isHandled = press(page, 'Backspace');
		const cleared = await page.saved();
		const after = page.view.state.selection;
		page.press('Mod-z');

		// Assert
		expect(isHandled).toBe(true);
		expect(cleared).toContain('|  |  | 3 |\n|  |  | 12 |');
		expect(after).toBeInstanceOf(CellSelection);
		expect(await page.saved()).toBe(TABLE);
		expect(page.view.state.selection).toBeInstanceOf(CellSelection);
	});

	it('should give what is typed to the cell it started in, leaving the others', async () => {
		// Prepare
		const page = await open(TABLE);
		select(page, 'Yellow', 'Apple');

		// Act
		page.type('Green');

		// Assert
		expect(await page.saved()).toBe(TABLE.replace('Yellow', 'Green'));
	});

	it('should format every cell', async () => {
		// Prepare
		const page = await open(TABLE);
		select(page, 'Apple', 'Red');

		// Act
		page.press('Mod-b');

		// Assert
		expect(await page.saved()).toContain('| **Apple** | **Red** | 3 |');
	});

	it('should grow with Shift and the arrows', async () => {
		// Prepare
		const page = await open(TABLE);
		select(page, 'Apple', 'Red');

		// Act
		press(page, 'ArrowDown', true);
		press(page, 'ArrowRight', true);

		// Assert
		expect((page.view.state.selection as CellSelection).area).toMatchObject({
			top: 1,
			bottom: 2,
			left: 0,
			right: 2
		});
	});

	it('should paste copied cells over the ones from the caret on, adding the rows and columns they need', async () => {
		// Prepare
		const page = await open(TABLE);
		select(page, 'Apple', 'Yellow');
		const copied = page.view.state.selection.content().content.firstChild?.firstChild;

		// Act
		page.caret('12');
		const pasted = copied != null ? pasteCells(page.view.state, copied) : null;
		if (pasted != null) {
			page.view.dispatch(pasted);
		}

		// Assert
		expect(await page.saved()).toBe(
			[
				'| Fruit | Color | Count |  |',
				'| --- | --- | --- | --- |',
				'| Apple | Red | 3 |  |',
				'| Banana | Yellow | Apple | Red |',
				'|  |  | Banana | Yellow |',
				''
			].join('\n')
		);
	});
});

function open(text: string): Promise<TTestEditor> {
	return openEditor(text, { host, registry });
}

/** Selects text from the cell reading `from` to the one reading `to`, as a drag in the browser does */
function select(page: TTestEditor, from: string, to: string): void {
	const { doc } = page.view.state;
	const at = (text: string): { start: number; end: number } => {
		let start = -1;
		doc.descendants((node, pos) => {
			if (node.type.name === 'table_cell' && node.textContent === text) {
				start = pos + 1;
			}
		});
		return { start, end: start + text.length };
	};
	page.view.dispatch(
		page.view.state.tr.setSelection(TextSelection.create(doc, at(from).start, at(to).end))
	);
}

function press(page: TTestEditor, key: string, shiftKey = false): boolean {
	return cellSelectionKey(page.view, new KeyboardEvent('keydown', { key, shiftKey }));
}
