import type { Locator, Page } from '@playwright/test';
import { expect, sidebar, test } from './test';

async function openDatabase(page: Page, name: string): Promise<void> {
	await sidebar(page).getByRole('treeitem', { name, exact: true }).click();
	await expect(page.getByRole('heading', { name })).toBeVisible();
}

/** The table cell of a row's property, found by the column's header */
async function cell(page: Page, title: string, column: string): Promise<Locator> {
	await expect(page.getByRole('columnheader', { name: column })).toBeVisible();
	const headers = (await page.getByRole('columnheader').allInnerTexts()).map((t) => t.trim());
	return page
		.getByRole('row')
		.filter({ hasText: title })
		.locator('td')
		.nth(headers.indexOf(column));
}

/** Selects a cell without editing it: a click edits, and Escape leaves the cell selected */
async function selectCell(page: Page, title: string, column: string): Promise<void> {
	await (await cell(page, title, column)).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('grid', { name: 'Pages' })).toBeFocused();
}

test.describe('table cells', () => {
	test('should end a long option in an ellipsis, showing it from its start', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'Reading list/Piranesi.md',
			'---\nStatus: A status far longer than its column is wide\nAuthor: Susanna Clarke\nRating: 5\n---\n'
		);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const chip = (await cell(page, 'Piranesi', 'Status')).locator('[data-slot="badge"]');
		const label = chip.locator('span').last();
		await expect(label).toHaveText('A status far longer than its column is wide');
		const [chipBox, labelBox, style] = await Promise.all([
			chip.boundingBox(),
			label.boundingBox(),
			label.evaluate((el) => ({
				overflow: getComputedStyle(el).textOverflow,
				isCut: el.scrollWidth > el.clientWidth
			}))
		]);
		expect(style).toEqual({ overflow: 'ellipsis', isCut: true });
		expect(labelBox?.x ?? 0).toBeGreaterThan(chipBox?.x ?? 0);
	});

	test('should clear a cell and a range with Backspace and Delete, and bring them back with ⌘Z', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		await selectCell(page, 'Ada Example', 'Organization');
		await page.keyboard.press('Backspace');
		await expect.poll(() => playground.read('People/Ada Example.md')).not.toContain('Organization');
		await expect(await cell(page, 'Ada Example', 'Organization')).toHaveText('');
		await page.keyboard.press('Meta+z');
		await expect
			.poll(() => playground.read('People/Ada Example.md'))
			.toContain('Organization: Example Labs');
		// A cell acts on the value it shows, so the next step waits for the table to show the value back
		await expect(await cell(page, 'Ada Example', 'Organization')).toHaveText('Example Labs');

		// Shift+→ spans Organization and Tags, and Delete clears both as one step
		await selectCell(page, 'Ada Example', 'Organization');
		await page.keyboard.press('Shift+ArrowRight');
		await page.keyboard.press('Delete');
		await expect
			.poll(() => playground.read('People/Ada Example.md'))
			.toBe('---\nEmail: ada@example.com\nPhone: "+1 555 0100"\n---\n');
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.read('People/Ada Example.md')).toContain('Mentor');
		await expect.poll(() => playground.read('People/Ada Example.md')).toContain('Example Labs');
	});

	test('should copy cells as tab-separated text and paste them into other cells, typed', async ({
		page,
		playground
	}) => {
		await page.addInitScript(() => {
			const copied: string[] = [];
			Object.assign(window, { copied });
			Object.defineProperty(navigator, 'clipboard', {
				value: {
					writeText: (text: string) => Promise.resolve(void copied.push(text)),
					write: async (items: ClipboardItem[]) => {
						for (const item of items) {
							copied.push(await (await item.getType('text/plain')).text());
						}
					}
				}
			});
		});
		const copied = (): Promise<string[]> =>
			page.evaluate(() => (window as unknown as { copied: string[] }).copied);
		await playground.open(page);
		await openDatabase(page, 'People');

		// A range of two rows by two columns, by Shift+click
		await selectCell(page, 'Ada Example', 'Organization');
		await (await cell(page, 'Bo Sample', 'Tags')).click({ modifiers: ['Shift'] });
		await page.keyboard.press('Meta+c');
		await expect.poll(copied).toHaveLength(1);
		const [tsv = ''] = await copied();
		expect(tsv.split('\n')[0]).toBe('Example Labs\tMentor');

		// Spreadsheet rows pasted from Cleo's Organization on: text as text, options matched by name
		await selectCell(page, 'Cleo Writer', 'Organization');
		await page.getByRole('grid', { name: 'Pages' }).evaluate((grid) => {
			const data = new DataTransfer();
			data.setData('text/plain', 'Quill Press\tmentor, Friend\r\n');
			grid.dispatchEvent(
				new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
			);
		});
		await expect
			.poll(() => playground.read('People/Cleo Writer.md'))
			.toContain('Organization: Quill Press');
		await expect
			.poll(() => playground.read('People/Cleo Writer.md'))
			.toMatch(/Mentor[\s\S]*Friend/);
	});

	test('should fill the cells below from the selected cell’s handle, and take the fill back with one ⌘Z', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		await selectCell(page, 'Ada Example', 'Organization');
		const handle = page.locator('[data-fill-handle]');
		await expect(handle).toHaveCount(1);

		// Dragged down over two rows, as Notion's handle is, the cells it passed take the value
		const from = await handle.boundingBox();
		const to = await (await cell(page, 'Cleo Writer', 'Organization')).boundingBox();
		await page.mouse.move((from?.x ?? 0) + 4, (from?.y ?? 0) + 4);
		await page.mouse.down();
		await page.mouse.move((to?.x ?? 0) + 20, (to?.y ?? 0) + 16, { steps: 6 });
		await page.mouse.up();
		await expect
			.poll(() => playground.read('People/Bo Sample.md'))
			.toContain('Organization: Example Labs');
		await expect
			.poll(() => playground.read('People/Cleo Writer.md'))
			.toContain('Organization: Example Labs');

		// One step back restores both
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.read('People/Bo Sample.md')).not.toContain('Organization');
		await expect
			.poll(() => playground.read('People/Cleo Writer.md'))
			.toContain('Organization: Imaginary Press');
	});

	test('should turn a range into selected rows with Escape, set a property on them and move them to Trash', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		await selectCell(page, 'Ada Example', 'Organization');
		await page.keyboard.press('Shift+ArrowDown');
		await page.keyboard.press('Escape');
		const bar = page.getByRole('toolbar', { name: 'Selected pages' });
		await expect(bar).toContainText('2 selected');

		// Set property searches its properties, one line each
		await bar.getByRole('button', { name: 'Set property' }).click();
		await page.getByRole('textbox', { name: 'Search…' }).fill('organ');
		await expect(page.getByRole('option')).toHaveText([/Organization/]);
		await page.getByRole('option', { name: 'Organization' }).click();
		await page.keyboard.type('Acme');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => playground.read('People/Ada Example.md'))
			.toContain('Organization: Acme');
		await expect.poll(() => playground.read('People/Bo Sample.md')).toContain('Organization: Acme');

		await bar.getByRole('button', { name: 'Move to Trash' }).click();
		await expect.poll(() => playground.exists('People/Ada Example.md')).toBe(false);
		await expect.poll(() => playground.exists('People/Bo Sample.md')).toBe(false);
		await expect(bar).toBeHidden();
		// Both come back as one step
		await page.getByRole('grid', { name: 'Pages' }).focus();
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.exists('People/Ada Example.md')).toBe(true);
		await expect.poll(() => playground.exists('People/Bo Sample.md')).toBe(true);
	});

	test('should tick rows from the checkbox left of a hovered row, Shift ticking a run, as Notion does', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		const [first, second, third] = ['Ada Example', 'Bo Sample', 'Cleo Writer'];
		await expect(page.getByRole('row').locator('[data-row-title]')).toHaveText([
			first,
			second,
			third
		]);
		const box = (title: string): Locator =>
			page.getByRole('checkbox', { name: `Select ${title}`, exact: true });

		// A row's box shows while it is hovered
		await expect(box(first)).toHaveCount(0);
		await page.getByRole('row').filter({ hasText: first }).hover();
		await box(first).click();
		const bar = page.getByRole('toolbar', { name: 'Selected pages' });
		await expect(bar).toContainText('1 selected');
		await expect(box(first)).toBeChecked();
		await expect(page.getByRole('checkbox', { name: 'Select all' })).toHaveAttribute(
			'aria-checked',
			'mixed'
		);
		// While some are ticked every row shows its box, and Shift ticks the rows between
		await box(third).click({ modifiers: ['Shift'] });
		await expect(bar).toContainText('3 selected');
		await expect(box(second)).toBeChecked();
		// The header's box lets go of them
		await page.getByRole('checkbox', { name: 'Select all' }).click();
		await expect(bar).toBeHidden();

		// A Shift-click across cells spans a range without the browser's text selection
		await (await cell(page, first, 'Organization')).click();
		await page.keyboard.press('Escape');
		await (await cell(page, third, 'Organization')).click({ modifiers: ['Shift'] });
		expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');
	});

	test('should keep what was typed when Escape leaves a cell or a peek’s field, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');

		// A cell, its text selected as it opens: Escape ends editing with the text kept, back on the cell, and ⌘Z takes it back
		await (await cell(page, 'Piranesi', 'Author')).click();
		await page.keyboard.press('ArrowRight');
		await page.keyboard.type(' zz');
		await page.keyboard.press('Escape');
		await expect
			.poll(() => workspace.read('Reading list/Piranesi.md'))
			.toContain('Author: Susanna Clarke zz\n');
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeFocused();
		await page.keyboard.press('Meta+z');
		await expect
			.poll(() => workspace.read('Reading list/Piranesi.md'))
			.toContain('Author: Susanna Clarke\n');

		// A property in the side peek: Escape keeps the text and leaves the peek open
		const row = page.getByRole('row').filter({ hasText: 'Four Thousand Weeks' });
		await row.hover();
		await row.getByRole('button', { name: 'Open', exact: true }).click();
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await peek.locator('[data-property="Author"]').click();
		await page.keyboard.press('ArrowRight');
		await page.keyboard.type(' zz');
		await page.keyboard.press('Escape');
		await expect
			.poll(() => workspace.read('Reading list/Four Thousand Weeks.md'))
			.toContain('Author: Oliver Burkeman zz\n');
		await expect(peek).toBeVisible();
	});
});
