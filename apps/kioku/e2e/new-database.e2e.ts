import { editor, expect, sidebar, test } from './test';

test.describe('new databases', () => {
	test('should make a database in the page from /database, named as typed, and show it there', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Welcome' }).click();
		await editor(page).getByText('The pantry still has one jar of marmalade.').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/database');
		await page.keyboard.press('Enter');

		// Notion's panel: a new database, in the page or as a page, or a link to one there is
		const picker = page.getByRole('region', { name: 'Linked view of database' });
		await expect(picker.getByRole('option', { name: 'New database' })).toBeVisible();
		await page.keyboard.type('Pantry');
		await page.keyboard.press('Enter');

		await expect.poll(() => workspace.exists('Welcome/Pantry/database.yaml')).toBe(true);
		expect(await workspace.read('Welcome/Pantry/database.yaml')).toBe(
			'kioku: database@1\nviews:\n  - name: Table\n    type: table\n'
		);
		await expect(page.getByRole('region', { name: /^Pantry · / })).toBeVisible();
		await expect
			.poll(() => workspace.read('Welcome.md'))
			.toContain('```kioku-view\ndatabase: Welcome/Pantry\n```');
	});

	test('should open a full-page database from /database with its title taking the keys', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Welcome' }).click();
		await editor(page).getByText('The pantry still has one jar of marmalade.').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/database');
		await page.keyboard.press('Enter');
		await page
			.getByRole('region', { name: 'Linked view of database' })
			.getByRole('option', { name: 'New full-page database' })
			.click();

		const title = page.getByRole('textbox', { name: 'Database title' });
		await expect(title).toBeFocused();
		await expect(title).toHaveAttribute('placeholder', 'New database');
		await page.keyboard.type('Trips');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('Welcome/Trips/database.yaml')).toBe(true);
		await expect.poll(() => workspace.exists('Welcome/Untitled')).toBe(false);
		await expect(page.getByRole('heading', { name: 'Trips' })).toBeVisible();
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeVisible();
		// The page keeps no empty view behind
		await expect.poll(() => workspace.read('Welcome.md')).not.toContain('kioku-view');
	});

	test('should make a database from ⌘K and from a sidebar row’s menu', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		await palette
			.getByRole('textbox', { name: 'Search pages or type a command' })
			.fill('New database');
		await palette.getByRole('button', { name: /^New database/ }).click();
		const title = page.getByRole('textbox', { name: 'Database title' });
		await expect(title).toBeFocused();
		await page.keyboard.type('Inbox');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('Inbox/database.yaml')).toBe(true);

		// Inside a page, in its folder of subpages
		const item = sidebar(page).getByRole('button', { name: 'Garden plan' });
		await item.hover();
		await item.getByRole('button', { name: 'More' }).click();
		await page.getByRole('menuitem', { name: 'New database inside' }).click();
		await expect(title).toBeFocused();
		await expect.poll(() => workspace.exists('Garden plan/Untitled/database.yaml')).toBe(true);
		await page.keyboard.type('Beds');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('Garden plan/Beds/database.yaml')).toBe(true);
	});
});
