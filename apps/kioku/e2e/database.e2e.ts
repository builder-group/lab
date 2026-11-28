import { expect, rowTitles, sidebar, test } from './test';

test.describe('databases', () => {
	test('should show rows, filter by view and sort from a column header', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Reading list' }).click();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		await expect(page.getByLabel('3 pages', { exact: true })).toBeVisible();
		await expect
			.poll(async () => (await rowTitles(page)).sort())
			.toEqual(['Four Thousand Weeks', 'Piranesi', 'The Dispossessed']);

		// The Finished view filters on Status is Done
		await page.getByRole('button', { name: 'Finished' }).click();
		await expect(page.getByLabel('1 of 3 pages', { exact: true })).toBeVisible();
		await expect.poll(() => rowTitles(page)).toEqual(['Piranesi']);

		await page.getByRole('button', { name: 'All books' }).click();
		await expect(page.getByLabel('3 pages', { exact: true })).toBeVisible();
		await page.getByRole('columnheader', { name: 'Rating' }).getByRole('button').click();
		await page.getByRole('button', { name: 'Sort descending' }).click();
		await expect
			.poll(() => rowTitles(page))
			.toEqual(['Piranesi', 'The Dispossessed', 'Four Thousand Weeks']);

		// Empty values sort last either way, like Notion
		await page.getByRole('columnheader', { name: 'Rating' }).getByRole('button').click();
		await page.getByRole('button', { name: 'Sort ascending' }).click();
		await expect
			.poll(() => rowTitles(page))
			.toEqual(['The Dispossessed', 'Piranesi', 'Four Thousand Weeks']);

		// Views are saved in database.yaml, so they are versioned and agents can read them
		await expect
			.poll(() => workspace.read('Reading list/database.yaml'))
			.toMatch(/- name: All books\n\s+sort:\n\s+- property: Rating\n\s+order: ascending/);
	});

	test('should scroll a wide table sideways with the Name column pinned', async ({
		page,
		lifeos
	}) => {
		await page.setViewportSize({ width: 1000, height: 720 });
		await lifeos.open(page);
		await sidebar(page).getByRole('button', { name: 'Projects' }).click();
		const grid = page.getByRole('grid', { name: 'Pages' });
		const name = grid.getByRole('columnheader', { name: 'Name' });
		const stage = grid.getByRole('columnheader', { name: 'Stage' });
		await expect(name).toBeVisible();
		const x = async (locator: typeof name): Promise<number> =>
			(await locator.boundingBox())?.x ?? Number.NaN;
		const [nameBefore, stageBefore] = [await x(name), await x(stage)];

		// The cue scrolls to the columns out of view
		await grid.locator('..').getByRole('button', { name: 'Scroll right' }).click();
		await expect.poll(() => x(stage)).toBeLessThan(stageBefore - 100);
		expect(await x(name)).toBe(nameBefore);
		// At the end the cue leaves, so Add a property can be clicked
		await grid.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
		await expect(grid.locator('..').getByRole('button', { name: 'Scroll right' })).toBeHidden();
		expect(await x(name)).toBe(nameBefore);
		await grid.getByRole('button', { name: 'Add a property' }).click();
		await expect(page.getByRole('textbox', { name: 'New property name' })).toBeVisible();
	});
});
