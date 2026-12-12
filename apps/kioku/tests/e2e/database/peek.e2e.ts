import type { Page } from '@playwright/test';
import {
	block,
	box,
	clickOnHover,
	deviceSettings,
	expect,
	expectPage,
	holdCalls,
	openDatabase,
	openRow,
	overlaps,
	pageColumn,
	settled,
	sidebar,
	tableRow,
	tabPane,
	test
} from '../test';

/**
 * Checks, as layout settles, that the side peek docks beside the tab's pane, never over it, and leaves the pane at
 * least `least` wide
 */
async function expectPeekDocked(page: Page, least: number): Promise<void> {
	const peek = page.getByRole('complementary', { name: 'Side peek' });
	await expect
		.poll(async () => {
			const [pane, peekBox] = [await box(tabPane(page)), await box(peek)];
			if (overlaps(peekBox, pane)) {
				return 'over the pane';
			}
			return pane.width >= least - 1 ? 'docked' : 'docked, squashing the pane';
		})
		.toBe('docked');
}

test.describe('row peek', () => {
	test('should show a row opened in the side peek with its text at once, its page read as the button went down', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'reading-list/piranesi.md',
			'---\ntitle: Piranesi\nStatus: Done\n---\nThe House is valuable beyond all measure.\n'
		);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const row = tableRow(page, 'Piranesi');
		await row.locator('[data-row-title]').hover();
		await row.getByRole('button', { name: 'Open', exact: true }).hover();
		await page.mouse.down();
		await settled(page, 0);
		const release = await holdCalls(page, 'read_page');
		await page.mouse.up();
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');
		await expect(peek.getByRole('textbox', { name: 'Page text' })).toContainText(
			'valuable beyond all measure'
		);
		release();
	});

	test('should open a row in a side peek, edit it, move with the arrows and close with Escape @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page.getByRole('columnheader', { name: 'Rating' }).getByRole('button').click();
		await page.getByRole('dialog').getByRole('button', { name: 'Sort', exact: true }).click();
		await page.getByRole('button', { name: 'Sort descending' }).click();

		// A row opens beside its view, which stays usable, like Notion's default for tables
		await openRow(page, 'Piranesi');
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		const title = peek.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('Piranesi');
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		// The bar has the page's own actions
		await expect(peek.getByRole('button', { name: 'Page actions' })).toBeVisible();
		await expect(peek.getByRole('button', { name: 'Add to Favorites' })).toBeVisible();
		await expect(page.getByRole('row').filter({ hasText: 'Piranesi' })).toHaveAttribute(
			'data-peeked',
			''
		);

		// Its text and properties edit like the page's own
		await peek.getByRole('textbox', { name: 'Page text' }).click();
		await page.keyboard.type('Reread the statues.');
		await expect
			.poll(() => workspace.read('reading-list/piranesi.md'))
			.toContain('Reread the statues.');

		// ↓ and ↑ move through the view's rows in its order once the keys are out of the text
		await peek.getByRole('button', { name: 'Next page' }).click();
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('The Dispossessed');
		await page.keyboard.press('ArrowDown');
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText(
			'Four Thousand Weeks'
		);
		await page.keyboard.press('ArrowUp');
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('The Dispossessed');

		await page.keyboard.press('Escape');
		await expect(peek).toBeHidden();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
	});

	test('should bring a page’s side peek back with Back and Forward, and leave one that was closed closed', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		const peeked = peek.getByRole('textbox', { name: 'Page title' });
		const back = page.getByRole('button', { name: 'Back', exact: true });
		const forward = page.getByRole('button', { name: 'Forward', exact: true });
		await openRow(page, 'Piranesi');
		await expect(peeked).toHaveText('Piranesi');

		// Another page in the tab, here the peek's own in full, leaves the peek with the page before
		await peek.getByRole('button', { name: 'Open as full page' }).click();
		await expect(peek).toBeHidden();
		await back.click();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		await expect(peeked).toHaveText('Piranesi');
		await forward.click();
		await expect(peek).toBeHidden();

		// Closed on its page, it stays closed
		await back.click();
		await peek.getByRole('button', { name: 'Close side peek' }).click();
		await expect(peek).toBeHidden();
		await forward.click();
		await back.click();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		await settled(page);
		await expect(peek).toBeHidden();
	});

	test('should close the side peek on the first Escape after it opens, wherever the keys are, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const peek = page.getByRole('complementary', { name: 'Side peek' });

		// Opened by the row's Open, the keys go into the peek with it, so the first Escape closes it
		await openRow(page, 'Piranesi');
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');
		await page.keyboard.press('Escape');
		await expect(peek).toBeHidden();

		// And again at once, before the peek has finished easing open
		await openRow(page, 'The Dispossessed');
		await page.keyboard.press('Escape');
		await expect(peek).toBeHidden();

		// Wherever the keys are, as long as nothing else takes Escape: here a click on the page beside it left them on
		// the window
		await openRow(page, 'Piranesi');
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');
		const pane = await box(tabPane(page));
		await page.mouse.click(pane.x + pane.width / 2, pane.y + pane.height - 40);
		await expect
			.poll(() => page.evaluate(() => document.activeElement?.closest('[data-peek]') == null))
			.toBe(true);
		await page.keyboard.press('Escape');
		await expect(peek).toBeHidden();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
	});

	test('should close the peek on a second Escape once the caret was in its text, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await peek.getByRole('textbox', { name: 'Page text' }).click();
		await page.keyboard.type('A house of tides.');

		// The first Escape selects the block, as on a page, the second closes the peek
		await page.keyboard.press('Escape');
		await expect(peek).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(peek).toBeHidden();
		await expect
			.poll(() => workspace.read('reading-list/piranesi.md'))
			.toContain('A house of tides.');
	});

	test('should open a table’s new row in the side peek, with the keys typed at once in its title and text', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();

		// No waits, as a person types right after New
		await page.getByRole('button', { name: 'New page in Reading list' }).click();
		await page.keyboard.type('Kindred');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Lent by a friend.');

		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Kindred');
		await expectPage(workspace, 'reading-list/kindred.md', {
			title: 'Kindred',
			body: 'Lent by a friend.\n'
		});
		// The table stays beside it, with the new row marked as the peeked one
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		await expect(page.getByRole('row').filter({ hasText: 'Kindred' })).toHaveAttribute(
			'data-peeked',
			''
		);
		expect(await workspace.exists('reading-list/untitled.md')).toBe(false);
	});

	test('should name a new row “New page” in its row before a title is typed, as its peek and Notion do', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page.getByRole('button', { name: 'New page in Reading list' }).click();
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toBeFocused();
		await expect.poll(() => workspace.exists('reading-list/untitled.md')).toBe(true);
		await expect(tableRow(page, 'New page')).toHaveAttribute('data-peeked', '');
		await expect(tableRow(page, 'Untitled')).toHaveCount(0);
	});

	test('should apply Markdown shortcuts and the / menu to keys typed right after a new row’s title in the peek', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page.getByRole('button', { name: 'New page in Reading list' }).click();
		await page.keyboard.type('Kindred');
		// The row names the title as it is typed, before the title's Enter renames the file
		await expect(page.getByRole('row').filter({ hasText: 'Kindred' })).toBeVisible();
		await expect(page.getByRole('row').filter({ hasText: 'Untitled' })).toHaveCount(0);

		// No waits, as a person types on through the title's Enter
		await page.keyboard.press('Enter');
		await page.keyboard.type('## Notes');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/todo');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Return it');

		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek.locator('[data-kind="heading"]', { hasText: 'Notes' })).toBeVisible();
		await expectPage(workspace, 'reading-list/kindred.md', {
			title: 'Kindred',
			body: '## Notes\n\n- [ ] Return it\n'
		});
		expect(await workspace.exists('reading-list/untitled.md')).toBe(false);
	});

	test("should show on a row's Open the icon of where it opens, as the view's Open pages in does", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const open = page
			.getByRole('row')
			.filter({ hasText: 'Piranesi' })
			.getByRole('button', { name: 'Open', exact: true });
		const iconOf = async (): Promise<string | null> => {
			await page.getByRole('row').filter({ hasText: 'Piranesi' }).hover();
			return open.locator('svg').getAttribute('class');
		};
		await expect.poll(iconOf).toContain('lucide-side-peek');

		for (const [label, icon] of [
			['Center peek', 'lucide-center-peek'],
			['Full page', 'lucide-full-page'],
			['Side peek', 'lucide-side-peek']
		] as const) {
			// View settings › Layout › Open pages in, as Notion's
			await page.getByRole('button', { name: 'View settings' }).click();
			await page.getByRole('menuitem', { name: /^Layout/ }).click();
			await page.getByRole('combobox', { name: 'Open pages in' }).click();
			const item = page.getByRole('option', { name: label });
			await expect(item.locator('svg').first()).toHaveClass(new RegExp(icon));
			await item.click();
			await page.keyboard.press('Escape');
			await expect.poll(iconOf).toContain(icon);
		}
	});

	test('should switch to a center peek for the view and open a full page with ⌘', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();

		await openRow(page, 'Piranesi');
		await page.getByRole('button', { name: 'Switch peek mode' }).click();
		await page.getByRole('menuitemradio', { name: 'Center peek' }).click();
		const center = page.getByRole('dialog', { name: 'Center peek' });
		await expect(center.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');
		await expect
			.poll(() => workspace.read('reading-list/database.yaml'))
			.toMatch(/- name: All books\n\s+open: center_peek/);
		await page.keyboard.press('Escape');
		await expect(center).toBeHidden();

		// The view now opens its rows in the center
		await openRow(page, 'The Dispossessed');
		await expect(center.getByRole('textbox', { name: 'Page title' })).toHaveText(
			'The Dispossessed'
		);
		await page.keyboard.press('Escape');

		// ⌘-click opens the full page in a tab of its own, as links do
		await openRow(page, 'Piranesi', ['Meta']);
		await expect(page.getByRole('tab', { name: 'Piranesi' })).toBeVisible();
		await expect(center).toBeHidden();
	});

	test('should place the peeks as Notion’s: the side peek’s title close under its bar and a cover 190px tall, the center peek 72px from the window’s top and bottom @visual', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const nav = await box(sidebar(page));
		await openRow(page, 'Piranesi');
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		const title = peek.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('Piranesi');
		// Below the line Add icon and Add cover show on
		await expect.poll(async () => (await box(title)).y - (await box(peek)).y).toBeLessThan(100);
		// A row's cover is Notion's 190px in a peek, so its properties stay in view
		const row = await workspace.read('reading-list/piranesi.md');
		await workspace.write('reading-list/piranesi.md', row.replace('---\n', '---\ncover: rose\n'));
		const cover = peek.locator('[data-page-cover]');
		await expect.poll(async () => Math.round((await box(cover)).height)).toBe(190);

		await page.getByRole('button', { name: 'Switch peek mode' }).click();
		await page.getByRole('menuitemradio', { name: 'Center peek' }).click();
		const center = page.getByRole('dialog', { name: 'Center peek' });
		await expect(center.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');
		const height = page.viewportSize()?.height ?? 0;
		await expect.poll(async () => Math.round((await box(center)).y)).toBe(72);
		await expect.poll(async () => Math.round((await box(center)).height)).toBe(height - 144);
		// Its edge never sits near the sidebar's, where it reads as cut against it: clear of it, or well over it. The
		// sidebar is measured before a peek opens: the side peek takes its room, and the modal one hides it from the keys
		await expect
			.poll(async () => Math.abs((await box(center)).x - (nav.x + nav.width)))
			.toBeGreaterThanOrEqual(24);
	});

	test('should show the peek as a panel of its own that resizes, swaps and closes', async ({
		page,
		workspace
	}) => {
		await page.setViewportSize({ width: 1800, height: 900 });
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');

		// Right beside the tab's pane, neither covering the other, once the peek has eased open: both measured together,
		// since the page narrows while the peek widens
		const panel = tabPane(page);
		await expect
			.poll(async () => {
				const [pageBox, peekBox] = await Promise.all([panel.boundingBox(), peek.boundingBox()]);
				return pageBox != null && peekBox != null
					? Math.round(peekBox.x - (pageBox.x + pageBox.width))
					: null;
			})
			.toBe(0);
		const besidePeek = (await panel.boundingBox())?.width ?? 0;

		// Its edge's handle resizes it, kept across a reload; dragged as wide as it goes, it stays docked, the page
		// narrowing beside it, as Notion's does
		const handle = page.getByRole('separator', { name: 'Resize side peek' });
		const before = Number(await handle.getAttribute('aria-valuenow'));
		const handleBox = await box(handle);
		const y = handleBox.y + Math.min(200, handleBox.height / 2);
		const x = handleBox.x + handleBox.width / 2;
		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(x - 120, y, { steps: 6 });
		await page.mouse.up();
		await expect(handle).toHaveAttribute('aria-valuenow', String(before + 120));
		await expectPeekDocked(page, await pageColumn(page));
		await page.mouse.move(x - 120, y);
		await page.mouse.down();
		await page.mouse.move(0, y, { steps: 6 });
		await page.mouse.up();
		const widest = Number(await handle.getAttribute('aria-valuenow'));
		expect(widest).toBe(Number(await handle.getAttribute('aria-valuemax')));
		await expectPeekDocked(page, 120);

		// Another row's Open swaps what it shows
		await openRow(page, 'The Dispossessed');
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('The Dispossessed');
		await page.reload();
		await openRow(page, 'Piranesi');
		await expect(handle).toHaveAttribute('aria-valuenow', String(widest));

		await peek.getByRole('button', { name: 'Close' }).click();
		await expect(peek).toBeHidden();
		await expect.poll(async () => (await box(panel)).width).toBeGreaterThan(besidePeek);
	});

	test('should keep the shown view’s tab whole beside the peek in a narrow window, its menu listing the other views', async ({
		page,
		playground
	}) => {
		await page.setViewportSize({ width: 900, height: 700 });
		await playground.open(page);
		await openDatabase(page, 'Projects');
		await openRow(page, 'Chapter outline');
		await expect(page.getByRole('complementary', { name: 'Side peek' })).toBeVisible();
		await expect(page.getByRole('button', { name: /more…$/ })).toHaveCount(0);
		await page.getByRole('button', { name: 'Doing', exact: true }).click();
		await page.getByRole('menuitem', { name: 'Done', exact: true }).click();
		await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Doing', exact: true })).toHaveCount(0);
	});

	test('should peek a page from a link and the sidebar with ⌥-click', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'welcome.md',
			'---\ntitle: Welcome\n---\nRead the [[Garden plan]] first.\n'
		);
		workspace.commit('Link the plan');
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await page
			.getByRole('textbox', { name: 'Page text' })
			.getByText('Garden plan')
			.click({ modifiers: ['Alt'] });
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Garden plan');
		// The page stays where it was, and a page peeked on its own has no rows to step through
		await expect(page.getByRole('tab', { name: 'Welcome' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(peek.getByRole('button', { name: 'Next page' })).toBeHidden();
		await page.keyboard.press('Escape');
		await expect(peek).toBeHidden();

		await sidebar(page)
			.getByRole('treeitem', { name: 'Garden plan' })
			.click({ modifiers: ['Alt'] });
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Garden plan');
		await expect(page.getByRole('tab', { name: 'Welcome' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
	});

	test('should show Add icon above the title in the peek, open the picker on the icon it adds, and keep recent emoji', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		const title = peek.getByRole('textbox', { name: 'Page title' });
		await title.hover();
		// Matches Notion: the row of Add icon and Add cover sits above the title, as on a full page
		const addIcon = peek.getByRole('button', { name: 'Add icon' });
		await expect(addIcon).toBeVisible();
		await expect
			.poll(async () => {
				const icon = await box(addIcon);
				return icon.y + icon.height - (await box(title)).y;
			})
			.toBeLessThanOrEqual(0);

		// Matches Notion: Add icon picks one and opens the picker on it
		await clickOnHover(title, addIcon);
		const filter = page.getByRole('searchbox', { name: 'Filter emoji' });
		await expect(filter).toBeFocused();
		await expect.poll(() => workspace.read('reading-list/piranesi.md')).toMatch(/\nicon: /);
		await filter.fill('seedling');
		await page.locator('button', { hasText: '🌱' }).first().click();
		await expect.poll(() => workspace.read('reading-list/piranesi.md')).toContain('icon: 🌱');

		// The emoji picked last on this Mac lead the picker, and the skin tone it cycles to stays
		await peek.getByRole('button', { name: 'Change icon' }).click();
		await expect(
			page.getByRole('group', { name: 'Recent' }).getByRole('button', { name: '🌱' })
		).toBeVisible();
		await page.getByRole('button', { name: 'Skin tone' }).click();
		await expect.poll(async () => (await deviceSettings(page))['emojiSkinTone']).toBe('light');
	});

	test('should open a view block’s database in the side peek and as a page from its block menu, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'shelf.md',
			'---\ntitle: Shelf\n---\nBooks\n\n```kioku.view@1\ndatabase: reading-list\n```\n'
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		const menu = async (action: string): Promise<void> => {
			await clickOnHover(
				block(page, 'view'),
				page.getByRole('button', { name: 'Drag to move, click for block actions' })
			);
			await page.getByRole('option', { name: action }).click();
		};
		await menu('Open in side peek');
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek.getByRole('columnheader', { name: 'Author' })).toBeVisible();
		await page.keyboard.press('Escape');
		await menu('Open as page');
		// In the tab, in place of the page showing it
		await expect(page.getByRole('tab', { name: 'Reading list' })).toBeVisible();
		await expect(page.getByRole('tab', { name: 'Shelf' })).toHaveCount(0);
	});
});
