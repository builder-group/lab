import type { Locator, Page } from '@playwright/test';
import {
	changesList,
	editor,
	expect,
	openTrash,
	showChanges,
	sidebar,
	sidebarTab,
	test,
	windowTabs
} from './test';

/*
 * Tabs and the sidebar's modes as one model, see docs/decisions/tabs-and-modes.md: every tab has a mode, Home,
 * Versions or Settings, and the sidebar shows the current tab's. Versions and Settings have one tab each.
 */

/** A window tab by its title, not the sidebar's */
function tab(page: Page, name: string): Locator {
	return page
		.getByRole('tablist', { name: 'Tabs', exact: true })
		.getByRole('tab', { name, exact: true });
}

/** Opens Welcome in the current tab and Garden plan in a tab behind it */
async function openTwoTabs(page: Page): Promise<void> {
	await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
	await sidebar(page)
		.getByRole('treeitem', { name: 'Garden plan' })
		.click({ modifiers: ['Meta'] });
	await expect(windowTabs(page)).toHaveCount(2);
}

async function expectMode(page: Page, name: 'Home' | 'Versions' | 'Settings'): Promise<void> {
	await expect(sidebarTab(page, name)).toHaveAttribute('aria-selected', 'true');
}

test.describe('tabs and modes', () => {
	test('should switch the sidebar with the tab, and keep one tab per mode', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openTwoTabs(page);

		// A mode opens its tab after the current one
		await sidebarTab(page, 'Versions').click();
		await expect(windowTabs(page)).toHaveCount(3);
		await expect(tab(page, 'Versions')).toHaveAttribute('aria-selected', 'true');
		await expect(windowTabs(page).nth(1)).toHaveAccessibleName('Versions');

		// A page's tab brings Home back, and the mode's tab brings the mode back
		await tab(page, 'Garden plan').click();
		await expectMode(page, 'Home');
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		await tab(page, 'Versions').click();
		await expectMode(page, 'Versions');

		// The mode reuses its tab
		await tab(page, 'Welcome').click();
		await sidebarTab(page, 'Versions').click();
		await expect(windowTabs(page)).toHaveCount(3);
		await expect(tab(page, 'Versions')).toHaveAttribute('aria-selected', 'true');

		// ⌘, opens Settings in a tab of its own, its sections in the sidebar, leaving Versions, whose tab closes
		await page.keyboard.press('Meta+Comma');
		await expectMode(page, 'Settings');
		await expect(windowTabs(page)).toHaveCount(3);
		await expect(tab(page, 'Versions')).toHaveCount(0);
		await expect(page.getByRole('main', { name: 'Settings: Preferences' })).toBeVisible();
		await sidebar(page)
			.getByRole('navigation', { name: 'Settings sections' })
			.getByRole('button', { name: 'Backup' })
			.click();
		await expect(page.getByRole('main', { name: 'Settings: Backup' })).toBeVisible();
		await page.keyboard.press('Meta+Comma');
		await expect(windowTabs(page)).toHaveCount(3);
	});

	test('should keep the three modes in the bar, the current one named, and leave Settings for Versions', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		const bar = sidebar(page).getByRole('tablist', { name: 'Sidebar tabs' });
		await expect(bar.getByRole('tab')).toHaveCount(3);
		// The current mode shows its name beside its icon, the others their icon alone
		const width = async (name: 'Home' | 'Settings'): Promise<number> =>
			(await sidebarTab(page, name).boundingBox())?.width ?? 0;
		await expect
			.poll(async () => (await width('Home')) - (await width('Settings')))
			.toBeGreaterThan(16);

		// The bar is the one place to click for Settings, besides ⌘, and the app menu. The workspace menu opens a frame
		// after the press, so its items are read, and Escape pressed, once it shows.
		await sidebar(page).locator('footer').getByRole('button').first().click();
		const menu = page.getByRole('menu');
		await expect(menu.getByRole('menuitem', { name: 'Trash', exact: true })).toBeVisible();
		await expect(menu.getByRole('menuitem', { name: /^Settings/ })).toHaveCount(0);
		await page.keyboard.press('Escape');
		await expect(menu).toBeHidden();

		await sidebarTab(page, 'Settings').click();
		await expectMode(page, 'Settings');
		await expect
			.poll(async () => (await width('Settings')) - (await width('Home')))
			.toBeGreaterThan(16);
		await expect(bar.getByRole('tab')).toHaveCount(3);
		await sidebarTab(page, 'Versions').click();
		await expectMode(page, 'Versions');
		await expect(tab(page, 'Settings')).toHaveCount(0);
		await expect(windowTabs(page)).toHaveCount(2);
	});

	test('should show a change in the Versions tab, without a close button of its own', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await workspace
			.agent()
			.edit('garden-plan.md', '---\ntitle: Garden plan\n---\nTomatoes by the wall.\n', 'Sunnier');
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await showChanges(page);
		await expect(windowTabs(page)).toHaveCount(2);
		await expect(page.getByRole('main').getByText(/Choose a change or a version/)).toBeVisible();

		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();
		await expect(tab(page, 'Changes: Garden plan')).toHaveAttribute('aria-selected', 'true');
		await expect(windowTabs(page)).toHaveCount(2);
		// The tab's own close is the one place to close it
		await expect(page.getByRole('main').getByRole('button', { name: 'Close' })).toHaveCount(0);
	});

	test('should close a mode’s tab like any tab, the next tab and its mode current', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openTwoTabs(page);
		await tab(page, 'Garden plan').click();
		await page.keyboard.press('Meta+Shift+g');
		await expectMode(page, 'Versions');

		await page.keyboard.press('Meta+w');
		await expect(windowTabs(page)).toHaveCount(2);
		await expect(tab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
		await expectMode(page, 'Home');

		// A mode opened from the last tab closes to the one before it
		await page.keyboard.press('Meta+Comma');
		await tab(page, 'Settings').hover();
		await tab(page, 'Settings').getByRole('button', { name: 'Close tab' }).click();
		await expect(tab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
		await expectMode(page, 'Home');
	});

	test('should go back to the last page tab from a mode, closing the mode’s tab', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openTwoTabs(page);
		await tab(page, 'Garden plan').click();
		await page.keyboard.press('Meta+Comma');
		await expect(windowTabs(page)).toHaveCount(3);
		// Selecting a page's tab switches to Home without closing Settings
		await tab(page, 'Welcome').click();
		await expectMode(page, 'Home');
		await tab(page, 'Settings').click();

		await sidebarTab(page, 'Home').click();

		await expectMode(page, 'Home');
		await expect(tab(page, 'Settings')).toHaveCount(0);
		await expect(tab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');
	});

	test('should open a mode on what it showed last, and leave modes out after a restart', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await page.keyboard.press('Meta+Comma');
		await sidebar(page)
			.getByRole('navigation', { name: 'Settings sections' })
			.getByRole('button', { name: 'About' })
			.click();
		await page.keyboard.press('Meta+w');

		await page.keyboard.press('Meta+Comma');
		await expect(page.getByRole('main', { name: 'Settings: About' })).toBeVisible();

		await page.reload();
		await expect(windowTabs(page)).toHaveCount(1);
		await expect(tab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');
		await expectMode(page, 'Home');
	});

	test('should leave no focus ring on a sidebar row after Trash, ⌘, and ⌘K', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		const ring = sidebar(page).locator(':focus-visible');

		await openTrash(page);
		await page.keyboard.press('Escape');
		await expect(ring).toHaveCount(0);

		await page.keyboard.press('Meta+Comma');
		await expectMode(page, 'Settings');
		await page.keyboard.press('Escape');
		await sidebarTab(page, 'Home').click();
		await expect(ring).toHaveCount(0);

		await page.keyboard.press('Meta+k');
		await page
			.getByRole('dialog', { name: 'Search' })
			.getByRole('textbox', { name: 'Search pages or type a command' })
			.fill('Garden plan');
		await page.keyboard.press('Enter');
		await expect(tab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
		await expect(ring).toHaveCount(0);
	});
});

test.describe('background work', () => {
	test('should show an agent editing pages as one line, and open its changes', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const agent = workspace.agent();
		await agent.edit('welcome.md', '---\ntitle: Welcome\n---\nNo marmalade left.\n', 'You ate it');
		await agent.edit(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes by the wall.\n',
			'Sunnier'
		);

		// While writes come in it says what the agent edits, then what it edited, on one line
		const line = sidebar(page).getByRole('status', { name: /^Claude Code (is editing|edited) / });
		await expect(line).toHaveCount(1);
		await expect(line).toHaveAccessibleName(
			/^Claude Code (is editing Garden plan…|edited 2 pages)$/
		);

		await line.click();
		await expectMode(page, 'Versions');
		await expect(tab(page, 'Changes: Garden plan')).toHaveAttribute('aria-selected', 'true');
		// It fades a few seconds after the last write
		await expect(line).toBeHidden({ timeout: 15_000 });
	});
});
