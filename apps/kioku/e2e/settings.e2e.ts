import { expect, sidebar, test } from './test';

/*
 * Settings, like Notion's: one dialog opened by ⌘, the app menu and ⌘K. The theme stays on this device; the
 * workspace's name goes into kioku.yaml.
 */
test.describe('settings', () => {
	test('should open with ⌘, and ⌘K, and keep the theme on this device', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const settings = page.getByRole('dialog', { name: 'Settings' });

		await page.keyboard.press('Meta+Comma');
		await expect(settings).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(settings).toBeHidden();

		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('settings');
		await palette.getByRole('button', { name: /^Settings/ }).click();
		await expect(settings).toBeVisible();

		await settings.getByRole('button', { name: 'Dark' }).click();
		await expect(page.locator('html')).toHaveClass(/\bdark\b/);
		await page.reload();
		await expect(sidebar(page)).toBeVisible();
		await expect(page.locator('html')).toHaveClass(/\bdark\b/);
		// Nothing of it in the workspace
		expect(await workspace.exists('kioku.yaml')).toBe(false);
	});

	test('should show ⌘, as Settings’ shortcut in ⌘K', async ({ page, workspace }) => {
		await workspace.open(page);

		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('settings');

		await expect(palette.getByRole('button', { name: /^Settings/ })).toContainText('⌘,');
		await expect(palette.getByText('⌘Comma')).toHaveCount(0);
	});

	test('should start the calendar’s week on Sunday once Start week on Monday is off', async ({
		page,
		lifeos
	}) => {
		await page.clock.setSystemTime(new Date('2026-11-28T10:00:00'));
		await lifeos.open(page);
		await page.keyboard.press('Meta+Comma');
		const settings = page.getByRole('dialog', { name: 'Settings' });
		const weekStart = settings.getByRole('switch', { name: 'Start week on Monday' });
		await expect(weekStart).toBeChecked();
		await weekStart.click();
		await page.keyboard.press('Escape');

		await page.keyboard.press('Meta+j');
		await page.locator('[data-property="Date"]').click();

		const days = page.getByRole('grid', { name: 'Nov 2026' }).getByRole('columnheader');
		await expect(days.first()).toHaveText('Su');
		await expect(days.last()).toHaveText('Sa');
	});

	test('should name the workspace in kioku.yaml', async ({ page, workspace }) => {
		await workspace.write(
			'kioku.yaml',
			'kioku: workspace@1\n# By hand\nfavorites:\n  - Welcome.md\n'
		);
		workspace.commit();
		await workspace.open(page);

		await page.keyboard.press('Meta+Comma');
		const settings = page.getByRole('dialog', { name: 'Settings' });
		await settings.getByRole('button', { name: 'Workspace', exact: true }).click();
		const name = settings.getByRole('textbox', { name: 'Workspace name' });
		await name.fill('Garden notes');
		await name.press('Enter');

		await expect
			.poll(() => workspace.read('kioku.yaml'))
			.toBe('kioku: workspace@1\n# By hand\nfavorites:\n  - Welcome.md\nname: Garden notes\n');
		await page.keyboard.press('Escape');
		await expect(sidebar(page).getByRole('button', { name: 'Garden notes' })).toBeVisible();
	});
});
