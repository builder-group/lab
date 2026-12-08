import { clickOnHover, editor, expect, openDatabase, sidebar, test, windowTabs } from '../test';

test.describe('right-click menus', () => {
	test('should open the block menu from a block’s handle and a sidebar row’s menu from the row', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await clickOnHover(
			editor(page).getByText('The pantry still has one jar of marmalade.'),
			page.getByRole('button', { name: 'Drag to move, click for block actions' }),
			{ button: 'right' }
		);
		await expect(page.getByRole('option', { name: 'Turn into' })).toBeVisible();
		await page.keyboard.press('Escape');

		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click({ button: 'right' });
		await expect(page.getByRole('menuitem', { name: 'New page inside' })).toBeVisible();
		// Who edited it last, at the menu's foot, as Notion's sidebar menu has it
		await expect(page.getByRole('note', { name: 'Last edited' })).toContainText('You');
		await page.getByRole('menuitem', { name: 'Add to Favorites' }).click();
		await expect
			.poll(() => workspace.read('kioku.yaml').catch(() => ''))
			.toContain('garden-plan.md');
	});

	test('should give focus to the tab or row after Escape closes its menu, without a ring', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const tree = sidebar(page).getByRole('tree', { name: 'Pages' });
		const row = tree.getByRole('treeitem', { name: 'Welcome' });
		await row.click();
		await tree.getByRole('treeitem', { name: 'Garden plan' }).click({ modifiers: ['Meta'] });
		await expect(windowTabs(page)).toHaveCount(2);
		await row.click();
		await expect(row).toBeFocused();

		// The tab the menu was opened on takes the keys, without the ring a keyboard user would see
		const tab = windowTabs(page).last();
		await tab.click({ button: 'right' });
		await expect(page.getByRole('menu')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('menu')).toBeHidden();
		await expect(tab).toBeFocused();
		await expect(page.locator(':focus-visible')).toHaveCount(0);

		// A click outside gives focus back to what had it
		await row.click();
		await tab.click({ button: 'right' });
		await expect(page.getByRole('menu')).toBeVisible();
		await page.mouse.click(700, 500);
		await expect(page.getByRole('menu')).toBeHidden();
		await expect(tab).not.toBeFocused();

		// A sidebar row's menu, at the pointer, gives focus to its row
		const other = tree.getByRole('treeitem', { name: 'Garden plan' });
		await other.click({ button: 'right' });
		await expect(page.getByRole('menu')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('menu')).toBeHidden();
		await expect(other).toBeFocused();
		await expect(sidebar(page).locator(':focus-visible')).toHaveCount(0);
	});

	test('should open a row’s menu from a table row and a board card, as Notion’s', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		await page
			.getByRole('row')
			.filter({ hasText: 'Bo Sample' })
			.getByText('Bo Sample')
			.click({ button: 'right' });
		for (const name of [
			'Open',
			'Open in side peek',
			'Open in new tab',
			'Edit icon',
			'Copy link',
			'Duplicate'
		]) {
			await expect(page.getByRole('menuitem', { name, exact: true })).toBeVisible();
		}
		// Edit icon opens the emoji picker where the menu was, and a pick is the row's icon
		await page.getByRole('menuitem', { name: 'Edit icon' }).click();
		const picker = page.getByRole('dialog', { name: 'Icon' });
		await picker.getByRole('searchbox', { name: 'Filter emoji' }).fill('cactus');
		await picker.locator('button', { hasText: '🌵' }).first().click();
		await expect(picker).toBeHidden();
		await expect.poll(() => playground.read('people/bo-sample.md')).toContain('icon: 🌵');

		await page
			.getByRole('row')
			.filter({ hasText: 'Bo Sample' })
			.getByText('Bo Sample')
			.click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Duplicate' }).click();
		await expect.poll(() => playground.exists('people/bo-sample-2.md')).toBe(true);

		// Move to… is the page menu's, for the row it opened on
		await page
			.getByRole('row')
			.filter({ hasText: 'Bo Sample 2' })
			.getByText('Bo Sample 2')
			.click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Move to…' }).click();
		const move = page.getByRole('dialog', { name: 'Move to' });
		await move.getByRole('option', { name: 'Top level', exact: true }).click();
		await expect.poll(() => playground.exists('bo-sample-2.md')).toBe(true);
		await expect(move).toBeHidden();
		await openDatabase(page, 'People');
		await expect(page.getByRole('row').filter({ hasText: 'Bo Sample 2' })).toHaveCount(0);

		// A copy again, for Move to Trash
		await page
			.getByRole('row')
			.filter({ hasText: 'Bo Sample' })
			.getByText('Bo Sample')
			.click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Duplicate' }).click();
		await expect.poll(() => playground.exists('people/bo-sample-2.md')).toBe(true);
		await page
			.getByRole('row')
			.filter({ hasText: 'Bo Sample 2' })
			.getByText('Bo Sample 2')
			.click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
		await expect.poll(() => playground.exists('people/bo-sample-2.md')).toBe(false);
		await expect(page.getByText('Moved “Bo Sample 2” to Trash', { exact: true })).toBeVisible();

		await openDatabase(page, 'Projects');
		await page.getByRole('button', { name: 'Add a view' }).click();
		await page.getByRole('menuitem', { name: 'Board' }).click();
		await page.getByRole('textbox', { name: 'View name' }).press('Enter');
		await page.getByRole('link', { name: 'Balcony garden' }).click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Open in side peek' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Balcony garden');
	});
});
