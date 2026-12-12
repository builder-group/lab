import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
	box,
	changesList,
	clickOnHover,
	expect,
	holdCalls,
	overlaps,
	settled,
	sidebar,
	sidebarTab,
	test,
	windowTabs
} from '../test';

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
	test('should open a row’s ⋯ menu to its right, its top at the row’s, as Notion’s, leaving the rows under it in sight', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const row = sidebar(page).getByRole('treeitem', { name: 'Welcome', exact: true });
		await clickOnHover(row, row.getByRole('button', { name: 'More' }));
		const menu = page.getByRole('menu');
		await expect(menu).toBeVisible();
		const [more, open, line] = [
			await box(row.getByRole('button', { name: 'More' })),
			await box(menu),
			await box(row.locator(':scope > *').first())
		];
		expect(open.x).toBeGreaterThanOrEqual(more.x + more.width - 1);
		expect(Math.abs(open.y - line.y)).toBeLessThan(8);
	});

	test('should fade a long label at its end in the sidebar as in the window tab, by one rule @visual', async ({
		page,
		workspace
	}) => {
		const title = 'A reading list for the long winter evenings by the fire';
		await workspace.write('reading.md', `---\ntitle: ${title}\n---\nDune.\n`);
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: title }).click();
		const labels = [
			sidebar(page).getByRole('treeitem', { name: title }).getByText(title, { exact: true }),
			windowTabs(page).filter({ hasText: title }).getByText(title, { exact: true })
		];
		const looks = await Promise.all(
			labels.map((label) =>
				label.evaluate((element) => {
					const style = getComputedStyle(element);
					return {
						mask: style.webkitMaskImage || style.maskImage,
						overflow: style.textOverflow,
						isCut: element.scrollWidth > element.clientWidth
					};
				})
			)
		);
		// Both run out of room and fade over their end, with no ellipsis, the same ramp in both
		for (const look of looks) {
			expect(look.isCut).toBe(true);
			expect(look.mask).toContain('linear-gradient');
			expect(look.overflow).not.toBe('ellipsis');
		}
		expect(looks[0]?.mask).toBe(looks[1]?.mask);
	});

	test('should keep search, the tabs and the workspace in place in both tabs', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes by the wall.\n'
		);
		await workspace.open(page);
		// Search on top, and the bar at the bottom: the workspace, then the modes beside it
		await expect
			.poll(async () => {
				const { search, tabs, workspace, sidebar } = await frame(page);
				const foot = sidebar.y + sidebar.height - 48;
				return [
					search.y < tabs.y,
					tabs.y > foot,
					workspace.x < tabs.x,
					workspace.y + workspace.height > foot
				];
			})
			.toEqual([true, true, true, true]);
		const home = await frame(page);
		await expect(sidebar(page).getByRole('tree', { name: 'Pages' })).toBeVisible();
		// The modes are icons, named with their shortcut on hover, Versions with what waits there: the change made
		// outside Kioku, which waits only for a version
		await sidebarTab(page, 'Versions').hover();
		await expect(page.locator('[data-slot="tooltip"]')).toHaveText(
			/^Versions · 1 not in a version yet\s*⇧⌘G$/
		);

		// eslint-disable-next-line e2e/hover-then-click -- the tab shows without a hover, hovered for its tooltip
		await sidebarTab(page, 'Versions').click();
		await expect(changesList(page)).toBeVisible();
		await expect(sidebar(page).getByRole('tree', { name: 'Pages' })).toBeHidden();
		// The workspace starts where it did and the modes end where they did; the current mode's name, wider for
		// Versions, takes room from a long workspace name between them
		const edges = (shown: Awaited<ReturnType<typeof frame>>): number[] => [
			shown.workspace.x,
			shown.workspace.y,
			shown.tabs.x + shown.tabs.width,
			shown.tabs.y
		];
		await expect
			.poll(async () => {
				const versions = await frame(page);
				return [versions.search, edges(versions)];
			})
			.toEqual([home.search, edges(home)]);

		// Search opens ⌘K from either tab
		await sidebar(page).getByRole('button', { name: 'Search' }).click();
		await expect(page.getByRole('dialog', { name: 'Search' })).toBeVisible();
		await page.keyboard.press('Escape');

		await sidebarTab(page, 'Pages').click();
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
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Garden plan');
	});

	test('should fold Pages and Favorites from their headings, kept after a reload', async ({
		page,
		workspace
	}) => {
		await workspace.write('kioku.yaml', 'format: 1\nfavorites:\n  - garden-plan\n');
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
		// The results follow the field, so Enter waits for the page among them
		await expect(
			page.getByRole('dialog', { name: 'Search' }).getByRole('option', { name: /^Deep page/ })
		).toBeVisible();
		await page.keyboard.press('Enter');
		const crumbs = page.getByRole('main').getByRole('navigation', { name: 'Breadcrumb' });
		await expect(crumbs.getByRole('button', { name: 'Deep page' })).toBeVisible();
		await expect(crumbs.getByRole('button', { name: 'Show hidden parents' })).toBeHidden();

		// Narrow, the middle folds into "…", the first parent and the page stay
		await page.setViewportSize({ width: 820, height: 800 });
		const fold = crumbs.getByRole('button', { name: 'Show hidden parents' });
		await expect(fold).toBeVisible();
		await expect(crumbs.getByRole('button', { name: 'Deep page' })).toBeVisible();
		const star = page.getByRole('button', { name: 'Add to Favorites' });
		const menu = page.getByRole('button', { name: 'Page actions' });
		// Read again until the fold has settled after the resize
		await expect
			.poll(async () => {
				const nav = await box(crumbs);
				return [overlaps(nav, await box(star)), overlaps(nav, await box(menu))];
			})
			.toEqual([false, false]);

		// "…" lists the folded parents, its menu staying while the window narrows on, and opens one
		await fold.click();
		await expect(page.getByRole('menu')).toBeVisible();
		await page.setViewportSize({ width: 816, height: 800 });
		await settled(page);
		await page.getByRole('menuitem', { name: 'Research archive' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Research archive');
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

	test('should show a row’s + before its ⋯ on hover, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		for (const name of ['Reading list', 'Garden plan']) {
			const row = sidebar(page).getByRole('treeitem', { name, exact: true });
			await row.hover();
			const [add, more] = await Promise.all([
				box(row.getByRole('button', { name: 'New page inside' })),
				box(row.getByRole('button', { name: 'More' }))
			]);
			expect(add.x).toBeLessThan(more.x);
		}
	});

	test('should list a database’s views under it and open the database on the one clicked, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const tree = sidebar(page).getByRole('tree', { name: 'Pages' });
		const database = tree.getByRole('treeitem', { name: 'Reading list', exact: true });
		await clickOnHover(database, database.getByRole('button', { name: 'Show views' }));

		// Its views one level in, in database.yaml's order, and none of its rows
		const views = tree.locator('[role="treeitem"][aria-level="2"]');
		await expect(views).toHaveText(['All books', 'Finished']);
		await expect(tree.getByRole('treeitem', { name: 'Piranesi' })).toHaveCount(0);

		// A click opens the database on that view, marked while the database shows it
		const finished = tree.getByRole('treeitem', { name: 'Finished', exact: true });
		await finished.click();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		await expect(page.getByLabel('1 of 3 pages', { exact: true })).toBeVisible();
		await expect(finished).toHaveAttribute('aria-selected', 'true');
		await expect(database).toHaveAttribute('aria-selected', 'false');
		// The database holds the current view, so it takes no hover of its own beside it
		await expect(database).toHaveAttribute('data-current-within');

		// A view picked in the database marks its own row
		await page.getByRole('button', { name: 'All books', exact: true }).click();
		await expect(tree.getByRole('treeitem', { name: 'All books', exact: true })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(finished).toHaveAttribute('aria-selected', 'false');

		// Another page and back to the database by a view: it shows that view again
		await tree.getByRole('treeitem', { name: 'Garden plan' }).click();
		await finished.click();
		await expect(page.getByLabel('1 of 3 pages', { exact: true })).toBeVisible();

		// A middle click opens it in a tab behind, as a page's row does
		await tree.getByRole('treeitem', { name: 'Garden plan' }).click();
		await finished.click({ button: 'middle' });
		await expect(page.getByRole('tab', { name: 'Reading list' })).toBeVisible();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Garden plan');
	});

	test('should show a name typed in a row at once, while the rename is on its way, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const tree = sidebar(page);
		const row = tree.getByRole('treeitem', { name: 'Garden plan' });
		await clickOnHover(row, row.getByRole('button', { name: 'More' }));
		await page.getByRole('menuitem', { name: 'Rename' }).click();
		await page.keyboard.type('Vegetable plan');
		const release = await holdCalls(page, 'retitle_page');
		await page.keyboard.press('Enter');
		await expect(tree.getByRole('treeitem', { name: 'Vegetable plan' })).toBeVisible();
		await expect(tree.getByRole('treeitem', { name: 'Garden plan' })).toHaveCount(0);
		release();
		await expect.poll(() => workspace.exists('vegetable-plan.md')).toBe(true);
		await expect(tree.getByRole('treeitem', { name: 'Vegetable plan' })).toBeVisible();
	});

	test('should star a page into Favorites and kioku.yaml', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await page.getByRole('button', { name: 'Add to Favorites' }).click();

		const favorites = sidebar(page).getByRole('tree', { name: 'Favorites' });
		await expect(favorites.getByRole('treeitem', { name: 'Garden plan' })).toBeVisible();
		// A new kioku.yaml starts with its format's tag
		await expect
			.poll(() => workspace.read('kioku.yaml').catch(() => ''))
			.toBe('format: 1\nfavorites:\n  - garden-plan\n');

		// From a favorite, like from its row under Pages
		await sidebar(page)
			.getByRole('tree', { name: 'Pages' })
			.getByRole('treeitem', { name: 'Welcome' })
			.click();
		await favorites.getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Garden plan');

		await page.getByRole('button', { name: 'Remove from Favorites' }).click();
		await expect(favorites).toBeHidden();
		await expect.poll(() => workspace.read('kioku.yaml')).toBe('format: 1\n');
	});

	test('should scroll the opened page’s row into view clear of the list’s fade', async ({
		page,
		workspace
	}) => {
		await page.setViewportSize({ width: 1280, height: 560 });
		for (let i = 1; i <= 30; i++) {
			const n = String(i).padStart(2, '0');
			await workspace.write(`note-${n}.md`, `---\ntitle: Note ${n}\n---\nText.\n`);
		}
		workspace.commit();
		await workspace.open(page);
		await page.keyboard.press('Meta+k');
		await page
			.getByRole('dialog', { name: 'Search' })
			.getByRole('textbox', { name: 'Search pages or type a command' })
			.fill('Note 24');
		await page.keyboard.press('Enter');

		// Stopped above the 24px the list fades out over at its foot, as a Mac's list scrolls a row whole into view
		const row = sidebar(page).getByRole('treeitem', { name: 'Note 24' });
		const list = sidebar(page).getByRole('tabpanel');
		await expect
			.poll(async () => {
				const [r, l] = [await box(row), await box(list)];
				return Math.round(l.y + l.height - (r.y + r.height));
			})
			.toBeGreaterThanOrEqual(24);
	});
});
