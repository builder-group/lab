import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator } from '@playwright/test';
import { box, dragRow, expect, rowTitles, sidebar, tableRow, test, type TWorkspace } from '../test';

const ROWS = 1500;

/** Writes a database of `ROWS` rows into the workspace, titled `Row 0001` on, and saves it as a version */
async function writeBigDatabase(workspace: TWorkspace): Promise<void> {
	await workspace.write('Dashboard.md', '```kioku.view@1\ndatabase: Big\n```\n');
	await fs.mkdir(path.join(workspace.root, 'Big'));
	await workspace.write(
		'Big/database.yaml',
		'properties:\n  - name: Note\n    type: text\n  - name: Steps\n    type: number\n  - name: Done\n    type: checkbox\n'
	);
	await Promise.all(
		Array.from({ length: ROWS }, (_, i) => {
			const n = i + 1;
			// Steps peak at row 700, so sorting by them moves it to the top
			const steps = n === 700 ? 99_999 : n * 10;
			return workspace.write(
				`Big/Row ${String(n).padStart(4, '0')}.md`,
				`---\nNote: Entry ${n}\nSteps: ${steps}\nDone: false\n---\n`
			);
		})
	);
	workspace.commit();
}

/** Scrolls the page holding `inside` to its top, its end or a height, the box that scrolls above it */
async function scrollPage(inside: Locator, to: 'top' | 'end' | number): Promise<void> {
	await inside.evaluate(
		(element, top) => {
			let box = element.parentElement;
			while (
				box != null &&
				!(getComputedStyle(box).overflowY === 'auto' && box.scrollHeight > box.clientHeight)
			) {
				box = box.parentElement;
			}
			box?.scrollTo({ top: top ?? box.scrollHeight });
		},
		to === 'top' ? 0 : to === 'end' ? null : to
	);
}

test.describe('big databases', () => {
	test('should open, scroll with the header in view, edit at the end, sort and filter 1,500 rows', async ({
		page,
		workspace
	}) => {
		test.slow();
		await writeBigDatabase(workspace);
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Big', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Big' })).toBeVisible();
		await expect(page.getByLabel(`${ROWS} pages`, { exact: true })).toBeVisible();
		const grid = page.getByRole('grid', { name: 'Pages' });
		await expect(
			grid.locator('[data-row-title]').getByText('Row 0001', { exact: true })
		).toBeVisible();
		// Only the rows near the visible part render
		expect((await rowTitles(page)).length).toBeLessThan(150);

		// The header stays in view, the columns as wide, while the rows scroll under it
		const header = grid.getByRole('columnheader', { name: 'Steps' });
		const name = grid.getByRole('columnheader', { name: 'Name' });
		const top = (await header.boundingBox())?.y ?? Number.NaN;
		const width = (await name.boundingBox())?.width ?? Number.NaN;
		await grid.hover();
		await page.mouse.wheel(0, 2400);
		await expect(
			grid.locator('[data-row-title]').getByText('Row 0001', { exact: true })
		).not.toBeInViewport();
		// Stuck at the top of the page's scrolling area, above the title's old place
		await expect.poll(async () => (await box(header)).y).toBeLessThan(top);
		await expect(header).toBeInViewport();
		await expect
			.poll(async () => {
				const rowsTop = await grid
					.getByRole('row')
					.filter({ hasText: 'Row 0' })
					.first()
					.evaluate((row) => row.getBoundingClientRect().top);
				return rowsTop < (await box(header)).y;
			})
			.toBe(true);
		await expect.poll(async () => (await box(name)).width).toBe(width);

		// The table is as tall as every row, and its end shows the last rows and New page
		const last = page.getByRole('row').filter({ hasText: `Row ${ROWS}` });
		// Rows measured on the way can change the height, so it scrolls until the end stays in view
		await expect(async () => {
			await scrollPage(grid, 'end');
			await expect(last).toBeVisible({ timeout: 1000 });
		}).toPass();
		const newPage = page.getByRole('main').getByRole('button', { name: 'New page', exact: true });
		await expect(newPage).toBeVisible();
		expect((await rowTitles(page)).length).toBeLessThan(150);

		// A cell at the end edits like one at the top, at once and on disk. Rows measured late can still move the end
		// out of the rendered rows, so it scrolls there again until the click lands.
		const done = last.getByRole('checkbox');
		await expect(async () => {
			await scrollPage(grid, 'end');
			await done.click({ timeout: 1000 });
		}).toPass();
		await expect.poll(() => workspace.read(`Big/Row ${ROWS}.md`)).toContain('Done: true');
		await expect(async () => {
			await scrollPage(grid, 'end');
			await expect(done).toHaveAttribute('aria-checked', 'true', { timeout: 1000 });
		}).toPass();

		// Sorting and filtering run in the index, over every row
		await scrollPage(grid, 'top');
		await grid.getByRole('columnheader', { name: 'Steps' }).getByRole('button').click();
		await page.getByRole('dialog').getByRole('button', { name: 'Sort', exact: true }).click();
		await page.getByRole('button', { name: 'Sort descending' }).click();
		await expect.poll(async () => (await rowTitles(page))[0]).toBe('Row 0700');
		// The sort's chip row has "+ Filter", which asks for the property first
		await page
			.getByRole('toolbar', { name: 'Filters and sorts' })
			.getByRole('button', { name: 'Add a filter' })
			.click();
		await page.getByRole('option', { name: 'Note' }).click();
		await page.getByRole('textbox', { name: 'Filter value' }).fill('Entry 1234');
		await expect(page.getByLabel(`1 of ${ROWS} pages`, { exact: true })).toBeVisible();
		await expect.poll(() => rowTitles(page)).toEqual(['Row 1234']);
	});

	test('should add a row at the end of a scrolled table without writing an order', async ({
		page,
		workspace
	}) => {
		test.slow();
		await writeBigDatabase(workspace);
		const definition = await workspace.read('Big/database.yaml');
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Big', exact: true }).click();
		const grid = page.getByRole('grid', { name: 'Pages' });
		const last = page.getByRole('row').filter({ hasText: `Row ${ROWS}` });
		await expect(async () => {
			await scrollPage(grid, 'end');
			await expect(last).toBeVisible({ timeout: 1000 });
		}).toPass();

		await page.getByRole('main').getByRole('button', { name: 'New page', exact: true }).click();
		await page.keyboard.type('Row 1501');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('Big/row-1501.md')).toBe(true);
		expect(await workspace.read('Big/database.yaml')).toBe(definition);
		await scrollPage(grid, 'top');
		await expect.poll(async () => (await rowTitles(page))[0]).toBe('Row 0001');
	});

	test('should drag a row in a scrolled table to where it shows, reading the rows above the window', async ({
		page,
		workspace
	}) => {
		test.slow();
		await writeBigDatabase(workspace);
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Big', exact: true }).click();
		const grid = page.getByRole('grid', { name: 'Pages' });
		const target = tableRow(page, 'Row 0702');
		// Rows measured on the way can move it, so it scrolls until the row stays in view
		await expect(async () => {
			await scrollPage(grid, 700 * 37);
			await target.scrollIntoViewIfNeeded({ timeout: 1000 });
			await expect(tableRow(page, 'Row 0705')).toBeInViewport({ timeout: 1000 });
		}).toPass();

		// The table holds only its window, so the order names every row from the first through the drop, as the rows
		// above it showed, and none jumps to the top
		await dragRow(page, 'Row 0705', 'Row 0702');
		const shown = async (): Promise<string[]> =>
			(await rowTitles(page)).filter((title) => title >= 'Row 0700' && title <= 'Row 0706');
		await expect
			.poll(shown)
			.toEqual([
				'Row 0700',
				'Row 0701',
				'Row 0705',
				'Row 0702',
				'Row 0703',
				'Row 0704',
				'Row 0706'
			]);
		await expect
			.poll(() => workspace.read('Big/database.yaml'))
			.toMatch(/order:\n\s+- Row 0001\n\s+- Row 0002\n[^]*- Row 0701\n\s+- Row 0705\n(?!\s+- )/);
		await scrollPage(grid, 'top');
		await expect
			.poll(async () => (await rowTitles(page)).slice(0, 2))
			.toEqual(['Row 0001', 'Row 0002']);
	});

	test('should keep every row as the sort showed it when a drop removes the sort, also those not read yet', async ({
		page,
		workspace
	}) => {
		test.slow();
		await writeBigDatabase(workspace);
		const schema = await workspace.read('Big/database.yaml');
		const sort = '    sort:\n      - { property: Steps, direction: descending }\n';
		await workspace.write('Big/database.yaml', `${schema}views:\n  - name: All\n${sort}`);
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Big', exact: true }).click();
		const grid = page.getByRole('grid', { name: 'Pages' });
		await expect(tableRow(page, 'Row 1498')).toBeVisible();

		await dragRow(page, 'Row 1498', 'Row 0700');
		const question = page.getByRole('dialog', { name: 'Would you like to remove sorting?' });
		await question.getByRole('button', { name: 'Remove', exact: true }).click();

		await expect
			.poll(async () => (await rowTitles(page)).slice(0, 4))
			.toEqual(['Row 1498', 'Row 0700', 'Row 1500', 'Row 1499']);
		await expect
			.poll(() => workspace.read('Big/database.yaml'))
			.toMatch(/order:\n\s+- Row 1498\n\s+- Row 0700\n[^]*- Row 0002\n\s+- Row 0001\n/);
		// The end moves as the rows near it are read
		await expect
			.poll(async () => {
				await scrollPage(grid, 'end');
				return (await rowTitles(page)).slice(-2);
			})
			.toEqual(['Row 0002', 'Row 0001']);
	});
});
