import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { clickOnHover, editor, expect, settled, sidebar, test } from './test';

function tabs(page: Page): Locator {
	return page.getByRole('tablist', { name: 'Tabs', exact: true }).getByRole('tab');
}

function tab(page: Page, name: string): Locator {
	return page.getByRole('tab', { name, exact: true });
}

/** Opens Welcome in the current tab and Garden plan in a tab behind it */
async function openTwoTabs(page: Page): Promise<void> {
	await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
	await sidebar(page)
		.getByRole('treeitem', { name: 'Garden plan' })
		.click({ modifiers: ['Meta'] });
	await expect(tabs(page)).toHaveCount(2);
}

test.describe('tabs', () => {
	test('should open a ⌘-clicked page in a tab behind the current one', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openTwoTabs(page);

		await expect(tab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');
		await expect(tab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'false');
		await expect(editor(page)).toContainText('one jar of marmalade');
	});

	test('should switch tabs by clicking and by shortcut', async ({ page, workspace }) => {
		await workspace.open(page);
		await openTwoTabs(page);

		await tab(page, 'Garden plan').click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		await page.keyboard.press('Meta+1');
		await expect(tab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');
		await expect(editor(page)).toContainText('one jar of marmalade');
		await page.keyboard.press('Control+Tab');
		await expect(tab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
		await page.keyboard.press('Meta+Shift+BracketLeft');
		await expect(tab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');
		// ⌘9 is the last tab
		await page.keyboard.press('Meta+9');
		await expect(tab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
	});

	test('should close a tab with ⌘W and reopen it with ⌘⇧T', async ({ page, workspace }) => {
		await workspace.open(page);
		await openTwoTabs(page);

		await page.keyboard.press('Meta+w');
		await expect(tabs(page)).toHaveCount(1);
		await expect(tab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
		await expect(editor(page)).toContainText('Tomatoes along the fence.');

		await page.keyboard.press('Meta+Shift+t');
		await expect(tabs(page)).toHaveCount(2);
		await expect(tab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');
		await expect(tabs(page).first()).toHaveAccessibleName('Welcome');

		// Closing the last tab leaves an empty one, not a closed window
		await page.keyboard.press('Meta+w');
		await page.keyboard.press('Meta+w');
		await expect(tabs(page)).toHaveCount(1);
		await expect(tab(page, 'New tab')).toBeVisible();
		await expect(page.getByRole('group', { name: 'Quick actions' })).toBeVisible();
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
		await expect(tabs(page)).toHaveCount(2);
		await expect(tab(page, 'New tab')).toHaveAttribute('aria-selected', 'true');
		const actions = page.getByRole('group', { name: 'Quick actions' });
		await expect(actions.getByRole('button', { name: /^New page/ })).toBeVisible();
		// Today shows only with a daily journal set up, which this workspace has none of
		await expect(actions.getByRole('button', { name: /^Today/ })).toBeHidden();
		await expect(actions.getByRole('button', { name: /^Search/ })).toBeVisible();
		// The pages opened last, the latest first, open in this tab
		const recent = page.getByRole('region', { name: 'Recent pages' }).getByRole('button');
		await expect(recent.first()).toHaveAccessibleName(/^Garden plan/);
		await settled(page);
		expect(await files()).toEqual(before);

		await recent.filter({ hasText: 'Welcome' }).click();
		await expect(tabs(page)).toHaveCount(2);
		await expect(tab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');
		await expect(editor(page)).toContainText('one jar of marmalade');
	});

	test('should go back and forward within a tab', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(tabs(page)).toHaveCount(1);
		await expect(editor(page)).toContainText('Tomatoes along the fence.');

		await page.keyboard.press('Meta+BracketLeft');
		await expect(tab(page, 'Welcome')).toBeVisible();
		await expect(editor(page)).toContainText('one jar of marmalade');
		await page.getByRole('button', { name: 'Forward', exact: true }).click();
		await expect(tab(page, 'Garden plan')).toBeVisible();
		await page.getByRole('button', { name: 'Back', exact: true }).click();
		await expect(tab(page, 'Welcome')).toBeVisible();
		// Opening another page drops what was ahead
		const forward = page.getByRole('button', { name: 'Forward', exact: true });
		await expect(forward).toBeEnabled();
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect(tab(page, 'Reading list')).toBeVisible();
		await expect(forward).toBeDisabled();
	});

	test('should come back with Back and Forward to where a long page was scrolled, as Notion does', async ({
		page,
		workspace
	}) => {
		const lines = Array.from({ length: 120 }, (_, i) => `Step ${String(i + 1)} of the season.`);
		await workspace.write('Garden plan.md', `${lines.join('\n\n')}\n`);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(editor(page)).toContainText('Step 120 of the season.');
		const scroller = page.locator('[data-page-scroll]').first();
		const scrolled = (): Promise<number> => scroller.evaluate((element) => element.scrollTop);
		await scroller.evaluate((element) => element.scrollTo({ top: 1000 }));
		await expect.poll(scrolled).toBeGreaterThan(990);

		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await expect(tab(page, 'Welcome')).toBeVisible();
		await page.keyboard.press('Meta+BracketLeft');
		await expect(tab(page, 'Garden plan')).toBeVisible();
		await expect.poll(scrolled).toBeGreaterThan(990);
		await expect.poll(scrolled).toBeLessThan(1010);

		// Forward comes back to the top of the short page, where it was left
		await page.keyboard.press('Meta+BracketRight');
		await expect(tab(page, 'Welcome')).toBeVisible();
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
		await tab(page, 'Garden plan').click();
		await expect(tabs(page)).toHaveCount(3);

		await page.reload();
		await expect(tabs(page)).toHaveCount(3);
		await expect(tab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
		await expect(editor(page)).toContainText('Tomatoes along the fence.');

		await fs.rm(path.join(workspace.root, 'Welcome.md'));
		await page.reload();
		await expect(tabs(page)).toHaveCount(2);
		await expect(tab(page, 'Welcome')).toBeHidden();
		await tab(page, 'Reading list').click();
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeVisible();
	});

	test('should follow a renamed page and close a deleted one', async ({ page, workspace }) => {
		await workspace.open(page);
		await openTwoTabs(page);

		// Renamed while in the tab behind
		const row = sidebar(page).getByRole('treeitem', { name: 'Garden plan' });
		await row.hover();
		await row.getByRole('button', { name: 'More' }).click();
		await page.getByRole('menuitem', { name: 'Rename' }).click();
		await page.keyboard.type('Vegetable plan');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('Vegetable plan.md')).toBe(true);
		await expect(tab(page, 'Vegetable plan')).toBeVisible();
		await expect(tab(page, 'Garden plan')).toBeHidden();

		// Renamed from its title while it shows
		await tab(page, 'Welcome').click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await title.fill('Hello');
		await title.press('Enter');
		await expect(tab(page, 'Hello')).toHaveAttribute('aria-selected', 'true');

		// The sidebar sorts the renamed page into place, which can move the row from under the pointer
		await expect(sidebar(page).getByRole('treeitem', { name: 'Hello' })).toBeVisible();
		const item = sidebar(page).getByRole('treeitem', { name: 'Vegetable plan' });
		await clickOnHover(item, item.getByRole('button', { name: 'More' }));
		await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
		await expect(tabs(page)).toHaveCount(1);
		await expect(tab(page, 'Hello')).toBeVisible();
	});
});
