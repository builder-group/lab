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
		await page.getByRole('menuitem', { name: 'Sort descending' }).click();
		await expect
			.poll(() => rowTitles(page))
			.toEqual(['Piranesi', 'The Dispossessed', 'Four Thousand Weeks']);

		// Empty values sort last either way, like Notion
		await page.getByRole('columnheader', { name: 'Rating' }).getByRole('button').click();
		await page.getByRole('menuitem', { name: 'Sort ascending' }).click();
		await expect
			.poll(() => rowTitles(page))
			.toEqual(['The Dispossessed', 'Piranesi', 'Four Thousand Weeks']);

		// Views are saved in database.yaml, so they are versioned and agents can read them
		await expect
			.poll(() => workspace.read('Reading list/database.yaml'))
			.toMatch(/- name: All books\n\s+sort:\n\s+- property: Rating\n\s+order: ascending/);
	});
});
