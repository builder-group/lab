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

		// The right edge fades while columns are out of view
		await expect(grid).toHaveAttribute('data-overflow-end', '');
		await grid.hover();
		await page.mouse.wheel(300, 0);
		await expect.poll(() => x(stage)).toBeLessThan(stageBefore - 100);
		expect(await x(name)).toBe(nameBefore);
		await expect(grid).toHaveAttribute('data-scrolled', '');
		// At the end the fade leaves, so Add a property reads and can be clicked
		await grid.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
		await expect(grid).not.toHaveAttribute('data-overflow-end');
		expect(await x(name)).toBe(nameBefore);
		await grid.getByRole('button', { name: 'Add a property' }).click();
		await expect(page.getByRole('textbox', { name: 'New property name' })).toBeVisible();
	});

	test('should fit the Projects columns at a 1280px window without scrolling', async ({
		page,
		lifeos
	}) => {
		await page.setViewportSize({ width: 1280, height: 720 });
		await lifeos.open(page);
		await sidebar(page).getByRole('button', { name: 'Projects' }).click();
		const grid = page.getByRole('grid', { name: 'Pages' });
		await expect(grid.getByRole('columnheader')).toHaveText([
			'Name',
			'Stage',
			'Category',
			'Hours',
			'Revenue',
			'Link',
			''
		]);
		expect(await grid.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
		await expect(grid).not.toHaveAttribute('data-overflow-end');
		// A link shows its site, the whole address on hover
		const link = grid.getByRole('row').filter({ hasText: 'Newsletter' }).getByText('example.com');
		await expect(link).toHaveText('example.com');
		await link.hover();
		await expect(page.getByText('https://example.com/newsletter')).toBeVisible();
	});

	test('should give two options of a property different colours', async ({ page, lifeos }) => {
		await lifeos.open(page);
		await sidebar(page).getByRole('button', { name: 'Projects' }).click();
		const newsletter = page.getByRole('row').filter({ hasText: 'Newsletter' });
		const fill = (name: string): Promise<string> =>
			newsletter
				.getByText(name, { exact: true })
				.evaluate((badge) => getComputedStyle(badge).backgroundColor);
		const [writing, money] = [await fill('Writing'), await fill('Money')];
		expect(writing).not.toBe(money);
		// In dark too, where brown, orange and yellow once looked the same
		await page.emulateMedia({ colorScheme: 'dark' });
		await expect(page.locator('html')).toHaveClass(/dark/);
		expect(await fill('Writing')).not.toBe(await fill('Money'));
	});
});
