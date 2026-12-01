import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, settled, showHistory, sidebar, sidebarTab, test, windowTabs } from './test';

test.describe('command palette', () => {
	test('should keep the keys typed right after ⌘K for its field, never the page behind it', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Garden plan');
		const before = await workspace.read('Garden plan.md');
		// Typed on without waiting for the palette, as a person does
		await page.keyboard.press('Meta+k');
		await page.keyboard.type('welc');
		const search = page
			.getByRole('dialog', { name: 'Search' })
			.getByRole('textbox', { name: 'Search pages or type a command' });
		await expect(search).toHaveValue('welc');
		await settled(page);
		expect(await workspace.read('Garden plan.md')).toBe(before);
	});

	test('should find a page by its title and by text inside it', async ({ page, workspace }) => {
		await workspace.open(page);
		const title = page.getByRole('textbox', { name: 'Page title' });
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });

		await page.keyboard.press('Meta+k');
		await search.fill('garden');
		await expect(palette.getByRole('button', { name: /^Garden plan/ })).toBeVisible();
		await search.press('Enter');
		await expect(palette).toBeHidden();
		await expect(title).toHaveValue('Garden plan');

		// Only the page's text has this word, so the index finds it by full-text search
		await page.keyboard.press('Meta+k');
		await search.fill('marmalade');
		await palette.getByRole('button', { name: /^Welcome.*marmalade/ }).click();
		await expect(title).toHaveValue('Welcome');
	});

	test('should fall back to the pages with most of the words when none has them all, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.write('Solar panel.md', 'Two panels on the roof.\n');
		await workspace.write('Cable list.md', 'Solar cable, 6 mm.\n');
		await workspace.write('Panel mounts.md', 'Brackets.\n');
		workspace.commit();
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });

		// Every word found: only those, no partial matches
		await page.keyboard.press('Meta+k');
		await search.fill('solar panel');
		await expect(palette.getByRole('group', { name: 'Pages' }).getByRole('button')).toHaveCount(1);
		await expect(palette.getByRole('group', { name: 'Partial matches' })).toHaveCount(0);

		// One word more, in the plural: the pages with most of the words, those with two before the one with one
		await search.fill('solar panel cables');
		const partial = palette.getByRole('group', { name: 'Partial matches' }).getByRole('button');
		await expect(partial).toHaveCount(3);
		await expect(partial.nth(2)).toHaveAccessibleName(/^Panel mounts/);
		await expect(palette.getByText('No matches')).toHaveCount(0);
	});

	test('should rank a title prefix above a word prefix and a substring', async ({
		page,
		workspace
	}) => {
		for (const name of ['Spill notes', 'Rapid pilot', 'Pillow fort']) {
			await workspace.write(`${name}.md`, 'Notes.\n');
		}
		workspace.commit();
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });

		await page.keyboard.press('Meta+k');
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('pil');
		const pages = palette.getByRole('group', { name: 'Pages' }).getByRole('button');
		await expect(pages).toHaveCount(3);
		await expect(pages.nth(0)).toHaveAccessibleName(/^Pillow fort/);
		await expect(pages.nth(1)).toHaveAccessibleName(/^Rapid pilot/);
		await expect(pages.nth(2)).toHaveAccessibleName(/^Spill notes/);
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
			palette.getByRole('group', { name: 'Pages' }).getByRole('button', { name: /^Pillars/ })
		).toBeVisible();
		await expect(palette.getByRole('button', { name: /^Pillars/ })).toHaveCount(1);
		// The rows of Pillars, such as Health, don't match "pillars" themselves
		await expect(palette.getByRole('group', { name: 'In Pillars' })).toBeHidden();
		await expect(palette.getByRole('button', { name: /^Health/ })).toBeHidden();
	});

	test('should rank Pillars first for "pil" and leave out scattered letters', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });

		await page.keyboard.press('Meta+k');
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('pil');
		const results = palette.getByRole('button');
		await expect(results.first()).toHaveAccessibleName(/^Pillars/);
		// "In page text" arrives last, from the index
		await expect(palette.getByRole('group', { name: 'In page text' })).toBeVisible();
		const top = await results.evaluateAll((buttons) =>
			buttons.slice(0, 3).map((b) => b.textContent ?? '')
		);
		expect(top.join('\n')).not.toContain('Progressive overload');
		await expect(palette.getByRole('button', { name: /^Progressive overload/ })).toBeHidden();
	});

	test('should list pages opened lately first, then the ones edited last, among titles that match alike', async ({
		page,
		workspace
	}) => {
		// Two old copies of a template, last edited a year ago, and the one in use, edited this week
		await workspace.write('Templates kit/Weekly review DB.md', 'An old copy.\n');
		await workspace.write('Templates kit 2/Weekly review DB.md', 'Another old copy.\n');
		await workspace.write('Cycles/Weekly review and retro.md', 'The one in use.\n');
		const yearAgo = new Date('2025-11-20T10:00:00');
		for (const copy of [
			'Templates kit/Weekly review DB.md',
			'Templates kit 2/Weekly review DB.md'
		]) {
			await fs.utimes(path.join(workspace.root, copy), yearAgo, yearAgo);
		}
		workspace.commit();
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });

		// While none was opened, the one edited last comes first, though a shorter title matches alike
		await page.keyboard.press('Meta+k');
		await search.fill('weekly review');
		const pages = palette.getByRole('group', { name: 'Pages' }).getByRole('button');
		await expect(pages.first()).toHaveAccessibleName(/^Weekly review and retro/);
		await pages.nth(1).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Weekly review DB');
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();

		// Then the copy opened lately comes first. Before typing only Recent shows, as in Notion, without the page
		// that is open
		await page.keyboard.press('Meta+k');
		const recent = palette.getByRole('group', { name: 'Recent' }).getByRole('button');
		await expect(recent.first()).toHaveAccessibleName(/^Weekly review DB/);
		await expect(recent.filter({ hasText: 'Welcome' })).toHaveCount(0);
		await expect(palette.getByRole('group', { name: 'Commands' })).toHaveCount(0);
		await search.fill('weekly review');
		await expect(pages.first()).toHaveAccessibleName(/^Weekly review DB/);
		await expect(pages.nth(1)).toHaveAccessibleName(/^Weekly review and retro/);
	});

	test('should list commands above pages when the query names one', async ({ page, workspace }) => {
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
	});

	test('should rank pages put away as archived or deprecated after all others', async ({
		page,
		workspace
	}) => {
		await workspace.write('Deprecated/Plan.md', 'An old plan.\n');
		await workspace.write('Old plans.md', '---\nArchived: true\n---\nKept for the record.\n');
		await workspace.write('Plans/Plan B.md', '---\nStatus: Deprecated\n---\n');
		workspace.commit();
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });

		await page.keyboard.press('Meta+k');
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('plan');
		const pages = palette.getByRole('group', { name: 'Pages' }).getByRole('button');
		// Plan and Plan B start with the query, Garden plan only has a word that does, yet it leads
		await expect(pages.first()).toHaveAccessibleName(/^Garden plan/);
		await expect(pages).toHaveCount(4);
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
			pages.getByRole('button', { name: /^Ideas.*Work \/ Notes \/ Projects/ })
		).toBeVisible();
		await expect(
			pages.getByRole('button', { name: /^Ideas.*Home \/ Notes \/ Projects/ })
		).toBeVisible();
	});

	test('should mark the word starts a title matched, never letters scattered through it', async ({
		page,
		workspace
	}) => {
		await workspace.write('LifeOS.md', 'Dashboard.\n');
		await workspace.write('Sunny Fields The Life Podcast.md', 'Episodes.\n');
		await workspace.write('Weekly Review & Retro.md', 'Every Sunday.\n');
		workspace.commit();
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });
		const pages = palette.getByRole('group', { name: 'Pages' });

		await page.keyboard.press('Meta+k');
		await search.fill('lifeos');
		await expect(pages.getByRole('button', { name: /^LifeOS/ }).locator('mark')).toHaveText(
			'LifeOS'
		);
		await expect(pages.getByRole('button', { name: /^Sunny Fields/ })).toHaveCount(0);

		await search.fill('review week');
		await expect(
			pages.getByRole('button', { name: /^Weekly Review & Retro/ }).locator('mark')
		).toHaveText(['Week', 'Review']);

		await search.fill('wrr');
		await expect(
			pages.getByRole('button', { name: /^Weekly Review & Retro/ }).locator('mark')
		).toHaveText(['W', 'R', 'R']);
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
		const markdown = commands.getByRole('button', { name: /^Edit as Markdown/ });
		await expect(markdown).toContainText('⇧⌘\\');
		await search.press('Enter');
		await expect(page.getByRole('textbox', { name: 'Markdown text' })).toBeVisible();

		await page.keyboard.press('Meta+k');
		await search.fill('sidebar');
		await expect(commands.getByRole('button', { name: /^Toggle sidebar/ })).toContainText('⌘\\');
		await search.press('Enter');
		await expect(sidebar(page)).toBeHidden();

		await page.keyboard.press('Meta+k');
		await search.fill('theme');
		await commands.getByRole('button', { name: /^Dark appearance/ }).click();
		await expect(page.locator('html')).toHaveClass(/dark/);
	});

	test('should open a page from a review in the tab that shows it, not a second one', async ({
		page,
		workspace
	}) => {
		await workspace.write('Garden plan.md', 'Tomatoes by the wall.\n');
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
			.getByRole('button', { name: /^Garden plan/ })
			.first()
			.click();
		await expect(windowTabs(page)).toHaveCount(2);
		await expect(page.getByRole('tab', { name: 'Garden plan', exact: true })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Garden plan');
	});

	test('should find Versions by what it shows, such as "chang"', async ({ page, workspace }) => {
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });

		await page.keyboard.press('Meta+k');
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('chang');
		await palette
			.getByRole('group', { name: 'Commands' })
			.getByRole('button', { name: /^Versions/ })
			.click();
		await expect(palette).toBeHidden();
		await expect(sidebarTab(page, 'Versions')).toHaveAttribute('aria-selected', 'true');
	});
});
