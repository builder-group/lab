import type { Locator, Page } from '@playwright/test';
import { clickOnHover, editor, expect, openPage, test } from '../test';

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
