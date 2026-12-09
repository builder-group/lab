import { expect, settled, showHistory, sidebar, sidebarTab, test, windowTabs } from '../test';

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
		await palette.getByRole('option', { name: /^Welcome/ }).click();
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

	test('should list commands above pages when the query names one, and an exact name first in any mode', async ({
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
		// By its name, or the start of another word for it, such as "chang" for Versions by "changes"
		for (const query of ['dark', 'markdown', 'versions', 'chang']) {
			await search.fill(query);
			await expect(groups.first()).toHaveAccessibleName('Commands');
		}
		// Found only inside another word for it, a command stays below the pages
		await search.fill('hange');
		await expect(groups.first()).toHaveAccessibleName('Pages');
		await expect(groups.nth(1)).toHaveAccessibleName('Commands');
		await page.keyboard.press('Escape');

		// A command's whole name runs it with ↵, even in Settings, where settings come first and one has the name among
		// its words, as Spotlight's top hit is an exact title
		await sidebarTab(page, 'Settings').click();
		await page.keyboard.press('Meta+k');
		await search.fill('connect an agent');
		await expect(groups.first()).toHaveAccessibleName('Commands');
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

	test('should run the app’s commands from ⌘K, each with its shortcut', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });
		const commands = palette.getByRole('group', { name: 'Commands' });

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
		await commands.getByRole('option', { name: /^Dark appearance/ }).click();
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
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('garden');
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

	test('should find Versions by what it shows, such as "chang"', async ({ page, workspace }) => {
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });

		await page.keyboard.press('Meta+k');
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('chang');
		await palette
			.getByRole('group', { name: 'Commands' })
			.getByRole('option', { name: /^Versions/ })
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
});
