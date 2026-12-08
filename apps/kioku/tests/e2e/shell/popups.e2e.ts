import type { Locator } from '@playwright/test';
import {
	editor,
	expect,
	openPage,
	showsWholeRows,
	sidebar,
	tableRow,
	test,
	windowTabs
} from '../test';

test.describe('popups', () => {
	test('should end every list that scrolls in a popup on a whole row, the / menu above its foot and an option picker above Edit property', async ({
		page,
		playground
	}) => {
		const scrolls = (list: Locator): Promise<boolean> =>
			list.evaluate((element) => element.scrollHeight > element.clientHeight + 1);

		// The / menu, cut by the room below the line or its own height, its rows scrolling above its Close menu foot
		await openPage(page, playground, 'Garden', 'Beans by the fence.\n');
		await editor(page).getByText('Beans by the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		const blocks = page.getByRole('listbox', { name: 'Blocks' });
		for (const height of [560, 640, 720, 900]) {
			await page.setViewportSize({ width: 1280, height });
			await page.keyboard.type('/');
			await expect(blocks).toBeVisible();
			expect(await scrolls(blocks)).toBe(true);
			await expect.poll(() => showsWholeRows(page.locator('[data-slash-menu]'))).toBe(true);
			// Still whole as its rows change with what is typed
			await page.keyboard.type('h');
			await expect.poll(() => showsWholeRows(page.locator('[data-slash-menu]'))).toBe(true);
			await page.keyboard.press('Escape');
			await expect(blocks).toBeHidden();
			await page.keyboard.press('Backspace');
			await page.keyboard.press('Backspace');
		}

		// A select's options, cut by the window below its cell, above the picker's Edit property
		await page.setViewportSize({ width: 1280, height: 560 });
		await sidebar(page)
			.getByRole('tree', { name: 'Pages' })
			.getByRole('treeitem', { name: 'Property types' })
			.click();
		await tableRow(page, 'Everything filled').locator('[data-property="Size"]').click();
		const options = page
			.getByRole('listbox')
			.filter({ has: page.getByRole('option', { name: 'Gray' }) });
		await expect(options).toBeVisible();
		expect(await scrolls(options)).toBe(true);
		await expect
			.poll(() => showsWholeRows(page.locator('[data-slot="popover"]').last()))
			.toBe(true);
	});

	test('should leave no keyboard ring where the pointer acted, and give a menu opened from the keys its ring back', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const tree = sidebar(page).getByRole('tree', { name: 'Pages' });
		const ringed = page.locator(':focus-visible');
		await tree.getByRole('treeitem', { name: 'Welcome' }).click();
		await expect(ringed).toHaveCount(0);

		// A row reached by the keys shows its ring, and a ⌘-click on it opens it in a tab and leaves no ring at rest
		await page.keyboard.press('ArrowDown');
		const row = page.locator(':focus');
		const name = (await row.getAttribute('aria-label')) ?? '';
		await expect(ringed).toHaveCount(1);
		await tree.getByRole('treeitem', { name, exact: true }).click({ modifiers: ['Meta'] });
		await expect(windowTabs(page)).toHaveCount(2);
		await expect(ringed).toHaveCount(0);

		// The row's menu opened from the keys gives the row its ring back as Escape closes it
		await tree.getByRole('treeitem', { name, exact: true }).focus();
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('ArrowDown');
		await expect(ringed).toHaveCount(1);
		await page.keyboard.press('Shift+F10');
		await expect(page.getByRole('menu')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('menu')).toBeHidden();
		await expect(tree.getByRole('treeitem', { name, exact: true })).toBeFocused();
		await expect(ringed).toHaveCount(1);

		// A select opened and closed with the pointer leaves no ring, whether a value is picked or Escape closes it
		await page.keyboard.press('Meta+,');
		const select = page.getByRole('combobox', { name: 'Open on start' });
		for (const close of ['pick', 'Escape'] as const) {
			await select.click();
			const options = page.getByRole('option');
			await expect(options.first()).toBeVisible();
			if (close === 'pick') {
				await options.last().click();
			} else {
				await page.keyboard.press('Escape');
			}
			await expect(options.first()).toBeHidden();
			await expect(ringed).toHaveCount(0);
		}
	});
});
