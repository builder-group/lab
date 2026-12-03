import type { Locator, Page } from '@playwright/test';
import {
	box,
	clickOnHover,
	expect,
	expectPage,
	overlaps,
	pageColumn,
	sidebar,
	test
} from '../test';

async function openRow(page: Page, title: string, modifiers: 'Meta'[] = []): Promise<void> {
	const row = page.getByRole('row').filter({ hasText: title });
	await clickOnHover(row, row.getByRole('button', { name: 'Open', exact: true }), { modifiers });
}

/** The tab's card, whose page the side peek docks beside or floats over */
function tabCard(page: Page): Locator {
	return page.getByRole('main').locator('[data-slot="card"]').first();
}

/**
 * Checks, as layout settles, that the side peek sits where the side surfaces' rule puts it: docked beside the tab's
 * card, its page keeping at least a normal page's column, or floating over the card
 */
async function expectPeekPlaced(page: Page, placement: 'docked' | 'floating'): Promise<void> {
	const peek = page.getByRole('complementary', { name: 'Side peek' });
	const column = await pageColumn(page);
	await expect
		.poll(async () => {
			const [card, peekBox] = [await box(tabCard(page)), await box(peek)];
			if (peekBox.x >= card.x + card.width) {
				return card.width >= column - 1 ? 'docked' : 'docked, squashing the page';
			}
			return overlaps(peekBox, card) ? 'floating' : 'elsewhere';
		})
		.toBe(placement);
}

test.describe('row peek', () => {
	test('should open a row in a side peek, edit it, move with the arrows and close with Escape @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page.getByRole('columnheader', { name: 'Rating' }).getByRole('button').click();
		await page.getByRole('button', { name: 'Sort descending' }).click();

		// A row opens beside its view, which stays usable, like Notion's default for tables
		await openRow(page, 'Piranesi');
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		const title = peek.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveValue('Piranesi');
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
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('The Dispossessed');
		await page.keyboard.press('ArrowDown');
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue(
			'Four Thousand Weeks'
		);
		await page.keyboard.press('ArrowUp');
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('The Dispossessed');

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

	for (const [label, size, placement] of [
		['a wide window, docked beside the page', { width: 1800, height: 900 }, 'docked'],
		['a narrow window, floating over the page', { width: 1000, height: 800 }, 'floating']
	] as const) {
		test(`should place the side peek by the page’s column, in ${label}`, async ({
			page,
			workspace
		}) => {
			await page.setViewportSize(size);
			await workspace.open(page);
			await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
			const scroller = tabCard(page).locator('[data-page-scroll]').first();
			const pageWidth = Math.round((await box(scroller)).width);
			await openRow(page, 'Piranesi');
			const peek = page.getByRole('complementary', { name: 'Side peek' });
			await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('Piranesi');
			await expectPeekPlaced(page, placement);

			// Floating, it leaves the page as it was under it, its toolbar's New inside it
			if (placement === 'floating') {
				await expect.poll(async () => Math.round((await box(scroller)).width)).toBe(pageWidth);
				const newButton = page.getByRole('button', {
					name: 'New page in Reading list',
					exact: true
				});
				const [pageBox, button] = [await box(scroller), await box(newButton)];
				expect(button.x + button.width).toBeLessThanOrEqual(pageBox.x + pageBox.width);
			}
			await page.keyboard.press('Escape');
			await expect(peek).toBeHidden();
		});
	}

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
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('Kindred');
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
			await page.getByRole('button', { name: 'All books' }).click();
			const item = page.getByRole('menuitemradio', { name: label });
			await expect(item.locator('svg').first()).toHaveClass(new RegExp(icon));
			await item.click();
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
		await expect(center.getByRole('textbox', { name: 'Page title' })).toHaveValue('Piranesi');
		await expect
			.poll(() => workspace.read('reading-list/database.yaml'))
			.toMatch(/- name: All books\n\s+open: center_peek/);
		await page.keyboard.press('Escape');
		await expect(center).toBeHidden();

		// The view now opens its rows in the center
		await openRow(page, 'The Dispossessed');
		await expect(center.getByRole('textbox', { name: 'Page title' })).toHaveValue(
			'The Dispossessed'
		);
		await page.keyboard.press('Escape');

		// ⌘-click opens the full page in a tab of its own, as links do
		await openRow(page, 'Piranesi', ['Meta']);
		await expect(page.getByRole('tab', { name: 'Piranesi' })).toBeVisible();
		await expect(center).toBeHidden();
	});

	test('should place the peeks as Notion’s: the side peek’s title close under its bar, the center peek 72px from the window’s top and bottom @visual', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		const title = peek.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveValue('Piranesi');
		// Below the line Add icon and Add cover show on
		await expect.poll(async () => (await box(title)).y - (await box(peek)).y).toBeLessThan(100);

		await page.getByRole('button', { name: 'Switch peek mode' }).click();
		await page.getByRole('menuitemradio', { name: 'Center peek' }).click();
		const center = page.getByRole('dialog', { name: 'Center peek' });
		await expect(center.getByRole('textbox', { name: 'Page title' })).toHaveValue('Piranesi');
		const height = page.viewportSize()?.height ?? 0;
		await expect.poll(async () => Math.round((await box(center)).y)).toBe(72);
		await expect.poll(async () => Math.round((await box(center)).height)).toBe(height - 144);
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
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('Piranesi');

		// Beside the page's panel with a gap, neither covering the other, once the peek has eased open: both measured
		// together, since the page narrows while the peek widens
		const panel = tabCard(page);
		await expect
			.poll(async () => {
				const [pageBox, peekBox] = await Promise.all([panel.boundingBox(), peek.boundingBox()]);
				return pageBox != null && peekBox != null ? peekBox.x - (pageBox.x + pageBox.width) : null;
			})
			.toBeGreaterThanOrEqual(4);
		const besidePeek = (await panel.boundingBox())?.width ?? 0;

		// The gap's handle resizes it, kept across a reload; dragged so wide that the page would lose its column, it
		// floats over the page instead of squashing it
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
		await expectPeekPlaced(page, 'docked');
		await page.mouse.move(x - 120, y);
		await page.mouse.down();
		await page.mouse.move(0, y, { steps: 6 });
		await page.mouse.up();
		const widest = Number(await handle.getAttribute('aria-valuenow'));
		expect(widest).toBe(Number(await handle.getAttribute('aria-valuemax')));
		await expectPeekPlaced(page, 'floating');

		// Another row's name swaps what it shows
		await page
			.getByRole('row')
			.filter({ hasText: 'The Dispossessed' })
			.locator('[data-row-title]')
			.click();
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('The Dispossessed');
		await page.reload();
		await openRow(page, 'Piranesi');
		await expect(handle).toHaveAttribute('aria-valuenow', String(widest));

		await peek.getByRole('button', { name: 'Close' }).click();
		await expect(peek).toBeHidden();
		await expect.poll(async () => (await box(panel)).width).toBeGreaterThan(besidePeek);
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
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('Garden plan');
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
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('Garden plan');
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
		await expect
			.poll(() => page.evaluate(() => localStorage.getItem('kioku:emoji-skin-tone')))
			.toBe(JSON.stringify({ $schema: 'emoji-skin-tone@1', value: 'light' }));
	});
});
