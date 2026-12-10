import path from 'node:path';
import type { Locator } from '@playwright/test';
import {
	box,
	clickOnHover,
	createWorkspace,
	deviceSettings,
	editor,
	expect,
	openPalette,
	openTitledPage,
	recordAttribute,
	settingsTab,
	sidebar,
	sidebarTab,
	test,
	titled,
	windowTab,
	windowTabs
} from '../test';

/*
 * Settings in two scopes, each one place. Kioku settings, the app's on this Mac, is the window's own tab beside the
 * house, opened by ⌘,, the app menu, Home's Kioku settings row and ⌘K, and left as any tab or by the house. A workspace's settings are the sidebar's Workspace settings mode, its sections in the sidebar and one in
 * its tab. The theme is a setting of the person's, kept by Rust in the settings file on this device; the workspace's
 * name goes into kioku.yaml.
 */
test.describe('settings', () => {
	test('should open Kioku settings as a tab beside the house, leave it as any tab, and keep the theme on this device @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(windowTabs(page)).toHaveCount(1);
		const settings = page.getByRole('main', { name: 'Settings: General' });
		const tab = settingsTab(page);

		// A tab of its own beside the house, before the workspace's track, since it belongs to no workspace, current, with
		// no way back of its own
		await page.keyboard.press('Meta+Comma');
		await expect(settings).toBeVisible();
		await expect(windowTabs(page)).toHaveCount(1);
		await expect(tab).toHaveAttribute('aria-selected', 'true');
		expect((await box(tab)).x).toBeGreaterThan(
			(await box(page.getByRole('button', { name: 'Home', exact: true }))).x
		);
		expect((await box(tab)).x).toBeLessThan((await box(windowTab(page, 'Garden plan'))).x);
		await expect(page.getByRole('button', { name: /^Back to / })).toHaveCount(0);
		// No app closes a tab on Escape
		await page.keyboard.press('Escape');
		await expect(settings).toBeVisible();
		// ⌘W closes it, and the tab before it shows again as it was
		await page.keyboard.press('Meta+w');
		await expect(settings).toBeHidden();
		await expect(windowTabs(page)).toHaveCount(1);
		await expect(windowTab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
		await expect(editor(page)).toContainText('Tomatoes along the fence.');

		// Another tab leaves it open behind, and its own tab brings it back; its × closes it
		await page.keyboard.press('Meta+Comma');
		await windowTab(page, 'Garden plan').click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		await expect(tab).toHaveAttribute('aria-selected', 'false');
		await tab.click();
		await expect(settings).toBeVisible();
		await clickOnHover(tab, tab.getByRole('button', { name: 'Close tab' }));
		await expect(tab).toHaveCount(0);
		await expect(windowTab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');

		// The tab-switching keys walk it before the workspace's tabs; ⌘1 to ⌘9 count the workspace's alone
		await page.keyboard.press('Meta+Comma');
		await page.keyboard.press('Control+Tab');
		await expect(windowTab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
		await page.keyboard.press('Control+Tab');
		await expect(settings).toBeVisible();
		await page.keyboard.press('Meta+1');
		await expect(windowTab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
		await settingsTab(page).click();
		await page.keyboard.press('Meta+w');

		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('settings');
		// Its shortcut as macOS menus write it
		const open = palette.getByRole('option', { name: /^Open Kioku settings/ });
		await expect(open.locator('kbd')).toHaveText('⌘,');
		await open.click();
		await expect(settings).toBeVisible();

		await sidebar(page)
			.getByRole('navigation', { name: 'Settings sections' })
			.getByRole('button', { name: 'Appearance', exact: true })
			.click();
		await page
			.getByRole('main', { name: 'Settings: Appearance' })
			.getByRole('button', { name: 'Dark' })
			.click();
		await expect(page.locator('html')).toHaveClass(/\bdark\b/);
		// In the settings file before the reload, which ends a call on its way
		await expect.poll(async () => (await deviceSettings(page))['theme']).toBe('dark');
		await page.reload();
		await expect(sidebar(page)).toBeVisible();
		await expect(page.locator('html')).toHaveClass(/\bdark\b/);
		// It belongs to the window, so a reload doesn't bring it back
		await expect(tab).toHaveCount(0);
		// Nothing of it in the window's storage or the workspace
		expect(await page.evaluate(() => localStorage.getItem('kioku:theme'))).toBeNull();
		expect(await workspace.exists('kioku.yaml')).toBe(false);
	});

	test("should open Kioku settings from Home's row and ⌘K at the section asked, close back to where each came from, and keep it open beside the house", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		const settings = page.getByRole('main', { name: 'Settings: General' });
		const home = page.getByRole('button', { name: 'Home', exact: true });
		const name = path.basename(workspace.root);

		// Home's row at its sidebar's foot, and closing it shows Home again
		await home.click();
		await sidebar(page).getByRole('button', { name: 'Kioku settings' }).click();
		await expect(settings).toBeVisible();
		await expect(settingsTab(page)).toHaveAttribute('aria-selected', 'true');
		await expect(home).not.toHaveAttribute('aria-current');
		await page.keyboard.press('Meta+w');
		await expect(page.getByRole('region', { name: 'Workspaces' })).toBeVisible();
		await expect(home).toHaveAttribute('aria-current', 'page');
		await windowTab(page, 'Garden plan').click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');

		// Workspace settings lists only its own sections, with no row for Kioku settings
		await sidebarTab(page, 'Workspace settings').click();
		const nav = sidebar(page).getByRole('navigation', { name: 'Settings sections' });
		await expect(nav.getByRole('button')).toHaveText([
			'General',
			'Connections',
			'Versions and backup'
		]);
		// With no heading: the workspace around them says whose they are
		await expect(nav.getByText(path.basename(workspace.root), { exact: true })).toHaveCount(0);
		await page.keyboard.press('Meta+Comma');
		await expect(settings).toBeVisible();
		// Kioku settings lists its own sections with no heading over them, then the workspaces
		const kioku = sidebar(page).getByRole('navigation', { name: 'Settings sections' });
		await expect(kioku.getByRole('button').first()).toHaveText('General');
		await expect(kioku.getByText('Kioku', { exact: true })).toHaveCount(0);
		await expect(kioku.getByRole('button', { name: 'Connections', exact: true })).toHaveCount(0);
		await expect(kioku.getByRole('button', { name, exact: true })).toBeVisible();
		await page.keyboard.press('Meta+w');
		await expect(page.getByRole('main', { name: 'Settings: General' })).toBeVisible();

		// The house switches to Home and leaves it open beside it, as any tab does
		await page.keyboard.press('Meta+Comma');
		await home.click();
		await expect(home).toHaveAttribute('aria-current', 'page');
		await expect(settingsTab(page)).toHaveAttribute('aria-selected', 'false');
		await page.keyboard.press('Meta+Comma');
		await page.keyboard.press('Meta+w');
		await windowTab(page, 'Garden plan').click();

		// ⌘K's Shortcuts lands on its section, in the tab already open
		await page.keyboard.press('Meta+Comma');
		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		await palette.getByRole('textbox').fill('shortcuts');
		// The section itself, the exact name, is the top hit
		await expect(
			palette.getByRole('group', { name: 'Settings' }).getByRole('option').first()
		).toHaveAttribute('aria-selected', 'true');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('main', { name: 'Settings: Shortcuts' })).toBeVisible();
		await expect(settingsTab(page)).toHaveCount(1);
	});

	test("should open a workspace at its settings from Kioku settings' Workspaces", async ({
		page,
		workspace
	}) => {
		const other = await createWorkspace('basic');
		try {
			await other.opened();
			await page.addInitScript((folder) => {
				localStorage.setItem(
					'kioku:recent-workspaces',
					JSON.stringify({ $schema: 'recent-workspaces@1', value: [folder] })
				);
			}, other.root);
			await workspace.open(page);
			await page.keyboard.press('Meta+Comma');
			const nav = sidebar(page).getByRole('navigation', { name: 'Settings sections' });

			// The open workspace at its settings, with its tabs kept
			await nav.getByRole('button', { name: path.basename(workspace.root), exact: true }).click();
			const general = page.getByRole('main', { name: 'Settings: General' });
			await expect(general.getByText(workspace.root, { exact: true })).toBeVisible();
			await expect(sidebarTab(page, 'Workspace settings')).toHaveAttribute('aria-selected', 'true');

			// Another one opens in this window, at its settings
			await page.keyboard.press('Meta+Comma');
			await nav.getByRole('button', { name: path.basename(other.root), exact: true }).click();
			await expect(general.getByText(other.root, { exact: true })).toBeVisible();
			await expect(sidebarTab(page, 'Workspace settings')).toHaveAttribute('aria-selected', 'true');
		} finally {
			// The window lets go of the workspace first, as it reads its changes and versions while open
			await page.close();
			await other.remove();
		}
	});

	test('should show a setting changed in one window in the others at once', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const other = await page.context().newPage();
		await workspace.open(other);
		for (const window of [page, other]) {
			await window.keyboard.press('Meta+Comma');
		}
		const wrap = (window: typeof page) =>
			window
				.getByRole('main', { name: 'Settings: General' })
				.getByRole('switch', { name: 'Wrap code' });
		await expect(wrap(other)).toBeChecked();

		await wrap(page).click();
		await expect(wrap(page)).not.toBeChecked();
		await expect(wrap(other)).not.toBeChecked();
		await expect.poll(async () => (await deviceSettings(page))['codeWrap']).toBe(false);
		await other.close();
	});

	test('should start the calendar’s week on Sunday once Start week on Monday is off', async ({
		page,
		playground
	}) => {
		await page.clock.setSystemTime(new Date('2026-11-28T10:00:00'));
		await playground.open(page);
		await page.keyboard.press('Meta+Comma');
		const settings = page.getByRole('main', { name: 'Settings: General' });
		const weekStart = settings.getByRole('switch', { name: 'Start week on Monday' });
		await expect(weekStart).toBeChecked();
		await weekStart.click();
		await page.keyboard.press('Meta+w');

		// Today's daily, which its repeating template made
		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('Today');
		await palette
			.getByRole('group', { name: 'Pages' })
			.getByRole('option', { name: /^Today Daily/ })
			.click();
		await page.locator('[data-property="Date"]').click();

		const days = page.getByRole('grid', { name: 'Nov 2026' }).getByRole('columnheader');
		await expect(days.first()).toHaveText('Su');
		await expect(days.last()).toHaveText('Sa');
	});

	test('should name the workspace in kioku.yaml', async ({ page, workspace }) => {
		await workspace.write(
			'kioku.yaml',
			'$kioku: workspace@1\n# By hand\nfavorites:\n  - Welcome.md\n'
		);
		workspace.commit();
		await workspace.open(page);

		await sidebarTab(page, 'Workspace settings').click();
		const settings = page.getByRole('main', { name: 'Settings: General' });
		await expect(windowTabs(page)).toHaveCount(2);
		const name = settings.getByRole('textbox', { name: 'Workspace name' });
		await name.fill('Garden notes');
		await name.press('Enter');

		await expect
			.poll(() => workspace.read('kioku.yaml').catch(() => ''))
			.toBe('$kioku: workspace@1\n# By hand\nfavorites:\n  - Welcome.md\nname: Garden notes\n');
		await expect(sidebar(page).getByRole('button', { name: 'Garden notes' })).toBeVisible();
	});

	test('should list the shortcuts the keys run from, found with ⌘K, each doing what it says', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const palette = await openPalette(page, 'keyboard');
		await palette
			.getByRole('group', { name: 'Settings' })
			.getByRole('option', { name: /^Shortcuts/ })
			.click();
		const main = page.getByRole('main', { name: 'Settings: Shortcuts' });
		await expect(main.getByRole('region')).toHaveCount(5);
		expect(
			await main
				.getByRole('region')
				.evaluateAll((groups) => groups.map((group) => group.getAttribute('aria-label')))
		).toEqual(['General', 'Pages', 'Text', 'Blocks', 'Turn into']);

		// Each row with every way to press it, as the menus and tooltips write them
		const keysOf = (group: string, label: string): Locator =>
			main
				.getByRole('region', { name: group, exact: true })
				.locator('[data-slot="setting-row"]')
				.filter({ has: page.getByText(label, { exact: true }) })
				.locator('kbd');
		await expect(keysOf('General', 'Search')).toHaveText(['⌘K', '⌘P']);
		await expect(keysOf('General', 'Kioku settings')).toHaveText(['⌘,']);
		await expect(keysOf('General', 'Next tab')).toHaveText(['⇧⌘]', '⌃⇥']);
		await expect(keysOf('Pages', 'Rename')).toHaveText(['⇧⌘R']);
		await expect(keysOf('Text', 'Strikethrough')).toHaveText(['⇧⌘S']);
		await expect(keysOf('Blocks', 'Duplicate')).toHaveText(['⌘D']);
		await expect(keysOf('Blocks', 'Move to…')).toHaveText(['⇧⌘P']);
		await expect(keysOf('Blocks', 'Check a to-do, open or close a toggle')).toHaveText(['⌘↵']);
		await expect(keysOf('Blocks', 'Open or close all toggles')).toHaveText(['⌥⌘T']);
		await expect(keysOf('Blocks', 'Caption')).toHaveText(['⌥⌘M']);
		await expect(keysOf('Turn into', 'Heading 1')).toHaveText(['⌥⌘1', '#']);

		// The keys listed are the keys that work, and the toolbar shows the same
		await openTitledPage(page, workspace, 'Notes', 'Water the tomatoes early.\n');
		await editor(page)
			.getByText('Water the tomatoes')
			.dblclick({ position: { x: 90, y: 10 } });
		const toolbar = page.getByRole('toolbar', { name: 'Format text' });
		await expect(toolbar).toBeVisible();
		await page.keyboard.press('Shift+Meta+s');
		await expect
			.poll(() => workspace.read('notes.md'))
			.toBe(titled('Notes', 'Water the ~~tomatoes~~ early.\n'));
		await toolbar.getByRole('button', { name: 'Strikethrough' }).hover();
		await expect(page.locator('[data-slot="tooltip"]').locator('kbd')).toHaveText('⇧⌘S');
	});

	test('should find a setting with ⌘K, only settings under Settings’ chip and below the pages without it, and land on it', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = async (query: string): Promise<string[]> => {
			await openPalette(page, query);
			await expect(palette.getByRole('group', { name: 'Settings' })).toBeVisible();
			return palette
				.getByRole('group')
				.evaluateAll((groups) => groups.map((group) => group.getAttribute('aria-label') ?? ''));
		};

		// In Pages the pages come first, and the setting is still found
		const inPages = await search('dark');
		expect(inPages[0]).not.toBe('Settings');
		if (inPages.includes('Pages')) {
			expect(inPages.indexOf('Settings')).toBeGreaterThan(inPages.indexOf('Pages'));
		}
		await page.keyboard.press('Escape');

		// In Settings its chip keeps the results to settings, and Enter lands on the row, highlighted
		await page.keyboard.press('Meta+Comma');
		await sidebar(page)
			.getByRole('navigation', { name: 'Settings sections' })
			.getByRole('button', { name: 'About' })
			.click();
		const inSettings = await search('dark');
		expect(inSettings[0]).toBe('Settings');
		expect(inSettings).not.toContain('Pages');
		await expect(
			palette.getByRole('group', { name: 'Settings' }).getByRole('option').first()
		).toContainText('Theme');
		// The highlighted setting says beside the list what it is, as a page shows its glimpse there
		await expect(palette.getByLabel('About Theme')).toContainText(
			'Light, dark, or as macOS is set'
		);
		// The highlight shows a moment, which a check made once could miss
		const highlights = await recordAttribute(page, '[data-setting="theme"]', 'data-highlighted');
		await page.keyboard.press('Enter');
		const main = page.getByRole('main', { name: 'Settings: Appearance' });
		const theme = main.locator('[data-setting="theme"]');
		await expect.poll(highlights).toContain('');
		// Its control has the keys, so the setting found can be changed at once
		await expect(theme.locator(':focus')).toHaveCount(1);
		await expect(sidebar(page).getByRole('button', { name: 'Search' })).toContainText(
			'Search settings'
		);

		// The landing shows once: the section shown again later shows the row plain
		await expect(theme).not.toHaveAttribute('data-highlighted');
		const nav = sidebar(page).getByRole('navigation', { name: 'Settings sections' });
		await nav.getByRole('button', { name: 'About', exact: true }).click();
		await nav.getByRole('button', { name: 'Appearance', exact: true }).click();
		await expect(theme).toBeVisible();
		await expect(theme).not.toHaveAttribute('data-highlighted');
	});

	test('should list Components while Developer tools is on, by category from the sidebar and ⌘K, in both themes', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		await palette
			.getByRole('textbox', { name: 'Search pages or type a command' })
			.fill('Components: Inputs');
		await palette.getByRole('option', { name: /^Components: Inputs/ }).click();
		const main = page.getByRole('main', { name: 'Settings: Components' });
		await expect(main.getByRole('heading', { name: 'Inputs', exact: true })).toBeVisible();
		// Light and dark side by side, whatever the window's theme
		await expect(main.getByRole('region', { name: 'Light' })).toBeVisible();
		await expect(main.getByRole('region', { name: 'Dark' })).toBeVisible();

		// The categories show under Components, and a pinned menu opens inside its half, in that half's theme
		const nav = sidebar(page).getByRole('navigation', { name: 'Settings sections' });
		await nav.getByRole('button', { name: 'Overlays and menus' }).click();
		const pinnedMenu = (theme: string): Locator =>
			main.getByRole('region', { name: theme }).getByRole('menu').first();
		await expect(pinnedMenu('Dark')).toBeVisible();
		const fill = (theme: string): Promise<string> =>
			pinnedMenu(theme).evaluate((element) => getComputedStyle(element).backgroundColor);
		expect(await fill('Dark')).not.toBe(await fill('Light'));

		// Off, Settings lists no Components and ⌘K finds none
		await nav.getByRole('button', { name: 'General' }).click();
		await page
			.getByRole('main', { name: 'Settings: General' })
			.getByRole('switch', { name: 'Developer tools' })
			.click();
		await expect(nav.getByRole('button', { name: 'Components' })).toBeHidden();
		await page.keyboard.press('Meta+k');
		await palette
			.getByRole('textbox', { name: 'Search pages or type a command' })
			.fill('Components: Inputs');
		await expect(palette.getByRole('option', { name: /^Components: Inputs/ })).toBeHidden();
	});

	test('should open each section from the sidebar, its groups in their order, and keep each row’s choice on this device', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const nav = sidebar(page).getByRole('navigation', { name: 'Settings sections' });
		const groupsOf = async (section: string): Promise<string[]> => {
			await nav.getByRole('button', { name: section, exact: true }).click();
			return page
				.getByRole('main', { name: `Settings: ${section}` })
				.getByRole('region')
				.evaluateAll((groups) => groups.map((group) => group.getAttribute('aria-label') ?? ''));
		};
		await sidebarTab(page, 'Workspace settings').click();
		expect(await groupsOf('General')).toEqual(['Workspace']);
		expect(await groupsOf('Connections')).toEqual(['Agents and apps']);
		expect(await groupsOf('Versions and backup')).toEqual(['Backup', 'Versions']);
		await page.keyboard.press('Meta+Comma');
		await expect(nav.getByRole('button')).toHaveText([
			'General',
			'Appearance',
			'Shortcuts',
			'About',
			path.basename(workspace.root),
			'Components'
		]);
		// Components sits under its own Developer heading after the workspaces, apart from the app's sections
		await expect(nav.getByText('Developer', { exact: true })).toBeVisible();
		expect(await groupsOf('General')).toEqual(['Start', 'Pages', 'Developer']);
		expect(await groupsOf('Appearance')).toEqual([]);
		expect(await groupsOf('Shortcuts')).toHaveLength(5);
		expect(await groupsOf('About')).toEqual([]);

		// Each kind of control in General, then Make versions as one choice of when, all kept after a reload
		await nav.getByRole('button', { name: 'General', exact: true }).click();
		const preferences = page.getByRole('main', { name: 'Settings: General' });
		const choose = async (main: Locator, setting: string, option: string): Promise<void> => {
			await main.getByRole('combobox', { name: setting }).click();
			await page.getByRole('option', { name: option }).click();
			await expect(main.getByRole('combobox', { name: setting })).toHaveText(option);
		};
		await preferences.getByRole('switch', { name: 'Wrap code' }).click();
		await preferences.getByRole('switch', { name: 'Smart quotes' }).click();
		await choose(preferences, 'Load embeds', 'On click');
		await choose(preferences, 'Open on start', 'Choose a workspace');
		// Back, so the reload opens this workspace again
		await choose(preferences, 'Open on start', 'Last workspace');
		await page.keyboard.press('Meta+w');
		await nav.getByRole('button', { name: 'Versions and backup', exact: true }).click();
		const versions = page.getByRole('main', { name: 'Settings: Versions and backup' });
		await choose(versions, 'Make versions', 'After a break of 5 min');
		// Backing up after each version waits for a backup: off and dimmed until one is set up
		const backupAfter = versions.getByRole('switch', { name: 'Back up after each version' });
		await expect(backupAfter).toBeDisabled();
		await expect(backupAfter).not.toBeChecked();
		await expect(versions.locator('[data-setting="backup-after-version"]')).toHaveAttribute(
			'data-disabled',
			''
		);

		await page.reload();
		await expect(sidebar(page)).toBeVisible();
		await page.keyboard.press('Meta+Comma');
		// Off, from its default on
		await expect(preferences.getByRole('switch', { name: 'Wrap code' })).not.toBeChecked();
		await expect(preferences.getByRole('switch', { name: 'Smart quotes' })).not.toBeChecked();
		await expect(preferences.getByRole('combobox', { name: 'Load embeds' })).toHaveText('On click');
		await page.keyboard.press('Meta+w');
		await sidebarTab(page, 'Workspace settings').click();
		await nav.getByRole('button', { name: 'Versions and backup', exact: true }).click();
		await expect(versions.getByRole('combobox', { name: 'Make versions' })).toHaveText(
			'After a break of 5 min'
		);
		// None of it in the workspace
		expect(await workspace.exists('kioku.yaml')).toBe(false);

		await page.keyboard.press('Meta+Comma');
		await nav.getByRole('button', { name: 'About', exact: true }).click();
		await page
			.getByRole('main', { name: 'Settings: About' })
			.getByRole('button', { name: 'Copy' })
			.click();
		await expect(page.getByText('Copied version')).toBeVisible();
	});

	test('should size the interface and page text by their sliders and keep both on this device', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await page.keyboard.press('Meta+Comma');
		await sidebar(page)
			.getByRole('navigation', { name: 'Settings sections' })
			.getByRole('button', { name: 'Appearance', exact: true })
			.click();
		const preferences = page.getByRole('main', { name: 'Settings: Appearance' });
		const interfaceSize = preferences.getByRole('slider', { name: 'Interface size' });
		const pageTextSize = preferences.getByRole('slider', { name: 'Page text size' });
		const scaleOf = (variable: string): Promise<string> =>
			page.evaluate((name) => document.documentElement.style.getPropertyValue(name), variable);
		const rowHeight = (): Promise<number> =>
			sidebar(page)
				.getByRole('button', { name: 'Appearance', exact: true })
				.evaluate((row) => row.getBoundingClientRect().height);
		const before = await rowHeight();

		// Tab reaches it after Theme, then the keys step it by 5% each, the percentage beside it; the chrome grows at once
		await preferences.getByRole('button', { name: 'System' }).focus();
		await page.keyboard.press('Tab');
		await expect(interfaceSize).toBeFocused();
		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('ArrowRight');
		await expect(preferences.getByText('110%')).toBeVisible();
		await expect.poll(() => scaleOf('--ui-scale')).toBe('1.1');
		expect(await rowHeight()).toBeGreaterThan(before);
		await pageTextSize.focus();
		await page.keyboard.press('End');
		await expect.poll(() => scaleOf('--page-text-scale')).toBe('1.3');

		// Both kept before the reload, which would end the test bridge's requests still on their way
		await expect
			.poll(() => deviceSettings(page))
			.toMatchObject({ interfaceSize: 1.1, pageTextSize: 1.3 });
		await page.reload();
		await expect(sidebar(page)).toBeVisible();
		await expect.poll(() => scaleOf('--ui-scale')).toBe('1.1');
		await expect.poll(() => scaleOf('--page-text-scale')).toBe('1.3');
		await page.keyboard.press('Meta+Comma');
		await sidebar(page)
			.getByRole('navigation', { name: 'Settings sections' })
			.getByRole('button', { name: 'Appearance', exact: true })
			.click();
		await expect(interfaceSize).toHaveValue('1.1');
		await expect(pageTextSize).toHaveValue('1.3');
		// None of it in the workspace
		expect(await workspace.exists('kioku.yaml')).toBe(false);
	});

	test('should keep every row’s control inside its card at the narrowest Settings', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		// As narrow as the window gets with the sidebar beside Settings; narrower, the sidebar gives way
		await page.setViewportSize({ width: 850, height: 820 });
		const nav = sidebar(page).getByRole('navigation', { name: 'Settings sections' });
		// Workspace settings' sections, then Kioku settings', each scope opened at its first
		const sections = [
			['workspace', 'General'],
			['workspace', 'Connections'],
			['workspace', 'Versions and backup'],
			['kioku', 'General'],
			['kioku', 'Appearance'],
			['kioku', 'Shortcuts'],
			['kioku', 'About']
		] as const;
		for (const [scope, section] of sections) {
			if (scope === 'workspace' && section === 'General') {
				await sidebarTab(page, 'Workspace settings').click();
			} else if (scope === 'kioku' && section === 'General') {
				await page.keyboard.press('Meta+Comma');
			}
			await nav.getByRole('button', { name: section, exact: true }).click();
			const main = page.getByRole('main', { name: `Settings: ${section}` });
			await expect(main.locator('[data-slot="settings-group"]').first()).toBeVisible();
			const outside = await main.locator('[data-slot="settings-group"]').evaluateAll((cards) =>
				cards.flatMap((card) => {
					const edge = card.getBoundingClientRect();
					// Every control a person sees: a row's, the backup form's fields and buttons, and the shortcuts' keys
					const controls = card.querySelectorAll(
						'[data-slot="setting-control"], [data-setting] button, [data-setting] input:not([type="hidden"]):not([aria-hidden="true"]), kbd'
					);
					return [...controls].flatMap((control) => {
						const box = control.getBoundingClientRect();
						const isInside = box.left >= edge.left - 0.5 && box.right <= edge.right + 0.5;
						const name = control.closest('[data-setting]')?.getAttribute('data-setting');
						return isInside || box.width === 0 ? [] : [name ?? control.textContent ?? ''];
					});
				})
			);
			expect(outside, section).toEqual([]);
		}
	});
});
