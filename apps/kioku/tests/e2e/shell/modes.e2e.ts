import type { Page } from '@playwright/test';
import {
	changesList,
	clickOnHover,
	editor,
	expect,
	openTrash,
	openTwoTabs,
	showChanges,
	sidebar,
	sidebarTab,
	test,
	windowTab,
	windowTabs
} from '../test';

/*
 * Tabs and the sidebar's modes as one model, see docs/decisions/tabs-and-modes.md: every tab has a mode, Pages,
 * Versions or Workspace settings, and the sidebar shows the current tab's. Versions and Workspace settings have one tab
 * each.
 */

async function expectMode(
	page: Page,
	name: 'Pages' | 'Versions' | 'Workspace settings'
): Promise<void> {
	await expect(sidebarTab(page, name)).toHaveAttribute('aria-selected', 'true');
}

test.describe('tabs and modes', () => {
	test('should switch the sidebar with the tab, keep one tab per mode and close a mode’s tab like any tab', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openTwoTabs(page);

		// A mode opens its tab after the current one
		await sidebarTab(page, 'Versions').click();
		await expect(windowTabs(page)).toHaveCount(3);
		await expect(windowTab(page, 'Versions')).toHaveAttribute('aria-selected', 'true');
		await expect(windowTabs(page).nth(1)).toHaveAccessibleName('Versions');

		// A page's tab brings Pages back, and the mode's tab brings the mode back
		await windowTab(page, 'Garden plan').click();
		await expectMode(page, 'Pages');
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		await windowTab(page, 'Versions').click();
		await expectMode(page, 'Versions');

		// The mode reuses its tab
		await windowTab(page, 'Welcome').click();
		await sidebarTab(page, 'Versions').click();
		await expect(windowTabs(page)).toHaveCount(3);
		await expect(windowTab(page, 'Versions')).toHaveAttribute('aria-selected', 'true');

		// The gear opens Workspace settings in a tab of its own, its sections in the sidebar, leaving Versions, whose
		// tab closes
		await sidebarTab(page, 'Workspace settings').click();
		await expectMode(page, 'Workspace settings');
		await expect(windowTabs(page)).toHaveCount(3);
		await expect(windowTab(page, 'Versions')).toHaveCount(0);
		await expect(page.getByRole('main', { name: 'Settings: Workspace' })).toBeVisible();
		await sidebar(page)
			.getByRole('navigation', { name: 'Settings sections' })
			.getByRole('button', { name: 'Versions and backup' })
			.click();
		await expect(page.getByRole('main', { name: 'Settings: Versions and backup' })).toBeVisible();
		await sidebarTab(page, 'Workspace settings').click();
		await expect(windowTabs(page)).toHaveCount(3);

		// ⌘W closes a mode's tab like any tab, the next tab and its mode current
		await page.keyboard.press('Meta+w');
		await expect(windowTabs(page)).toHaveCount(2);
		await expect(windowTab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
		await expectMode(page, 'Pages');

		// A mode opens on what it showed last, and a page's tab switches to Pages without closing it
		await sidebarTab(page, 'Workspace settings').click();
		await expect(page.getByRole('main', { name: 'Settings: Versions and backup' })).toBeVisible();
		await windowTab(page, 'Welcome').click();
		await expectMode(page, 'Pages');
		await expect(windowTab(page, 'Workspace settings')).toHaveCount(1);

		// From the mode, Pages goes back to the last page tab, closing the mode's tab
		await windowTab(page, 'Workspace settings').click();
		await sidebarTab(page, 'Pages').click();
		await expectMode(page, 'Pages');
		await expect(windowTab(page, 'Workspace settings')).toHaveCount(0);
		await expect(windowTab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');

		// A mode opened from the last tab closes to the one before it
		await windowTab(page, 'Garden plan').click();
		await sidebarTab(page, 'Workspace settings').click();
		await clickOnHover(
			windowTab(page, 'Workspace settings'),
			windowTab(page, 'Workspace settings').getByRole('button', { name: 'Close tab' })
		);
		await expect(windowTab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
		await expectMode(page, 'Pages');

		// A restart leaves the modes out
		await sidebarTab(page, 'Workspace settings').click();
		await page.reload();
		await expect(windowTabs(page)).toHaveCount(2);
		await expectMode(page, 'Pages');
	});

	test('should keep the three modes in the bar, the current one named, and leave Workspace settings for Versions', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		const bar = sidebar(page).getByRole('tablist', { name: 'Sidebar tabs' });
		await expect(bar.getByRole('tab')).toHaveCount(3);
		// The current mode shows its name beside its icon, the others their icon alone: the share of a tab's name
		// that its clip leaves in view. Settings shows short beside the workspace's avatar, its tooltip and name in full.
		const shown = (name: 'Pages' | 'Workspace settings'): Promise<number> =>
			sidebarTab(page, name)
				.getByText(name === 'Workspace settings' ? 'Settings' : name, { exact: true })
				.evaluate((label: HTMLElement) => {
					const range = document.createRange();
					range.selectNodeContents(label);
					const text = range.getBoundingClientRect();
					const clip = label.parentElement?.getBoundingClientRect() ?? text;
					const inView = Math.min(text.right, clip.right) - Math.max(text.left, clip.left);
					return Math.max(0, inView) / text.width;
				});
		await expect.poll(() => shown('Pages')).toBeGreaterThan(0.99);
		await expect.poll(() => shown('Workspace settings')).toBe(0);

		// The bar is the one place to click for Workspace settings. The workspace menu opens a frame after the
		// press, so its items are read, and Escape pressed, once it shows.
		await sidebar(page).locator('footer').getByRole('button').first().click();
		const menu = page.getByRole('menu');
		await expect(menu.getByRole('menuitem', { name: 'Trash', exact: true })).toBeVisible();
		await expect(menu.getByRole('menuitem', { name: /^Settings/ })).toHaveCount(0);
		await page.keyboard.press('Escape');
		await expect(menu).toBeHidden();

		await sidebarTab(page, 'Workspace settings').click();
		await expectMode(page, 'Workspace settings');
		await expect.poll(() => shown('Workspace settings')).toBeGreaterThan(0.99);
		await expect.poll(() => shown('Pages')).toBe(0);
		await expect(bar.getByRole('tab')).toHaveCount(3);
		await sidebarTab(page, 'Versions').click();
		await expectMode(page, 'Versions');
		await expect(windowTab(page, 'Workspace settings')).toHaveCount(0);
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
		await expect(windowTab(page, 'Changes: Garden plan')).toHaveAttribute('aria-selected', 'true');
		await expect(windowTabs(page)).toHaveCount(2);
		// The tab's own close is the one place to close it
		await expect(page.getByRole('main').getByRole('button', { name: 'Close' })).toHaveCount(0);
	});

	test('should leave no focus ring on a sidebar row after Trash, Workspace settings, ⌘, and ⌘K', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		const ring = sidebar(page).locator(':focus-visible');

		await openTrash(page);
		await page.keyboard.press('Escape');
		await expect(ring).toHaveCount(0);

		await sidebarTab(page, 'Workspace settings').click();
		await expectMode(page, 'Workspace settings');
		await sidebarTab(page, 'Pages').click();
		await expect(ring).toHaveCount(0);

		// The Kioku settings tab, and ⌘W back from it
		await page.keyboard.press('Meta+Comma');
		await expect(page.getByRole('main', { name: 'Settings: General' })).toBeVisible();
		await page.keyboard.press('Meta+w');
		await expect(sidebar(page)).toBeVisible();
		await expect(ring).toHaveCount(0);

		await page.keyboard.press('Meta+k');
		await page
			.getByRole('dialog', { name: 'Search' })
			.getByRole('textbox', { name: 'Search pages or type a command' })
			.fill('Garden plan');
		await page.keyboard.press('Enter');
		await expect(windowTab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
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
		await expect(windowTab(page, 'Changes: Garden plan')).toHaveAttribute('aria-selected', 'true');
		// It fades a few seconds after the last write
		await expect(line).toBeHidden({ timeout: 15_000 });
	});
});
