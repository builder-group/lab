import {
	box,
	clickOnHover,
	editor,
	expect,
	linkedView,
	openDatabase,
	openPage,
	pointAt,
	rowHandle,
	sidebar,
	test,
	windowTabs
} from '../test';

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
			.toContain('- garden-plan\n');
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

	test('should highlight the row under the pointer in a row’s and a tab’s right-click menu, as the keys do', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const tree = sidebar(page).getByRole('tree', { name: 'Pages' });
		await tree.getByRole('treeitem', { name: 'Welcome' }).click();
		await tree.getByRole('treeitem', { name: 'Garden plan' }).click({ modifiers: ['Meta'] });
		await expect(windowTabs(page)).toHaveCount(2);
		const menu = page.getByRole('menu');
		// A sidebar row's menu opens at the pointer, a tab's from its own trigger: two parts, one highlight
		for (const owner of [
			tree.getByRole('treeitem', { name: 'Garden plan' }),
			windowTabs(page).last()
		]) {
			await owner.click({ button: 'right' });
			await expect(menu).toBeVisible();
			// A disabled row, such as a last tab's Close to the right, takes no pointer
			const rows = menu.getByRole('menuitem', { disabled: false });
			await pointAt(rows.nth(0));
			await expect(rows.nth(0)).toHaveAttribute('data-highlighted', '');
			await expect(rows.nth(0)).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
			// Moving on moves the highlight, so one row is highlighted at a time
			await pointAt(rows.nth(1));
			await expect(rows.nth(1)).toHaveAttribute('data-highlighted', '');
			await expect(menu.locator('[data-highlighted]')).toHaveCount(1);
			await page.keyboard.press('Escape');
			await expect(menu).toBeHidden();
		}
	});

	test('should open one menu from a block’s ⋮⋮ and a row’s ⋮⋮, its search first and focused, as Notion’s', async ({
		page,
		playground
	}) => {
		// The same field leads both, by its words: the block menu's list has submenus, the row's not
		const search = page.getByPlaceholder('Search actions…', { exact: true });
		await openPage(page, playground, 'Garden', 'The tomatoes need staking.');
		await clickOnHover(
			editor(page).getByText('The tomatoes need staking.'),
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		await expect(search).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(search).toBeHidden();

		await openDatabase(page, 'People');
		await (await rowHandle(page, 'Bo Sample')).click();
		await expect(search).toBeFocused();
		// Typing filters the row's actions, as it does the block's, and Enter runs the first match
		await page.keyboard.type('dupl');
		await expect(page.getByRole('menuitem')).toHaveText(['Duplicate']);
		await page.keyboard.press('Enter');
		await expect.poll(() => playground.exists('people/bo-sample-2.md')).toBe(true);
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
			'Open as full page',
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
		await page.getByRole('menuitem', { name: 'Open', exact: true }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Balcony garden');
	});

	test('should mark a table’s row whose menu is open as the row in the peek, by a wash without a ring', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		const row = page.getByRole('row').filter({ hasText: 'Bo Sample' });
		const drawn = (): Promise<string[]> =>
			row.evaluate((element) => {
				const cell = element.querySelector('td');
				return cell == null
					? []
					: [
							getComputedStyle(cell).backgroundColor,
							getComputedStyle(cell).boxShadow,
							getComputedStyle(element).outlineStyle
						];
			});
		const [plain, shadow, outline] = await drawn();
		await row.getByText('Bo Sample').click({ button: 'right' });
		await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
		await expect(row).toHaveAttribute('data-context-open');
		const [marked, ...lines] = await drawn();
		expect(marked).not.toBe(plain);
		expect(lines).toEqual([shadow, outline]);
		await page.getByRole('menuitem', { name: 'Open', exact: true }).click();
		await expect(row).toHaveAttribute('data-peeked');
		await expect.poll(async () => (await drawn())[0]).toBe(marked);
	});

	test('should open a row’s menu from a row or card of a view in a page, in every layout, as Notion’s', async ({
		page,
		playground
	}) => {
		// A view block sits inside the page's editable body, which mustn't count as a field being typed in
		await openPage(
			page,
			playground,
			'Row menus',
			[
				linkedView('Table', 'ingredients'),
				linkedView('List', 'people', 'type: list'),
				linkedView('Board', 'projects', 'type: board', 'group_by: Stage'),
				linkedView('Gallery', 'recipes', 'type: gallery')
			].join('\n')
		);
		const body = editor(page);
		for (const target of [
			body.getByRole('row').filter({ hasText: 'Butter' }).getByText('Butter', { exact: true }),
			body.getByText('Bo Sample', { exact: true }),
			body.getByRole('link', { name: 'Balcony garden' }),
			body.getByRole('link', { name: 'Pancakes' })
		]) {
			await target.click({ button: 'right' });
			await expect(page.getByRole('menuitem', { name: 'Open in new tab' })).toBeVisible();
			await page.keyboard.press('Escape');
			await expect(page.getByRole('menuitem', { name: 'Open in new tab' })).toBeHidden();
		}
	});

	test('should open a column’s menu from its header, as Notion’s, and no menu of the system’s beside it', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		// What the last right-click did: whether the system's menu would open
		await page.evaluate(() => {
			window.addEventListener('contextmenu', (event) => {
				document.documentElement.dataset['systemMenu'] = String(!event.defaultPrevented);
			});
		});
		const root = page.locator('html');
		const header = page.getByRole('columnheader', { name: 'Name', exact: true });
		await header.click({ button: 'right' });
		const menu = page.getByRole('dialog').getByRole('button', { name: 'Filter', exact: true });
		await expect(menu).toBeVisible();
		await expect(root).toHaveAttribute('data-system-menu', 'false');
		await page.keyboard.press('Escape');
		await expect(menu).toBeHidden();

		// Beside the page's text, where Kioku has no menu
		await page.getByRole('main').click({ button: 'right', position: { x: 12, y: 200 } });
		await expect(root).toHaveAttribute('data-system-menu', 'false');

		// Text being typed in keeps it, for its spelling, Look Up and Paste
		await page.keyboard.press('Meta+k');
		await page.getByRole('dialog').locator(':focus').click({ button: 'right' });
		await expect(root).toHaveAttribute('data-system-menu', 'true');
	});

	test('should keep one menu open, closing it on a right-click elsewhere or on its own header, as a click does', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		const columnMenu = page
			.getByRole('dialog')
			.filter({ has: page.getByRole('button', { name: 'Filter', exact: true }) });
		await page.getByRole('columnheader', { name: 'Name', exact: true }).click({ button: 'right' });
		await expect(columnMenu).toHaveCount(1);
		// A right-click inside the menu keeps it
		await columnMenu
			.getByRole('button', { name: 'Filter', exact: true })
			.click({ button: 'right' });
		await expect(columnMenu).toHaveCount(1);

		// One column's menu after another, a popover's
		for (const name of ['Email', 'Phone']) {
			await page.getByRole('columnheader', { name, exact: true }).click({ button: 'right' });
			await expect(columnMenu).toHaveCount(1);
			await expect(columnMenu.getByRole('textbox', { name: 'Property name' })).toHaveValue(name);
		}
		// Its own header closes it again, as a click does
		await page.getByRole('columnheader', { name: 'Phone', exact: true }).click({ button: 'right' });
		await expect(columnMenu).toHaveCount(0);
		await page.getByRole('columnheader', { name: 'Phone', exact: true }).click({ button: 'right' });
		await expect(columnMenu).toHaveCount(1);

		// Beside the page, where nothing opens
		await page.getByRole('main').click({ button: 'right', position: { x: 12, y: 200 } });
		await expect(columnMenu).toHaveCount(0);

		// A menu, such as a sidebar row's, closes too, on a right-click through the backdrop it holds the page under
		await sidebar(page).getByRole('treeitem', { name: 'Blocks' }).click({ button: 'right' });
		await expect(page.getByRole('menuitem', { name: 'New page inside' })).toBeVisible();
		const header = await box(page.getByRole('columnheader', { name: 'Name', exact: true }));
		await page.mouse.click(header.x + header.width / 2, header.y + header.height / 2, {
			button: 'right'
		});
		await expect(page.getByRole('menu')).toHaveCount(0);
	});

	test('should take what is typed in a menu’s search as it is, without the system’s autocorrect', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Notes', 'One line.\n');
		await editor(page).getByText('One line.').click();
		await page.keyboard.press('Meta+/');
		const search = page.getByPlaceholder('Search actions…', { exact: true });
		await expect(search).toBeFocused();
		await expect(search).toHaveAttribute('autocorrect', 'off');
		await expect(search).toHaveAttribute('autocapitalize', 'off');
	});
});
