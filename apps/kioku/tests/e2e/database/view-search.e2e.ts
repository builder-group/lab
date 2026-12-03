import { expect, rowTitles, sidebar, test } from '../test';

test.describe('search in a view', () => {
	test('should filter the rows by words in titles and values as typed, without saving the view', async ({
		page,
		playground
	}) => {
		const schema = await playground.read('people/database.yaml');
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'People', exact: true }).click();
		await expect.poll(() => rowTitles(page)).toHaveLength(3);

		await page.getByRole('button', { name: 'Search in view' }).click();
		const field = page.getByRole('textbox', { name: 'Search in view' });
		await expect(field).toBeFocused();
		await page.keyboard.type('cle');
		await expect.poll(() => rowTitles(page)).toEqual(['Cleo Writer']);
		// A value, the Tags option Mentor
		await field.fill('mentor');
		await expect.poll(() => rowTitles(page)).toEqual(['Ada Example']);
		await expect(page.getByLabel('1 of 3 pages', { exact: true })).toBeVisible();

		await page.keyboard.press('Escape');
		await expect(field).toBeHidden();
		await expect.poll(() => rowTitles(page)).toHaveLength(3);
		expect(await playground.read('people/database.yaml')).toBe(schema);
	});

	test('should say no page matches the search or the filters, with the way out of each', async ({
		page,
		workspace
	}) => {
		const schema = await workspace.read('reading-list/database.yaml');
		await workspace.write(
			'reading-list/database.yaml',
			`${schema}  - name: Nobody's\n    filter:\n      - property: Author\n        is: Nobody\n`
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect.poll(() => rowTitles(page)).toHaveLength(3);

		// Matches Notion: an empty search says so, with Clear search
		await page.getByRole('button', { name: 'Search in view' }).click();
		await page.keyboard.type('zzzqqq');
		const empty = page.getByText('No pages match “zzzqqq”');
		await expect(empty).toBeVisible();
		await empty.locator('..').getByRole('button', { name: 'Clear search' }).click();
		await expect.poll(() => rowTitles(page)).toHaveLength(3);

		// A view whose filters match nothing says that, with Clear filters, which empties them in the view
		await page.getByRole('button', { name: "Nobody's" }).click();
		const filtered = page.getByText('No pages match the filters');
		await expect(filtered).toBeVisible();
		// In the rows' place, under the header, with New page still below it
		await expect(page.getByRole('columnheader', { name: 'Author', exact: true })).toBeVisible();
		await expect(page.getByRole('textbox', { name: 'New page', exact: true })).toBeVisible();
		await filtered.locator('..').getByRole('button', { name: 'Clear filters' }).click();
		await expect.poll(() => rowTitles(page)).toHaveLength(3);
		await expect.poll(() => workspace.read('reading-list/database.yaml')).not.toContain('Nobody\n');
	});
});
