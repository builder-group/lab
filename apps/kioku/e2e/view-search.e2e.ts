import { expect, rowTitles, sidebar, test } from './test';

test.describe('search in a view', () => {
	test('should filter the rows by words in titles and values as typed, without saving the view', async ({
		page,
		playground
	}) => {
		const schema = await playground.read('People/database.yaml');
		await playground.open(page);
		await sidebar(page).getByRole('button', { name: 'People', exact: true }).click();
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
		expect(await playground.read('People/database.yaml')).toBe(schema);
	});
});
