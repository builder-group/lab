import { editor, expect, notInVersion, showChanges, sidebar, test } from './test';

test.describe('pages', () => {
	test('should leave the file unchanged when opening a page', async ({ page, workspace }) => {
		const before = await workspace.read('Welcome.md');
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Welcome' }).click();
		await expect(editor(page)).toContainText('one jar of marmalade');

		// Longer than the 300 ms save delay and one poll of the change list
		await page.waitForTimeout(2000);
		expect(await workspace.read('Welcome.md')).toBe(before);
		// The footer asks nothing of the person but a backup, since there is no remote
		await expect(sidebar(page).getByRole('button', { name: /^Only on this Mac/ })).toBeVisible();
		await expect(sidebar(page).getByRole('button', { name: /to review/ })).toBeHidden();
		const changes = await showChanges(page);
		await expect(changes.getByText('Everything is in a version')).toBeVisible();
		await expect(changes.getByRole('region', { name: 'Waiting for your review' })).toBeHidden();
	});

	test('should save typing to disk and into a version', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans by the shed.');
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe('Tomatoes along the fence. Beans by the shed.\n');

		const panel = await showChanges(page);
		await expect(notInVersion(page).getByRole('button', { name: 'Garden plan' })).toBeVisible();
		await expect(panel.getByPlaceholder('Edited Garden plan')).toBeVisible();
		await panel.getByRole('button', { name: /^Save version/ }).click();

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan', 'Create workspace']);
		// Changes take the whole sidebar; back at the pages, the page's row no longer has a dot
		await panel.getByRole('button', { name: 'Back to pages' }).click();
		await expect(
			sidebar(page).getByRole('button', { name: 'Garden plan' }).locator('[data-state]')
		).toBeHidden();
	});

	test('should create, rename and delete a page', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'New page' }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveValue('Untitled');
		await expect.poll(() => workspace.exists('Untitled.md')).toBe(true);

		await title.fill('Shopping list');
		await title.press('Enter');
		await expect.poll(() => workspace.exists('Shopping list.md')).toBe(true);
		expect(await workspace.exists('Untitled.md')).toBe(false);
		const item = sidebar(page).getByRole('button', { name: 'Shopping list' });
		await expect(item).toBeVisible();

		// Deleting happens at once; the toast's Undo brings the page back
		await item.hover();
		await item.getByRole('button', { name: 'More' }).click();
		await page.getByRole('menuitem', { name: 'Delete' }).click();
		await expect.poll(() => workspace.exists('Shopping list.md')).toBe(false);
		await expect(item).toBeHidden();
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => workspace.exists('Shopping list.md')).toBe(true);
		await expect(item).toBeVisible();
	});

	test('should give a page an icon and a cover in its frontmatter', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await page.getByRole('textbox', { name: 'Page title' }).hover();
		await page.getByRole('button', { name: 'Add icon' }).click();
		await expect.poll(() => workspace.read('Garden plan.md')).toMatch(/^---\nicon: .+\n---\n/);

		await page.getByRole('button', { name: 'Change icon' }).click();
		await page.getByRole('searchbox', { name: 'Filter emoji' }).fill('seedling');
		await page.getByRole('gridcell', { name: 'Seedling' }).click();
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe('---\nicon: 🌱\n---\nTomatoes along the fence.\n');
		// The sidebar and the breadcrumb show it too
		await expect(sidebar(page).getByRole('button', { name: 'Garden plan' })).toContainText('🌱');

		await page.getByRole('textbox', { name: 'Page title' }).hover();
		await page.getByRole('button', { name: 'Add cover' }).click();
		await expect.poll(() => workspace.read('Garden plan.md')).toMatch(/\ncover: \w+\n/);
		await page.getByRole('button', { name: 'Remove' }).click({ force: true });
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe('---\nicon: 🌱\n---\nTomatoes along the fence.\n');
	});
});
