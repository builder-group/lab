import fs from 'node:fs/promises';
import path from 'node:path';
import {
	box,
	clickOnHover,
	editor,
	expect,
	openDatabase,
	openRow,
	openTwoTabs,
	settled,
	sidebar,
	slide,
	tableRow,
	tabPane,
	test,
	windowTab,
	windowTabs
} from '../test';

test.describe('tabs', () => {
	test('should open a ⌘-clicked page in a tab behind, and switch tabs by clicking and by shortcut @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openTwoTabs(page);
		await expect(windowTab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');
		await expect(windowTab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'false');
		await expect(editor(page)).toContainText('one jar of marmalade');

		await windowTab(page, 'Garden plan').click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		await page.keyboard.press('Meta+1');
		await expect(windowTab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');
		await expect(editor(page)).toContainText('one jar of marmalade');
		await page.keyboard.press('Control+Tab');
		await expect(windowTab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
		await page.keyboard.press('Meta+Shift+BracketLeft');
		await expect(windowTab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');
		// ⌘9 is the last tab
		await page.keyboard.press('Meta+9');
		await expect(windowTab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
	});

	test('should open what opens a page in a tab behind from ⌘-click, and in front with ⇧: a view’s ↗, a menu’s row, the peek’s button, a search result and a title’s link', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'shelf.md',
			'---\ntitle: "About [[Garden plan]]"\n---\nBooks\n\n```kioku.view@1\ndatabase: reading-list\n```\n'
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page)
			.getByRole('treeitem', { name: /^About/ })
			.click();
		const shelf = windowTab(page, 'About Garden plan');
		const tabs = windowTabs(page);
		// Each opens its page in a tab of its own, behind this one
		const opensBehind = async (press: () => Promise<void>, title: string): Promise<void> => {
			const count = await tabs.count();
			await press();
			await expect(tabs).toHaveCount(count + 1);
			await expect(shelf).toHaveAttribute('aria-selected', 'true');
			await page.keyboard.press('Meta+9');
			await expect(windowTab(page, title).last()).toHaveAttribute('aria-selected', 'true');
			await page.keyboard.press('Meta+w');
			await expect(tabs).toHaveCount(count);
			await shelf.click();
		};
		const command: { modifiers: ['Meta'] } = { modifiers: ['Meta'] };

		const view = editor(page).getByRole('region', { name: /^Reading list · / });
		const open = view.getByRole('button', { name: 'Open Reading list' });
		await opensBehind(() => open.click(command), 'Reading list');
		await opensBehind(() => open.click({ button: 'middle' }), 'Reading list');
		const row = tableRow(page, 'Piranesi');
		await opensBehind(async () => {
			await row.click({ button: 'right', position: { x: 60, y: 16 } });
			await page.getByRole('menuitem', { name: 'Open as full page' }).click(command);
		}, 'Piranesi');
		await opensBehind(async () => {
			await clickOnHover(row, row.getByRole('button', { name: 'Open', exact: true }));
			await page.getByRole('button', { name: 'Open as full page' }).click(command);
			await page.keyboard.press('Escape');
		}, 'Piranesi');
		await opensBehind(async () => {
			await page.keyboard.press('Meta+k');
			await page.keyboard.type('Welcome');
			await page.getByRole('option', { name: /^Welcome/ }).click(command);
		}, 'Welcome');
		await opensBehind(
			() =>
				page.getByRole('main').getByRole('link', { name: 'Garden plan' }).first().click(command),
			'Garden plan'
		);

		await open.click({ modifiers: ['Meta', 'Shift'] });
		await expect(windowTab(page, 'Reading list')).toHaveAttribute('aria-selected', 'true');
		await expect(shelf).toHaveAttribute('aria-selected', 'false');
	});

	test('should reorder tabs by dragging one along the strip, the others sliding aside, with Escape putting it back', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openTwoTabs(page);
		await sidebar(page)
			.getByRole('treeitem', { name: 'Reading list', exact: true })
			.click({ modifiers: ['Meta'] });
		const tabs = windowTabs(page);
		await expect(tabs).toHaveText(['Welcome', 'Garden plan', 'Reading list']);
		const first = await box(tabs.first());
		const beforeFirst = { x: first.x + 4, y: first.y + first.height / 2 };

		// Mid-drag the others slide aside by the dragged tab's place, and Escape slides them back
		await slide(page, tabs.last(), beforeFirst, { isReleased: false });
		const by = (await box(tabs.nth(2))).width;
		await expect.poll(async () => (await box(tabs.first())).x).toBeGreaterThan(first.x + by / 2);
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await expect.poll(async () => (await box(tabs.first())).x).toBeCloseTo(first.x, 0);
		await expect(tabs).toHaveText(['Welcome', 'Garden plan', 'Reading list']);

		// Let go, it takes the place and stays selected, as a press selects it, and the strip keeps its width all along,
		// a moved tab growing in from nothing no more than any other
		const widths = await page.evaluateHandle(() => {
			const strip = document.querySelector('[role="tablist"][aria-label="Tabs"]');
			const seen = new Set<number>();
			const sample = (): void => {
				seen.add(Math.round(strip?.getBoundingClientRect().width ?? 0));
				requestAnimationFrame(sample);
			};
			sample();
			return seen;
		});
		await slide(page, tabs.last(), beforeFirst);
		await expect(tabs).toHaveText(['Reading list', 'Welcome', 'Garden plan']);
		await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
		// Once the strip has settled, no slide or width running in it
		await expect
			.poll(() =>
				page.evaluate(() => {
					const strip = document.querySelector('[role="tablist"][aria-label="Tabs"]');
					return strip?.hasAttribute('data-sorting') === true
						? -1
						: (strip?.getAnimations({ subtree: true }).length ?? 0);
				})
			)
			.toBe(0);
		expect(await widths.evaluate((seen) => seen.size)).toBe(1);

		// ⌥ and an arrow moves the tab with the keys
		await tabs.first().focus();
		await page.keyboard.press('Alt+ArrowRight');
		await expect(tabs).toHaveText(['Welcome', 'Reading list', 'Garden plan']);
	});

	test('should reach the tabs with Tab as one stop, move between them with the arrows and select with Enter', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openTwoTabs(page);
		const welcome = windowTab(page, 'Welcome');
		const garden = windowTab(page, 'Garden plan');

		// After Home in the band, the current tab is the strip's one stop, without the close buttons, then New tab
		await page.getByRole('button', { name: 'Home', exact: true }).focus();
		await page.keyboard.press('Tab');
		await expect(welcome).toBeFocused();
		await expect(welcome).toHaveAttribute('aria-selected', 'true');
		await page.keyboard.press('Tab');
		await expect(page.getByRole('button', { name: 'New tab', exact: true })).toBeFocused();

		// The arrows move the focus without selecting, and Enter selects
		await page.keyboard.press('Shift+Tab');
		await expect(welcome).toBeFocused();
		await page.keyboard.press('ArrowRight');
		await expect(garden).toBeFocused();
		await expect(welcome).toHaveAttribute('aria-selected', 'true');
		await page.keyboard.press('Enter');
		await expect(garden).toHaveAttribute('aria-selected', 'true');
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		await page.keyboard.press('Home');
		await expect(welcome).toBeFocused();
	});

	test('should show a tab again as it was left, its page kept while hidden taking no keys', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openTwoTabs(page);
		await editor(page).getByText('one jar of marmalade').click();

		await windowTab(page, 'Garden plan').click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		// The page left stays mounted, out of sight, so showing it again needs no read
		const texts = page.locator('[aria-label="Page text"]');
		await expect(texts).toHaveCount(2);
		await expect(texts.filter({ hasText: 'one jar of marmalade' })).toBeHidden();

		// ⌘F and typing reach the page shown, and nothing of the hidden one
		await page.keyboard.press('Meta+f');
		await expect(page.getByRole('searchbox', { name: 'Find in page' })).toHaveCount(1);
		await page.keyboard.press('Escape');
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans too.');
		await settled(page);
		await expect.poll(() => workspace.read('garden-plan.md')).toContain('Beans too.');
		expect(await workspace.read('welcome.md')).not.toContain('Beans');

		// Back, its text has the keys again, where they were
		await windowTab(page, 'Welcome').click();
		await expect(editor(page)).toContainText('one jar of marmalade');
		await expect(editor(page)).toBeFocused();
		await page.keyboard.type('Plums');
		await expect.poll(() => workspace.read('welcome.md')).toContain('Plums');
		expect(await workspace.read('garden-plan.md')).not.toContain('Plums');
	});

	test('should close a tab with ⌘W and reopen it with ⌘⇧T', async ({ page, workspace }) => {
		await workspace.open(page);
		await openTwoTabs(page);

		await page.keyboard.press('Meta+w');
		await expect(windowTabs(page)).toHaveCount(1);
		await expect(windowTab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
		await expect(editor(page)).toContainText('Tomatoes along the fence.');

		await page.keyboard.press('Meta+Shift+t');
		await expect(windowTabs(page)).toHaveCount(2);
		await expect(windowTab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');
		await expect(windowTabs(page).first()).toHaveAccessibleName('Welcome');

		// Closing the last tab leaves an empty one, not a closed window
		await page.keyboard.press('Meta+w');
		await page.keyboard.press('Meta+w');
		await expect(windowTabs(page)).toHaveCount(1);
		await expect(windowTab(page, 'New tab')).toBeVisible();
		await expect(page.getByRole('group', { name: 'Quick actions' })).toBeVisible();
	});

	test('should keep what a field was given when a key closes its tab or leaves its page', async ({
		page,
		workspace
	}) => {
		const schema = (): Promise<string> => workspace.read('reading-list/database.yaml');
		await workspace.open(page);
		await openTwoTabs(page);
		await openDatabase(page, 'Reading list');
		await page.getByRole('columnheader', { name: 'Rating' }).getByRole('button').first().click();
		await page.getByRole('textbox', { name: 'Property name' }).fill('Stars');
		await page.keyboard.press('Meta+BracketLeft');
		await expect.poll(schema).toContain('- name: Stars');

		await openDatabase(page, 'Reading list');
		await page.getByRole('button', { name: 'All books', exact: true }).click();
		await page.getByRole('menuitem', { name: 'Rename' }).click();
		await page.getByRole('textbox', { name: 'View name' }).fill('Every book');
		await page.keyboard.press('Meta+w');
		await expect(windowTab(page, 'Reading list')).toBeHidden();
		await expect.poll(schema).toContain('- name: Every book');
	});

	test('should open a new tab with ⌘T without creating a file', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		// Outside .git, where the index and git's own files change as they please
		const files = async (): Promise<string[]> =>
			(await fs.readdir(workspace.root, { recursive: true })).filter((p) => !p.startsWith('.git'));
		const before = await files();

		await page.keyboard.press('Meta+t');
		await expect(windowTabs(page)).toHaveCount(2);
		await expect(windowTab(page, 'New tab')).toHaveAttribute('aria-selected', 'true');
		// Home's rows in Home's order: new, open, import
		const actions = page.getByRole('group', { name: 'Quick actions' }).getByRole('button');
		for (const [i, name] of ['New page', 'Search', 'Import from Notion…'].entries()) {
			await expect(actions.nth(i)).toHaveAccessibleName(name);
		}
		await expect(actions).toHaveCount(3);
		// The pages opened last, the latest first, open in this tab
		const recent = page.getByRole('region', { name: 'Recently visited' }).getByRole('button');
		await expect(recent.first()).toHaveAccessibleName(/^Garden plan/);
		// Centered in the whole pane, its empty header included, as an empty state is
		await expect
			.poll(async () => {
				const [first, last, pane] = [
					await box(page.getByRole('group', { name: 'Quick actions' })),
					await box(page.getByRole('region', { name: 'Recently visited' })),
					await box(tabPane(page))
				];
				return Math.round(
					Math.abs(first.y + last.y + last.height - (2 * pane.y + pane.height)) / 2
				);
			})
			.toBeLessThanOrEqual(1);
		await settled(page);
		expect(await files()).toEqual(before);

		await recent.filter({ hasText: 'Welcome' }).click();
		await expect(windowTabs(page)).toHaveCount(2);
		await expect(windowTab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');
		await expect(editor(page)).toContainText('one jar of marmalade');
	});

	test('should go back and forward within a tab', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(windowTabs(page)).toHaveCount(1);
		await expect(editor(page)).toContainText('Tomatoes along the fence.');

		await page.keyboard.press('Meta+BracketLeft');
		await expect(windowTab(page, 'Welcome')).toBeVisible();
		await expect(editor(page)).toContainText('one jar of marmalade');
		await page.getByRole('button', { name: 'Forward', exact: true }).click();
		await expect(windowTab(page, 'Garden plan')).toBeVisible();
		await page.getByRole('button', { name: 'Back', exact: true }).click();
		await expect(windowTab(page, 'Welcome')).toBeVisible();
		// Opening another page drops what was ahead
		const forward = page.getByRole('button', { name: 'Forward', exact: true });
		await expect(forward).toBeEnabled();
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect(windowTab(page, 'Reading list')).toBeVisible();
		await expect(forward).toBeDisabled();
	});

	test('should come back with Back and Forward to where a long page was scrolled, as Notion does', async ({
		page,
		workspace
	}) => {
		const lines = Array.from({ length: 120 }, (_, i) => `Step ${String(i + 1)} of the season.`);
		await workspace.write(
			'garden-plan.md',
			`---\ntitle: Garden plan\n---\n${lines.join('\n\n')}\n`
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(editor(page)).toContainText('Step 120 of the season.');
		const scroller = page.locator('[data-page-scroll]').first();
		const scrolled = (): Promise<number> => scroller.evaluate((element) => element.scrollTop);
		await scroller.evaluate((element) => element.scrollTo({ top: 1000 }));
		await expect.poll(scrolled).toBeGreaterThan(990);

		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await expect(windowTab(page, 'Welcome')).toBeVisible();
		await page.keyboard.press('Meta+BracketLeft');
		await expect(windowTab(page, 'Garden plan')).toBeVisible();
		await expect.poll(scrolled).toBeGreaterThan(990);
		await expect.poll(scrolled).toBeLessThan(1010);

		// Forward comes back to the top of the short page, where it was left
		await page.keyboard.press('Meta+BracketRight');
		await expect(windowTab(page, 'Welcome')).toBeVisible();
		await expect.poll(scrolled).toBe(0);
	});

	test('should keep tabs across a reload, without pages that are gone', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openTwoTabs(page);
		await sidebar(page)
			.getByRole('treeitem', { name: 'Reading list' })
			.click({ modifiers: ['Meta'] });
		await windowTab(page, 'Garden plan').click();
		await expect(windowTabs(page)).toHaveCount(3);

		await page.reload();
		await expect(windowTabs(page)).toHaveCount(3);
		await expect(windowTab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
		await expect(editor(page)).toContainText('Tomatoes along the fence.');

		await fs.rm(path.join(workspace.root, 'welcome.md'));
		await page.reload();
		await expect(windowTabs(page)).toHaveCount(2);
		await expect(windowTab(page, 'Welcome')).toBeHidden();
		await windowTab(page, 'Reading list').click();
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeVisible();
	});

	test('should follow a renamed page and close a deleted one', async ({ page, workspace }) => {
		await workspace.open(page);
		await openTwoTabs(page);

		// Renamed while in the tab behind
		const row = sidebar(page).getByRole('treeitem', { name: 'Garden plan' });
		await clickOnHover(row, row.getByRole('button', { name: 'More' }));
		await page.getByRole('menuitem', { name: 'Rename' }).click();
		await page.keyboard.type('Vegetable plan');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('vegetable-plan.md')).toBe(true);
		await expect(windowTab(page, 'Vegetable plan')).toBeVisible();
		await expect(windowTab(page, 'Garden plan')).toBeHidden();

		// Renamed from its title while it shows
		await windowTab(page, 'Welcome').click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('Welcome');
		await title.fill('Hello');
		await title.press('Enter');
		await expect(windowTab(page, 'Hello')).toHaveAttribute('aria-selected', 'true');

		// The sidebar sorts the renamed page into place, which can move the row from under the pointer, so its menu
		// opens once the rename and the reads after it are done
		await expect(sidebar(page).getByRole('treeitem', { name: 'Hello' })).toBeVisible();
		await settled(page);
		const item = sidebar(page).getByRole('treeitem', { name: 'Vegetable plan' });
		await clickOnHover(item, item.getByRole('button', { name: 'More' }));
		await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
		await expect(windowTabs(page)).toHaveCount(1);
		await expect(windowTab(page, 'Hello')).toBeVisible();
	});

	test('should show the parent of a page moved to Trash in its tab, a row’s database, else go back, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const trashShown = async (): Promise<void> => {
			await page.getByRole('button', { name: 'Page actions' }).click();
			await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
		};

		// Matches Notion: a row's page, open as a full page, gives its tab to its database
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');
		await page.getByRole('button', { name: 'Open as full page' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');
		await trashShown();
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeVisible();
		await expect(windowTabs(page)).toHaveCount(1);
		await expect(windowTab(page, 'Reading list')).toHaveAttribute('aria-selected', 'true');

		// A page without a parent goes back to the page before it in the tab, never to an empty tab
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Garden plan');
		await trashShown();
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeVisible();
		await expect(windowTab(page, 'Reading list')).toHaveAttribute('aria-selected', 'true');
		await expect(windowTab(page, 'New tab')).toBeHidden();
	});
});
