import { expect, sidebar, sidebarTab, test, windowTabs } from './test';

/*
 * Settings, a mode like Linear's: its sidebar lists the sections and its tab shows one, opened by ⌘, the app menu
 * and ⌘K. The theme stays on this device; the workspace's name goes into kioku.yaml.
 */
test.describe('settings', () => {
	test('should open with ⌘, and ⌘K, and keep the theme on this device', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const settings = page.getByRole('main', { name: 'Settings: Preferences' });

		await page.keyboard.press('Meta+Comma');
		await expect(settings).toBeVisible();
		await expect(sidebarTab(page, 'Settings')).toHaveAttribute('aria-selected', 'true');
		await page.keyboard.press('Meta+w');
		await expect(settings).toBeHidden();
		await expect(sidebarTab(page, 'Home')).toHaveAttribute('aria-selected', 'true');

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
		playground
	}) => {
		await page.clock.setSystemTime(new Date('2026-11-28T10:00:00'));
		await playground.open(page);
		await page.keyboard.press('Meta+Comma');
		const settings = page.getByRole('main', { name: 'Settings: Preferences' });
		const weekStart = settings.getByRole('switch', { name: 'Start week on Monday' });
		await expect(weekStart).toBeChecked();
		await weekStart.click();
		await sidebarTab(page, 'Home').click();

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
		await sidebar(page)
			.getByRole('navigation', { name: 'Settings sections' })
			.getByRole('button', { name: 'Workspace', exact: true })
			.click();
		const settings = page.getByRole('main', { name: 'Settings: Workspace' });
		await expect(windowTabs(page)).toHaveCount(2);
		const name = settings.getByRole('textbox', { name: 'Workspace name' });
		await name.fill('Garden notes');
		await name.press('Enter');

		await expect
			.poll(() => workspace.read('kioku.yaml').catch(() => ''))
			.toBe('kioku: workspace@1\n# By hand\nfavorites:\n  - Welcome.md\nname: Garden notes\n');
		await expect(sidebar(page).getByRole('treeitem', { name: 'Garden notes' })).toBeVisible();
	});

	test('should find a setting with ⌘K first in Settings, below the pages in Home, and land on it', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = async (query: string): Promise<string[]> => {
			await page.keyboard.press('Meta+k');
			await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill(query);
			await expect(palette.getByRole('group', { name: 'Settings' })).toBeVisible();
			return palette
				.getByRole('group')
				.evaluateAll((groups) => groups.map((group) => group.getAttribute('aria-label') ?? ''));
		};

		// In Home the pages come first, and the setting is still found
		const inHome = await search('dark');
		expect(inHome[0]).not.toBe('Settings');
		if (inHome.includes('Pages')) {
			expect(inHome.indexOf('Settings')).toBeGreaterThan(inHome.indexOf('Pages'));
		}
		await page.keyboard.press('Escape');

		// In Settings the settings come first, and Enter lands on the row, highlighted
		await page.keyboard.press('Meta+Comma');
		await sidebar(page)
			.getByRole('navigation', { name: 'Settings sections' })
			.getByRole('button', { name: 'About' })
			.click();
		const inSettings = await search('dark');
		expect(inSettings[0]).toBe('Settings');
		await expect(
			palette.getByRole('group', { name: 'Settings' }).getByRole('button').first()
		).toContainText('Theme');
		await page.keyboard.press('Enter');
		const main = page.getByRole('main', { name: 'Settings: Preferences' });
		await expect(main.locator('[data-setting="theme"]')).toHaveAttribute('data-highlighted', '');
		await expect(sidebar(page).getByRole('button', { name: 'Search' })).toContainText(
			'Search settings'
		);
	});
});
