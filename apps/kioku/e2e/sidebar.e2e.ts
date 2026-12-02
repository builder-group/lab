import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { changesList, clickOnHover, expect, sidebar, sidebarTab, test } from './test';

/** Where an element is on screen, failing the test when it isn't shown */
async function box(
	locator: Locator
): Promise<{ x: number; y: number; width: number; height: number }> {
	const found = await locator.boundingBox();
	expect(found).not.toBeNull();
	return found ?? { x: 0, y: 0, width: 0, height: 0 };
}

function overlaps(
	a: { x: number; y: number; width: number; height: number },
	b: { x: number; y: number; width: number; height: number }
): boolean {
	return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Search, the tabs and the workspace, each where it is in the sidebar */
async function frame(page: Page) {
	const bar = sidebar(page);
	return {
		search: await box(bar.getByRole('button', { name: 'Search' })),
		tabs: await box(bar.getByRole('tablist', { name: 'Sidebar tabs' })),
		workspace: await box(bar.locator('footer').getByRole('button').first()),
		sidebar: await box(bar)
	};
}

test.describe('sidebar', () => {
	test('should keep search, the tabs and the workspace in place in both tabs', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes by the wall.\n'
		);
		await workspace.open(page);
		const home = await frame(page);
		// Search on top, and the bar at the bottom: the workspace, then the modes beside it
		expect(home.search.y).toBeLessThan(home.tabs.y);
		expect(home.tabs.y).toBeGreaterThan(home.sidebar.y + home.sidebar.height - 48);
		expect(home.workspace.x).toBeLessThan(home.tabs.x);
		expect(home.workspace.y + home.workspace.height).toBeGreaterThan(
			home.sidebar.y + home.sidebar.height - 48
		);
		await expect(sidebar(page).getByRole('tree', { name: 'Pages' })).toBeVisible();
		// The modes are icons, named with their shortcut on hover, Versions with what waits there: the change made
		// outside Kioku, which waits only for a version
		await sidebarTab(page, 'Versions').hover();
		await expect(page.locator('[data-slot="tooltip"]')).toHaveText(
			/^Versions · 1 not in a version yet\s*⇧⌘G$/
		);

		await sidebarTab(page, 'Versions').click();
		await expect(changesList(page)).toBeVisible();
		await expect(sidebar(page).getByRole('tree', { name: 'Pages' })).toBeHidden();
		const versions = await frame(page);
		expect(versions.search).toEqual(home.search);
		expect(versions.tabs).toEqual(home.tabs);
		expect(versions.workspace).toEqual(home.workspace);

		// Search opens ⌘K from either tab
		await sidebar(page).getByRole('button', { name: 'Search' }).click();
		await expect(page.getByRole('dialog', { name: 'Search' })).toBeVisible();
		await page.keyboard.press('Escape');

		await sidebarTab(page, 'Home').click();
		await expect(sidebar(page).getByRole('tree', { name: 'Pages' })).toBeVisible();
	});

	test('should move through the pages as a tree from one Tab stop, with arrows, Enter and Shift+F10', async ({
		page,
		workspace
	}) => {
		await workspace.write('garden-plan/seeds.md', '---\ntitle: Seeds\n---\nBeans by the fence.\n');
		await workspace.open(page);
		const tree = sidebar(page).getByRole('tree', { name: 'Pages' });
		const row = (name: string): Locator => tree.getByRole('treeitem', { name, exact: true });
		const names = (await tree.getByRole('treeitem').allInnerTexts()).map((t) => t.trim());
		// One Tab stop for the whole tree, its first row until another is focused
		await expect(tree.locator('[tabindex="0"]')).toHaveCount(1);
		await expect(tree.locator('[tabindex="0"]')).toHaveAccessibleName(names[0] ?? '');

		await row('Garden plan').focus();
		await expect(tree.locator('[tabindex="0"]')).toHaveAccessibleName('Garden plan');
		const at = names.indexOf('Garden plan');
		await page.keyboard.press('ArrowDown');
		await expect(row(names[at + 1] ?? '')).toBeFocused();
		await page.keyboard.press('ArrowUp');
		await expect(row('Garden plan')).toBeFocused();

		// → opens a row, then goes to its first row inside; ← goes back to the parent, then closes it
		await expect(row('Garden plan')).toHaveAttribute('aria-expanded', 'false');
		await page.keyboard.press('ArrowRight');
		await expect(row('Garden plan')).toHaveAttribute('aria-expanded', 'true');
		await page.keyboard.press('ArrowRight');
		await expect(row('Seeds')).toBeFocused();
		await expect(row('Seeds')).toHaveAttribute('aria-level', '2');
		await page.keyboard.press('ArrowLeft');
		await expect(row('Garden plan')).toBeFocused();
		await page.keyboard.press('ArrowLeft');
		await expect(row('Seeds')).toBeHidden();

		// Shift+F10 opens the row's menu, Escape gives the keys back to the row, and Enter opens the page
		await page.keyboard.press('Shift+F10');
		await expect(page.getByRole('menuitem', { name: 'Move to Trash' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('menu')).toBeHidden();
		await row('Garden plan').focus();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Garden plan');
	});

	test('should fold Pages and Favorites from their headings, kept after a reload', async ({
		page,
		workspace
	}) => {
		await workspace.write('kioku.yaml', '$kioku: workspace@1\nfavorites:\n  - garden-plan.md\n');
		await workspace.open(page);
		const bar = sidebar(page);
		await bar.getByRole('button', { name: 'Pages', exact: true }).click();
		await expect(bar.getByRole('tree', { name: 'Pages' })).toBeHidden();
		await expect(bar.getByRole('button', { name: 'Pages', exact: true })).toHaveAttribute(
			'aria-expanded',
			'false'
		);
		await bar.getByRole('button', { name: 'Favorites', exact: true }).click();
		await expect(bar.getByRole('tree', { name: 'Favorites' })).toBeHidden();

		await page.reload();
		await expect(bar.getByRole('button', { name: 'Favorites', exact: true })).toBeVisible();
		await expect(bar.getByRole('tree', { name: 'Favorites' })).toBeHidden();
		await expect(bar.getByRole('tree', { name: 'Pages' })).toBeHidden();
		await bar.getByRole('button', { name: 'Pages', exact: true }).click();
		await expect(bar.getByRole('tree', { name: 'Pages' })).toBeVisible();
	});

	test('should fold the breadcrumb into "…" and keep it clear of the controls', async ({
		page,
		workspace
	}) => {
		const deep = 'Research/Research archive/Reading notes from the long winter/Chapter summaries';
		await fs.mkdir(path.join(workspace.root, deep), { recursive: true });
		await workspace.write('Research.md', 'Research.\n');
		await workspace.write('Research/Research archive.md', 'Archive.\n');
		await workspace.write(
			'Research/Research archive/Reading notes from the long winter.md',
			'Notes.\n'
		);
		await workspace.write(`${deep}.md`, 'Summaries.\n');
		await workspace.write(`${deep}/Deep page.md`, 'Deep.\n');
		workspace.commit('Add a deep path');
		await page.setViewportSize({ width: 1440, height: 900 });
		await workspace.open(page);
		await page.keyboard.press('Meta+k');
		await page.getByRole('textbox', { name: 'Search pages or type a command' }).fill('Deep page');
		await page.keyboard.press('Enter');
		const crumbs = page.getByRole('main').getByRole('navigation', { name: 'Breadcrumb' });
		await expect(crumbs.getByRole('button', { name: 'Deep page' })).toBeVisible();
		await expect(crumbs.getByRole('button', { name: 'Show hidden parents' })).toBeHidden();

		// Narrow, the middle folds into "…", the first parent and the page stay
		await page.setViewportSize({ width: 820, height: 800 });
		const fold = crumbs.getByRole('button', { name: 'Show hidden parents' });
		await expect(fold).toBeVisible();
		await expect(crumbs.getByRole('button', { name: 'Deep page' })).toBeVisible();
		const star = await box(page.getByRole('button', { name: 'Add to Favorites' }));
		const menu = await box(page.getByRole('button', { name: 'Page actions' }));
		const nav = await box(crumbs);
		expect(overlaps(nav, star)).toBe(false);
		expect(overlaps(nav, menu)).toBe(false);

		// "…" lists the folded parents and opens one
		await fold.click();
		await page.getByRole('menuitem', { name: 'Research archive' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Research archive');
	});

	test('should add a row to a database from its + in the sidebar, opened with the caret in its title, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const row = sidebar(page).getByRole('treeitem', { name: 'Reading list', exact: true });
		await clickOnHover(row, row.getByRole('button', { name: 'New page inside' }));
		await expect.poll(() => workspace.exists('reading-list/untitled.md')).toBe(true);
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toBeFocused();
		await page.keyboard.type('Kindred');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('reading-list/kindred.md')).toBe(true);
		// A row of the database, not a page in the sidebar
		await expect(sidebar(page).getByRole('treeitem', { name: 'Kindred' })).toHaveCount(0);
	});
});
