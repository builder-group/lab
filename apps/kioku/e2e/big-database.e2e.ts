import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator } from '@playwright/test';
import { expect, rowTitles, sidebar, test, type TWorkspace } from './test';

const ROWS = 1500;

/** Writes a database of `ROWS` rows into the workspace, titled `Row 0001` on, and saves it as a version */
async function writeBigDatabase(workspace: TWorkspace): Promise<void> {
	await workspace.write('Dashboard.md', '```kioku-view\ndatabase: Big\n```\n');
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

/** Scrolls the page holding `inside` to its top or its end, the box that scrolls above it */
async function scrollPage(inside: Locator, to: 'top' | 'end'): Promise<void> {
	await inside.evaluate((element, end) => {
		let box = element.parentElement;
		while (
			box != null &&
			!(getComputedStyle(box).overflowY === 'auto' && box.scrollHeight > box.clientHeight)
		) {
			box = box.parentElement;
		}
		box?.scrollTo({ top: end ? box.scrollHeight : 0 });
	}, to === 'end');
}

test.describe('big databases', () => {
	test('should open, scroll to the end, edit, sort and filter 1,500 rows', async ({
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
		await expect(grid.getByRole('button', { name: 'Row 0001' })).toBeVisible();
		// Only the rows near the visible part render
		expect((await rowTitles(page)).length).toBeLessThan(150);

		// The table is as tall as every row, and its end shows the last rows and New page
		const last = page.getByRole('row').filter({ hasText: `Row ${ROWS}` });
		// Rows measured on the way can change the height, so it scrolls until the end stays in view
		await expect(async () => {
			await scrollPage(grid, 'end');
			await expect(last).toBeVisible({ timeout: 1000 });
		}).toPass();
		await expect(page.getByRole('textbox', { name: 'New page' })).toBeVisible();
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

	test('should keep the header in view and the columns as wide while the rows scroll', async ({
		page,
		workspace
	}) => {
		test.slow();
		await writeBigDatabase(workspace);
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Big', exact: true }).click();
		const grid = page.getByRole('grid', { name: 'Pages' });
		await expect(grid.getByRole('button', { name: 'Row 0001' })).toBeVisible();
		const header = grid.getByRole('columnheader', { name: 'Steps' });
		const name = grid.getByRole('columnheader', { name: 'Name' });
		const top = (await header.boundingBox())?.y ?? Number.NaN;
		const width = (await name.boundingBox())?.width ?? Number.NaN;

		await grid.hover();
		await page.mouse.wheel(0, 2400);
		await expect(grid.getByRole('button', { name: 'Row 0001' })).not.toBeInViewport();
		// Stuck at the top of the page's scrolling area, above the title's old place
		const stuck = (await header.boundingBox())?.y ?? Number.NaN;
		expect(stuck).toBeLessThan(top);
		await expect(header).toBeInViewport();
		const rowsTop = await grid
			.getByRole('row')
			.filter({ hasText: 'Row 0' })
			.first()
			.evaluate((row) => row.getBoundingClientRect().top);
		expect(rowsTop).toBeLessThan(stuck);
		expect((await name.boundingBox())?.width).toBe(width);
	});

	test('should show the first rows of a big view in a page, with Load more', async ({
		page,
		workspace
	}) => {
		test.slow();
		await writeBigDatabase(workspace);
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Dashboard', exact: true }).click();
		const view = page.getByRole('region', { name: 'Big · All' });
		await expect(view.getByRole('button', { name: 'Row 0001' })).toBeVisible();
		// Notion's load limit: 10 rows, then as many more for each Load more
		expect(await view.locator('[data-row-title]').count()).toBe(10);
		await view.getByRole('button', { name: 'Load more' }).click();
		await expect(async () => {
			await scrollPage(view, 'end');
			await expect(view.getByRole('button', { name: 'Row 0020' })).toBeVisible({ timeout: 1000 });
		}).toPass();
		await expect(view.getByRole('button', { name: 'Row 0021' })).toHaveCount(0);
	});
});
