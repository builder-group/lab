import type { Locator } from '@playwright/test';
import {
	deviceSettings,
	expect,
	holdCalls,
	openPalette,
	recordFewest,
	settingsTab,
	settled,
	showHistory,
	shownPane,
	sidebar,
	sidebarTab,
	tableRow,
	test,
	titled,
	windowTabs
} from '../test';

test.describe('command palette', () => {
	test('should keep the keys typed right after ⌘K for its field, never the page behind it', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Garden plan');
		const before = await workspace.read('garden-plan.md');
		// Typed on without waiting for the palette, as a person does
		await page.keyboard.press('Meta+k');
		await page.keyboard.type('welc');
		const search = page
			.getByRole('dialog', { name: 'Search' })
			.getByRole('textbox', { name: 'Search pages or type a command' });
		await expect(search).toHaveValue('welc');
		await settled(page);
		expect(await workspace.read('garden-plan.md')).toBe(before);
	});

	test('should open the page ↵ picks at once, read ahead while its row was highlighted', async ({
		page,
		workspace
	}) => {
		await workspace.write('trips.md', '---\ntitle: Trips\n---\nWhere we went.\n');
		workspace.commit();
		await workspace.open(page);
		const palette = await openPalette(page, 'Trips');
		await expect(palette.getByRole('option').first()).toContainText('Trips');
		await settled(page);
		const release = await holdCalls(page, 'read_page');
		await page.keyboard.press('Enter');
		// In the tab, not the preview as ⌘K closes
		const pane = shownPane(page);
		await expect(pane.getByRole('textbox', { name: 'Page title' })).toHaveText('Trips');
		await expect(pane.getByRole('textbox', { name: 'Page text' })).toContainText('Where we went.');
		release();
	});

	test('should open the database ↵ picks with its rows at once, read ahead while its row was highlighted', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const palette = await openPalette(page, 'Reading list');
		await expect(palette.getByRole('option').first()).toContainText('Reading list');
		await settled(page);
		const releaseSchema = await holdCalls(page, 'read_database');
		const releaseViews = await holdCalls(page, 'view_queries');
		const releaseRows = await holdCalls(page, 'query_rows');
		await page.keyboard.press('Enter');
		const pane = shownPane(page);
		await expect(pane.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		await expect(tableRow(page, 'Piranesi')).toBeVisible();
		releaseSchema();
		releaseViews();
		releaseRows();
	});

	test('should find a page by its title and by text inside it @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const title = page.getByRole('textbox', { name: 'Page title' });
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });

		await page.keyboard.press('Meta+k');
		await search.fill('garden');
		await expect(palette.getByRole('option', { name: /^Garden plan/ })).toBeVisible();
		await search.press('Enter');
		await expect(palette).toBeHidden();
		await expect(title).toHaveText('Garden plan');

		// Only the page's text has this word, so the index finds the page by full-text search
		await page.keyboard.press('Meta+k');
		await search.fill('marmalade');
		const hit = palette.getByRole('option', { name: /^Welcome/ });
		// The line that matched says why the page is there
		await expect(hit.locator('mark')).toHaveText('marmalade');
		await hit.click();
		await expect(title).toHaveText('Welcome');
	});

	test('should preview the highlighted page beside the results, as Notion’s search does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });
		await page.keyboard.press('Meta+k');
		await palette
			.getByRole('textbox', { name: 'Search pages or type a command' })
			.fill('marmalade');
		const preview = palette.getByRole('region', { name: 'Page preview' });
		await expect(preview).toContainText('Welcome');
		await expect(preview).toContainText('marmalade');
		// The page through its own renderer, with the words found marked as find in page marks them
		await expect(preview.locator('.kk-block').first()).toBeVisible();
		await expect(preview.locator('[data-search-match]').first()).toBeInViewport();

		// A database shows its pages as rows, under how many it holds
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('Reading');
		await expect(preview).toContainText('3 pages');
		await expect(preview).toContainText('Piranesi');
	});

	test('should keep the page behind and the preview drawn as ⌘K opens and its highlight moves, never blank', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'kiwi-notes.md',
			titled('Kiwi notes', 'Ripe in October.\n\nPick before frost.\n')
		);
		await workspace.write('kiwi-list.md', titled('Kiwi list', 'Two vines by the shed.\n'));
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(shownPane(page).locator('.kk-block').first()).toBeVisible();
		const behind = await shownPane(page).locator('.kk-block').count();
		const pageBlocks = await recordFewest(page, 'main [data-tab-pane] .kk-block');
		const palette = await openPalette(page, 'kiwi');
		const results = palette.getByRole('option');
		await expect.poll(() => results.count()).toBeGreaterThan(1);
		const preview = palette.getByRole('region', { name: 'Page preview' });
		await expect(preview.locator('.kk-block').first()).toBeVisible();
		const previewBlocks = await recordFewest(page, '[aria-label="Page preview"] .kk-block');
		// From one page to the next and back, the page shown stays until the next has drawn
		for (const key of ['ArrowDown', 'ArrowUp', 'ArrowDown', 'ArrowUp']) {
			await page.keyboard.press(key);
			await settled(page);
		}
		expect(await previewBlocks()).toBeGreaterThan(0);
		await page.keyboard.press('Escape');
		await settled(page);
		expect(await pageBlocks()).toBe(behind);
	});

	test('should offer Search deleted pages for a query without results, opening Trash searching for it', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });
		await page.keyboard.press('Meta+k');
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('zzqxv');
		await expect(palette.getByText('No results')).toBeVisible();
		await palette.getByRole('button', { name: 'Search deleted pages' }).click();
		await expect(palette).toBeHidden();
		const trash = page.getByRole('dialog', { name: 'Trash', exact: true });
		await expect(trash.getByRole('searchbox', { name: 'Search pages in Trash' })).toHaveValue(
			'zzqxv'
		);
	});

	test('should list a page once and leave out pages only their parent matches', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });

		await page.keyboard.press('Meta+k');
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('pillars');
		await expect(
			palette.getByRole('group', { name: 'Pages' }).getByRole('option', { name: /^Pillars/ })
		).toBeVisible();
		await expect(palette.getByRole('option', { name: /^Pillars/ })).toHaveCount(1);
		// The rows of Pillars, such as Health, don't match "pillars" themselves
		await expect(palette.getByRole('group', { name: 'In Pillars' })).toBeHidden();
		await expect(palette.getByRole('option', { name: /^Health/ })).toBeHidden();
	});

	test('should list actions above pages when the query names one, and an exact name first in any mode', async ({
		page,
		workspace
	}) => {
		await workspace.write('Darkroom notes.md', 'Film and paper.\n');
		await workspace.write('Markdown tips.md', 'Headings and lists.\n');
		await workspace.write('Changelog.md', 'What changed.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });
		const groups = palette.getByRole('group');

		await page.keyboard.press('Meta+k');
		// By its name, or the start of another word for it, such as "chang" for Show versions by "changes"
		for (const query of ['dark', 'markdown', 'versions', 'chang']) {
			await search.fill(query);
			await expect(groups.first()).toHaveAccessibleName('Actions');
		}
		// Found only inside another word for it, an action stays below the pages
		await search.fill('hange');
		await expect(groups.first()).toHaveAccessibleName('Pages');
		await expect(groups.nth(1)).toHaveAccessibleName('Actions');
		await page.keyboard.press('Escape');

		// An action's whole name runs it with ↵ once ⌫ widens Settings' chip, ahead of a setting that has the name among
		// its words, as Spotlight's top hit is an exact title
		await sidebarTab(page, 'Workspace settings').click();
		await page.keyboard.press('Meta+k');
		await search.press('Backspace');
		await search.fill('connect an agent');
		await expect(groups.first()).toHaveAccessibleName('Actions');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('dialog', { name: 'Connect an agent' })).toBeVisible();
	});

	test('should tell pages of the same title apart by their parents', async ({
		page,
		workspace
	}) => {
		// The two closest parents are the same, so only a third tells them apart
		await workspace.write('Work/Notes/Projects/Ideas.md', 'For work.\n');
		await workspace.write('Home/Notes/Projects/Ideas.md', 'For home.\n');
		workspace.commit();
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });

		await page.keyboard.press('Meta+k');
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('ideas');
		const pages = palette.getByRole('group', { name: 'Pages' });
		await expect(
			pages.getByRole('option', { name: /^Ideas.*Work \/ Notes \/ Projects/ })
		).toBeVisible();
		await expect(
			pages.getByRole('option', { name: /^Ideas.*Home \/ Notes \/ Projects/ })
		).toBeVisible();
	});

	test('should run the app’s actions from ⌘K, each with its shortcut', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });
		const commands = palette.getByRole('group', { name: 'Actions' });

		await page.keyboard.press('Meta+k');
		await search.fill('markdown');
		const markdown = commands.getByRole('option', { name: /^Edit as Markdown/ });
		await expect(markdown).toContainText('⇧⌘\\');
		await search.press('Enter');
		await expect(page.getByRole('textbox', { name: 'Markdown text' })).toBeVisible();

		await page.keyboard.press('Meta+k');
		await search.fill('sidebar');
		await expect(commands.getByRole('option', { name: /^Toggle sidebar/ })).toContainText('⌘\\');
		await search.press('Enter');
		await expect(sidebar(page)).toBeHidden();

		await page.keyboard.press('Meta+k');
		await search.fill('theme');
		await commands.getByRole('option', { name: /^Use dark appearance/ }).click();
		await expect(page.locator('html')).toHaveClass(/dark/);
	});

	test('should open a page from a review in the tab that shows it, not a second one', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes by the wall.\n'
		);
		workspace.commit('Move the tomatoes');
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		const history = await showHistory(page);
		await history.getByRole('button', { name: /^Create workspace/ }).click();
		await history
			.getByRole('group', { name: 'Files in Create workspace' })
			.getByRole('button', { name: /^Garden plan/ })
			.click();
		await expect(page.getByRole('tab', { name: 'History: Garden plan' })).toBeVisible();
		await expect(windowTabs(page)).toHaveCount(2);

		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });
		// A review is Versions', whose chip keeps the results to versions until ⌫ widens them to the pages
		await search.press('Backspace');
		await search.fill('garden');
		await palette
			.getByRole('option', { name: /^Garden plan/ })
			.first()
			.click();
		await expect(windowTabs(page)).toHaveCount(2);
		await expect(page.getByRole('tab', { name: 'Garden plan', exact: true })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Garden plan');
	});

	test('should find Show versions by what it shows, such as "chang"', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });

		await page.keyboard.press('Meta+k');
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('chang');
		await palette
			.getByRole('group', { name: 'Actions' })
			.getByRole('option', { name: /^Show versions/ })
			.click();
		await expect(palette).toBeHidden();
		await expect(sidebarTab(page, 'Versions')).toHaveAttribute('aria-selected', 'true');
	});

	test('should bold the letters search matched', async ({ page, workspace }) => {
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });
		await page.keyboard.press('Meta+k');
		// A workspace just opened has no recent page but the one open, so its first pages show before typing
		await expect(palette.getByRole('group', { name: 'Pages' })).toBeVisible();
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('plan');
		const result = palette.getByRole('option', { name: /^Garden plan/ });
		await expect(result.locator('mark')).toHaveText('plan');
	});

	test('should find a setting such as theme from a page, with where it lives and its value, and land on it in Kioku settings', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		const palette = page.getByRole('dialog', { name: 'Search' });
		await page.keyboard.press('Meta+k');
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('theme');
		const theme = palette
			.getByRole('group', { name: 'Settings' })
			.getByRole('option', { name: /^Theme/ });
		await expect(theme).toContainText('Kioku settings › Appearance');
		await expect(theme).toContainText(/Light|Dark|System/);
		// The exact name is the top hit, and the foot says what ↵ does to it
		await expect(theme).toHaveAttribute('aria-selected', 'true');
		await expect(palette.getByText('Go to setting')).toBeVisible();
		await page.keyboard.press('Enter');
		const row = page
			.getByRole('main', { name: 'Settings: Appearance' })
			.locator('[data-setting="theme"]');
		await expect(row).toHaveAttribute('data-highlighted', '');
		await expect(settingsTab(page)).toHaveAttribute('aria-selected', 'true');
	});

	test('should suggest before typing what fits the screen, with its chip, and widen the chip with ⌫ or Search everywhere', async ({
		page,
		workspace
	}) => {
		// A change waiting, so Versions has something to save
		await workspace.write('garden-plan.md', '---\ntitle: Garden plan\n---\nBeans by the shed.\n');
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });
		const chip = palette.getByRole('button', { name: /^Search everywhere, not only / });
		const options = (group: string): Locator =>
			palette.getByRole('group', { name: group }).getByRole('option');

		// A page: no chip, its three actions, and ⌘↵ in the foot for a page highlighted
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await page.keyboard.press('Meta+k');
		await expect(chip).toHaveCount(0);
		await expect(search).toHaveAttribute('placeholder', 'Search or run an action');
		await expect(options('This page')).toHaveText([/^Copy link/, /^Move to…/, /^Version history/]);
		await expect(palette.getByText('New tab')).toBeVisible();
		await page.keyboard.press('Escape');

		// A database: no chip, and its actions
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page.keyboard.press('Meta+k');
		await expect(chip).toHaveCount(0);
		await expect(search).toHaveAttribute('placeholder', 'Search or run an action');
		await expect(options('This database')).toHaveText([/^New row/, /^Filter…/, /^Add view…/]);
		await page.keyboard.press('Escape');

		// Versions: Save version while something waits, the pages waiting, and Discard only for someone who types it
		await page.keyboard.press('Meta+Shift+g');
		await page.keyboard.press('Meta+k');
		await expect(chip).toHaveAccessibleName('Search everywhere, not only Versions');
		await expect(options('Changes')).toHaveText([/^Save version/]);
		await expect(options('Waiting')).toContainText(['Garden plan']);
		await expect(palette.getByRole('option', { name: /^Discard all changes/ })).toHaveCount(0);
		await search.fill('discard');
		await palette.getByRole('option', { name: /^Discard all changes/ }).click();
		// It asks first, as from Versions' ⋯, and Cancel keeps the change
		const confirm = page.getByRole('alertdialog', { name: /^Discard changes to/ });
		await expect(confirm).toBeVisible();
		await confirm.getByRole('button', { name: 'Cancel' }).click();
		await expect(confirm).toBeHidden();
		expect(await workspace.exists('garden-plan.md')).toBe(true);

		// Search everywhere keeps the words and finds the pages
		await page.keyboard.press('Meta+k');
		await search.fill('garden');
		await palette.getByRole('option', { name: 'Search everywhere for “garden”' }).click();
		await expect(chip).toHaveCount(0);
		await expect(search).toHaveValue('garden');
		await expect(options('Pages').filter({ hasText: /^Garden plan/ })).toBeVisible();
		await page.keyboard.press('Escape');

		// Kioku settings: the Settings chip, which ⌫ on the empty field takes away, and the same order with it or without
		await page.keyboard.press('Meta+Comma');
		await page.keyboard.press('Meta+k');
		await expect(chip).toHaveAccessibleName('Search everywhere, not only Settings');
		await expect(palette.getByRole('group')).toHaveText([/^Sections/, /^Common settings/]);
		await search.fill('size');
		const scoped = await options('Settings').allTextContents();
		await search.fill('');
		await search.press('Backspace');
		await expect(chip).toHaveCount(0);
		await search.fill('size');
		await expect(options('Settings')).toHaveText(scoped);
		await page.keyboard.press('Escape');

		// Home: the workspaces first
		await page.getByRole('button', { name: 'Home', exact: true }).click();
		await page.keyboard.press('Meta+k');
		await expect(chip).toHaveCount(0);
		await expect(palette.getByRole('group').first()).toHaveAccessibleName('Workspaces');
	});

	test('should find every page from a database, its own rows first and its actions after any page', async ({
		page,
		workspace
	}) => {
		await workspace.write('filing.md', '---\ntitle: Filing\n---\n');
		await workspace.write('reading-list/filters.md', '---\ntitle: Filters\n---\n');
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });

		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('fil');

		const groups = palette.getByRole('group');
		await expect(groups.nth(0)).toHaveAccessibleName('Reading list');
		await expect(groups.nth(0).getByRole('option').first()).toHaveText(/^Filters/);
		await expect(groups.nth(1)).toHaveAccessibleName('Pages');
		await expect(groups.nth(1).getByRole('option').first()).toHaveText(/^Filing/);
		await expect(groups.nth(2)).toHaveAccessibleName('This database');
		await expect(groups.nth(2).getByRole('option')).toHaveText([/^Filter…/]);
	});

	test('should open a database’s Filter and Add a view from ⌘K, also with Filter folded into View settings', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		// The toolbar ⌘K asks shows first, as it does for a person picking from ⌘K on this page
		await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeVisible();
		const palette = page.getByRole('dialog', { name: 'Search' });
		const run = async (action: RegExp): Promise<void> => {
			await openPalette(page);
			await palette.getByRole('option', { name: action }).click();
			await expect(palette).toBeHidden();
		};
		const filterBy = page.getByPlaceholder('Filter by…');

		await run(/^Filter…/);
		await expect(filterBy).toBeVisible();
		await expect(filterBy).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(filterBy).toBeHidden();

		await run(/^Add view…/);
		await expect(page.getByRole('menuitem', { name: 'Table' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('menuitem', { name: 'Table' })).toBeHidden();

		// A narrow window folds Filter into View settings, which opens at it
		await page.setViewportSize({ width: 440, height: 800 });
		await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeHidden();
		await run(/^Filter…/);
		await expect(page.getByRole('dialog', { name: 'View settings' })).toBeVisible();
		await expect(filterBy).toBeVisible();
	});

	test('should open a page in a new tab with ⌘↵ and keep the preview off once hidden', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await expect(windowTabs(page)).toHaveCount(1);
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });
		await page.keyboard.press('Meta+k');
		await search.fill('garden');
		await page.keyboard.press('Meta+Enter');
		await expect(palette).toBeHidden();
		await expect(windowTabs(page)).toHaveCount(2);

		// On by default; an action says what it does there
		await page.keyboard.press('Meta+k');
		await search.fill('new database');
		await expect(palette.getByLabel('About New database')).toContainText('untitled database');
		await palette.getByRole('button', { name: 'Hide preview' }).click();
		await expect(palette.getByLabel('About New database')).toBeHidden();
		// Kept before the reload, which ends a call on its way
		await expect.poll(async () => (await deviceSettings(page))['searchPreview']).toBe(false);
		await page.reload();
		await expect(sidebar(page)).toBeVisible();
		await page.keyboard.press('Meta+k');
		await search.fill('new database');
		await expect(palette.getByRole('button', { name: 'Show preview' })).toBeVisible();
		await expect(palette.getByLabel('About New database')).toBeHidden();
	});
});
