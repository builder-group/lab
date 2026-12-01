import type { Page } from '@playwright/test';
import { editor, expect, sidebar, test } from './test';

async function openDatabase(page: Page, name: string): Promise<void> {
	await sidebar(page).getByRole('treeitem', { name, exact: true }).click();
	await expect(page.getByRole('heading', { name })).toBeVisible();
}

test.describe('right-click menus', () => {
	test('should open the block menu from a block’s handle and a sidebar row’s menu from the row', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await editor(page).getByText('The pantry still has one jar of marmalade.').hover();
		await page
			.getByRole('button', { name: 'Drag to move, click for block actions' })
			.click({ button: 'right' });
		await expect(page.getByRole('option', { name: 'Turn into' })).toBeVisible();
		await page.keyboard.press('Escape');

		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click({ button: 'right' });
		await expect(page.getByRole('menuitem', { name: 'New page inside' })).toBeVisible();
		await page.getByRole('menuitem', { name: 'Add to Favorites' }).click();
		await expect
			.poll(() => workspace.read('kioku.yaml').catch(() => ''))
			.toContain('garden-plan.md');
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
		for (const name of ['Open', 'Open in side peek', 'Open in new tab', 'Copy link', 'Duplicate']) {
			await expect(page.getByRole('menuitem', { name, exact: true })).toBeVisible();
		}
		await page.getByRole('menuitem', { name: 'Duplicate' }).click();
		await expect.poll(() => playground.exists('People/Bo Sample 2.md')).toBe(true);
		await page
			.getByRole('row')
			.filter({ hasText: 'Bo Sample 2' })
			.getByText('Bo Sample 2')
			.click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
		await expect.poll(() => playground.exists('People/Bo Sample 2.md')).toBe(false);
		await expect(page.getByText('Moved “Bo Sample 2” to Trash', { exact: true })).toBeVisible();

		await openDatabase(page, 'Projects');
		await page.getByRole('button', { name: 'Add a view' }).click();
		await page.getByRole('menuitem', { name: 'Board' }).click();
		await page.getByRole('textbox', { name: 'View name' }).press('Enter');
		await page.getByRole('link', { name: 'Balcony garden' }).click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Open in side peek' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Balcony garden');
	});
});
