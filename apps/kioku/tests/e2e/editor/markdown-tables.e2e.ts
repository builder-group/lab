import type { Locator, Page } from '@playwright/test';
import { box, clickOnHover, editor, expect, openPage, test, type TBox } from '../test';

const PAGE = [
	'Packing',
	'',
	'| Item   | Qty |',
	'| :----- | --: |',
	'| Tent   |   1 |',
	'| Stove  |   2 |',
	'',
	'After',
	''
].join('\n');

function cell(page: Page, text: string): Locator {
	return editor(page).locator('td', { hasText: text });
}

test.describe('markdown tables', () => {
	test('should type in cells, Tab across them and save only the edited row @smoke', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Trip', PAGE);
		await cell(page, 'Tent').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' (2p)');
		await page.keyboard.press('Tab');
		await page.keyboard.type('0');
		await expect
			.poll(() => workspace.read('Trip.md'))
			.toBe(PAGE.replace('| Tent   |   1 |', '| Tent (2p)   |   10 |'));

		// Shift+Tab goes back, and Backspace at a cell's start leaves the cells as they are
		await page.keyboard.press('Shift+Tab');
		await page.keyboard.press('Home');
		await page.keyboard.press('Backspace');
		await page.keyboard.type('Big ');
		await expect
			.poll(() => workspace.read('Trip.md'))
			.toBe(PAGE.replace('| Tent   |   1 |', '| Big Tent (2p)   |   10 |'));
	});

	test('should select the cell’s text with ⌘A, then the whole table and then the page, from an empty cell too', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Trip', PAGE);
		await cell(page, 'Stove').click();

		await page.keyboard.press('Meta+a');
		expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('Stove');
		const selected = editor(page).locator('.kioku-block-selected');
		await page.keyboard.press('Meta+a');
		await expect(selected).toHaveCount(1);
		await expect(selected).toContainText('Stove');
		await page.keyboard.press('Meta+a');
		// Packing, the table and After
		await expect(selected).toHaveCount(3);

		// A cell without text goes on to the table at once
		await cell(page, 'Tent').click();
		await page.keyboard.press('Meta+a');
		await page.keyboard.press('Backspace');
		await expect(cell(page, 'Tent')).toHaveCount(0);
		await page.keyboard.press('Meta+a');
		await expect(selected).toHaveCount(1);
		await expect(selected).toContainText('Stove');
		await page.keyboard.press('Meta+a');
		await expect(selected).toHaveCount(3);
	});

	test('should ring the cell being edited while the page has the keys, as Notion does', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Trip', PAGE);
		const ring = (text: string) =>
			cell(page, text).evaluate((element) => getComputedStyle(element).boxShadow);
		await expect.poll(() => ring('Tent')).toBe('none');
		await cell(page, 'Tent').click();
		await expect.poll(() => ring('Tent')).toContain('inset');
		await expect.poll(() => ring('Stove')).toBe('none');
		// The ring follows the caret, and goes with the focus
		await page.keyboard.press('ArrowDown');
		await expect.poll(() => ring('Stove')).toContain('inset');
		await expect.poll(() => ring('Tent')).toBe('none');
		await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		await expect.poll(() => ring('Stove')).toBe('none');
	});

	test('should select whole cells by dragging across them, in one box without the text bar, and copy, clear and paste them', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Trip', PAGE);
		const dragTo = async (from: Locator, to: Locator): Promise<void> => {
			await from.hover();
			await page.mouse.down();
			await to.hover();
			await page.mouse.up();
		};
		const selected = editor(page).locator('td.kk-cell-selected');
		await dragTo(cell(page, 'Tent'), cell(page, '2'));
		await expect(selected).toHaveText(['Tent', '1', 'Stove', '2']);
		// The ring is the box's, each cell drawing only the edges it has of it
		const edges = await selected.evaluateAll((cells) =>
			cells.map((element) => element.getAttribute('data-edges'))
		);
		expect(edges).toEqual(['top left', 'top right', 'bottom left', 'bottom right']);
		await expect(page.locator('[data-selection-toolbar]')).toHaveCount(0);

		await page.keyboard.press('ControlOrMeta+c');
		await page.keyboard.press('Backspace');
		await expect.poll(() => workspace.read('Trip.md')).not.toMatch(/Tent|Stove/);
		await expect(selected).toHaveCount(4);
		await page.keyboard.press('ControlOrMeta+v');
		await expect.poll(() => workspace.read('Trip.md')).toMatch(/Tent.*1.*\n.*Stove.*2/);

		// Inside one cell a drag selects its text, as before
		const box = await cell(page, 'Stove').boundingBox();
		await page.mouse.move((box?.x ?? 0) + 10, (box?.y ?? 0) + 17);
		await page.mouse.down();
		await page.mouse.move((box?.x ?? 0) + 40, (box?.y ?? 0) + 17, { steps: 4 });
		await page.mouse.up();
		await expect(selected).toHaveCount(0);
		await expect(page.locator('[data-selection-toolbar]')).toBeVisible();
	});

	test('should add a row with Enter in the last row and with the + below the table', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Trip', PAGE);
		await cell(page, 'Stove').click();
		await page.keyboard.press('Enter');
		await page.keyboard.type('Mat');
		await expect
			.poll(() => workspace.read('Trip.md'))
			.toBe(PAGE.replace('| Stove  |   2 |', '| Stove  |   2 |\n| Mat |  |'));

		// ArrowUp goes to the cell above in the same column
		await page.keyboard.press('ArrowUp');
		await page.keyboard.type('s');
		await expect.poll(() => workspace.read('Trip.md')).toContain('| Stoves  |   2 |');

		await clickOnHover(cell(page, 'Mat'), page.getByRole('button', { name: 'Add a row' }));
		await page.keyboard.type('Rope');
		await expect.poll(() => workspace.read('Trip.md')).toContain('| Mat |  |\n| Rope |  |\n');
	});

	test('should add and remove columns and rows from the hover handles', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Trip', PAGE);
		await clickOnHover(cell(page, 'Tent'), page.getByRole('button', { name: 'Row actions' }));
		await page.getByRole('menuitem', { name: 'Delete' }).click();
		await expect.poll(() => workspace.read('Trip.md')).toBe(PAGE.replace('| Tent   |   1 |\n', ''));

		await clickOnHover(cell(page, 'Qty'), page.getByRole('button', { name: 'Column actions' }));
		await page.getByRole('menuitem', { name: 'Insert right' }).click();
		await page.keyboard.type('Bag');
		await expect.poll(() => workspace.read('Trip.md')).toContain('| Item   | Qty | Bag |');

		await clickOnHover(cell(page, 'Item'), page.getByRole('button', { name: 'Column actions' }));
		await page.getByRole('menuitemradio', { name: 'Align center' }).click();
		await expect.poll(() => workspace.read('Trip.md')).toContain('| :-: | --: | --- |');
		await expect(cell(page, 'Stove')).toHaveCSS('text-align', 'center');
	});

	test('should show a column’s and a row’s handle as a dash on the table’s line, and as a handle under the pointer, as Notion does', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Trip', PAGE);
		const table = await box(editor(page).locator('table'));
		for (const [name, isOnLine] of [
			['Column actions', (grip: TBox) => grip.y + grip.height / 2 - table.y],
			['Row actions', (grip: TBox) => grip.x + grip.width / 2 - table.x]
		] as const) {
			const grip = page.getByRole('button', { name });
			await cell(page, 'Tent').hover();
			await expect(grip).toBeVisible();
			await expect(grip.locator('svg')).toBeHidden();
			expect(Math.abs(isOnLine(await box(grip)))).toBeLessThanOrEqual(1);
			await grip.hover();
			await expect(grip.locator('svg')).toBeVisible();
		}
	});

	test('should duplicate and clear a row and a column from their menus, and add a column beside the table, as Notion does', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Trip', PAGE);
		const rowMenu = page.getByRole('menu', { name: 'Row actions' });
		// The + that adds a column sits against the table's right edge, not the column's
		const table = await editor(page).locator('table').boundingBox();
		await cell(page, 'Tent').hover();
		const add = await page.getByRole('button', { name: 'Add a column' }).boundingBox();
		expect((add?.x ?? Infinity) - ((table?.x ?? 0) + (table?.width ?? 0))).toBeLessThan(12);

		await clickOnHover(cell(page, 'Tent'), page.getByRole('button', { name: 'Row actions' }));
		await expect(rowMenu.getByRole('menuitem')).toHaveText([
			'Insert above',
			'Insert below',
			'Duplicate',
			'Clear contents',
			'Delete'
		]);
		await rowMenu.getByRole('menuitem', { name: 'Duplicate' }).click();
		await expect
			.poll(() => workspace.read('Trip.md'))
			.toBe(PAGE.replace('| Tent   |   1 |\n', '| Tent   |   1 |\n| Tent   |   1 |\n'));

		await clickOnHover(cell(page, 'Stove'), page.getByRole('button', { name: 'Row actions' }));
		await rowMenu.getByRole('menuitem', { name: 'Clear contents' }).click();
		await expect.poll(() => workspace.read('Trip.md')).not.toContain('Stove');

		await clickOnHover(cell(page, 'Qty'), page.getByRole('button', { name: 'Column actions' }));
		await page.getByRole('menuitem', { name: 'Duplicate' }).click();
		await expect.poll(() => workspace.read('Trip.md')).toContain('| Item   | Qty | Qty |');
		await clickOnHover(cell(page, 'Item'), page.getByRole('button', { name: 'Column actions' }));
		await page.getByRole('menuitem', { name: 'Clear contents' }).click();
		await expect.poll(() => workspace.read('Trip.md')).not.toContain('Tent');
	});

	test('should turn a table into a database of its rows with a view in its place, as Notion does, and undo it as one step', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Trip', PAGE);
		await clickOnHover(
			cell(page, 'Tent'),
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		await page.getByRole('option', { name: 'Turn into database' }).click();
		await expect
			.poll(() => workspace.read('Trip.md'))
			.toBe(
				PAGE.replace(
					/\| Item[^]*\| Stove {2}\| {3}2 \|\n/,
					'```kioku.view@1\ndatabase: Trip/untitled\n```\n'
				)
			);
		// The first column is the rows' Name and the others text properties, the rows in the table's order
		expect(await workspace.read('Trip/untitled/tent.md')).toBe('---\ntitle: Tent\nQty: "1"\n---\n');
		expect(await workspace.read('Trip/untitled/database.yaml')).toContain(
			'properties:\n  - name: Qty\n    type: text\n'
		);
		await expect(editor(page).getByText('Stove')).toBeVisible();
		await expect(
			page.getByRole('dialog').filter({ hasText: 'Turned into a database' })
		).toBeVisible();

		await page.keyboard.press('Meta+z');
		await expect(cell(page, 'Tent')).toBeVisible();
		await expect.poll(() => workspace.read('Trip.md')).not.toContain('kioku.view');
		expect(await workspace.read('Trip.md')).toMatch(/\| Tent +\| +1 \|/);
		await expect.poll(() => workspace.exists('Trip/untitled')).toBe(false);
	});

	test('should format text in a cell and keep the other rows’ bytes', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Trip', PAGE);
		await cell(page, 'Stove').dblclick();
		await page.keyboard.press('Meta+b');
		await expect
			.poll(() => workspace.read('Trip.md'))
			.toBe(PAGE.replace('| Stove  |', '| **Stove**  |'));
		await expect(cell(page, 'Stove').locator('strong')).toHaveText('Stove');
		// The toolbar closes once the selection does
		await page.keyboard.press('ArrowRight');

		await cell(page, 'Tent').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' a|b');
		await expect.poll(() => workspace.read('Trip.md')).toContain('| Tent a\\|b   |   1 |');
	});

	test('should break a cell’s line with Shift+Enter and keep a break as the file wrote it', async ({
		page,
		workspace
	}) => {
		const text = PAGE.replace('| Tent   |   1 |', '| Tent<BR/>poles   |   1 |');
		await openPage(page, workspace, 'Trip', text);
		await expect(cell(page, 'Tent').locator('br')).toHaveCount(1);

		// Another cell of its row is edited, and the break stays as written
		await cell(page, '1').click();
		await page.keyboard.press('End');
		await page.keyboard.type('0');
		await expect.poll(() => workspace.read('Trip.md')).toBe(text.replace('|   1 |', '|   10 |'));

		await cell(page, 'Stove').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Shift+Enter');
		await page.keyboard.type('gas');
		await expect
			.poll(() => workspace.read('Trip.md'))
			.toBe(text.replace('|   1 |', '|   10 |').replace('| Stove  |', '| Stove<br>gas  |'));
		// The cell shows both lines
		await expect(cell(page, 'Stovegas').locator('br')).toHaveCount(1);
		const lineHeight = (await cell(page, 'Item').boundingBox())?.height ?? 0;
		expect((await cell(page, 'Stovegas').boundingBox())?.height).toBeGreaterThan(lineHeight * 1.5);
	});

	test('should edit a table as its source when a row holds more cells than the header', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Trip', 'Intro\n\n| a | b |\n| - | - |\n| 1 | 2 | 3 |\n');
		await expect(editor(page).getByText('Edited as Markdown')).toBeVisible();
		await expect(editor(page).locator('.kk-table-frame')).toHaveCount(0);
	});

	test('should insert a table from the / menu and type into its header', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Trip', 'Intro\n');
		await editor(page).getByText('Intro').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/table');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Name');
		await page.keyboard.press('Tab');
		await page.keyboard.type('Count');
		await expect
			.poll(() => workspace.read('Trip.md'))
			.toBe(
				[
					'Intro',
					'',
					'| Name | Count |  |',
					'| --- | --- | --- |',
					'|  |  |  |',
					'|  |  |  |',
					''
				].join('\n')
			);
	});
});
