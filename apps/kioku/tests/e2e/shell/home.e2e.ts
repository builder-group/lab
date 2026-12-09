import path from 'node:path';
import type { Page } from '@playwright/test';
import { box, createWorkspace, editor, expect, sidebar, test, windowTab } from '../test';

/*
 * Home, the place above workspaces, as Figma's file browser is above files: the house at the tab strip's start, the
 * ways to start a workspace with the tour beside them, the workspaces this device remembers as cards, and the pages
 * visited last across them.
 * Home is a place of the whole window, not a tab. Kioku's own, see docs/decisions/home.md.
 */

function home(page: Page) {
	const chip = page.getByRole('button', { name: 'Home', exact: true });
	return {
		chip,
		tabs: page.getByRole('tablist', { name: 'Tabs', exact: true }),
		back: page.getByRole('button', { name: /^Back to / }),
		workspaces: page.getByRole('region', { name: 'Workspaces' }),
		recent: page.getByRole('region', { name: 'Recently visited' })
	};
}

async function closeWorkspace(page: Page): Promise<void> {
	await page.keyboard.press('Meta+k');
	const palette = page.getByRole('dialog', { name: 'Search' });
	await palette
		.getByRole('textbox', { name: 'Search pages or type a command' })
		.fill('Close workspace');
	await palette.getByRole('option', { name: /^Close workspace/ }).click();
}

test.describe('home', () => {
	test('should go Home from the tab strip and back, and open a recent page from it @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await expect(editor(page)).toContainText('a plain file in a folder you own');

		// The house at the tab strip's start shows Home in place of the sidebar and the page. Kioku's own: Home is above
		// the workspaces, so its band has one way back, "← workspace", and no page history, tabs, house, title or
		// sidebar toggle; on its right the app's settings, shown and disabled until they hold something
		const { chip, tabs, back, workspaces, recent } = home(page);
		const name = path.basename(workspace.root);
		await chip.click();
		await expect(sidebar(page)).toBeHidden();
		await expect(tabs).toHaveCount(0);
		await expect(chip).toHaveCount(0);
		await expect(page.getByRole('heading', { name: 'Home' })).toHaveCount(0);
		await expect(back).toHaveAccessibleName(`Back to ${name}`);
		await expect(back).toHaveText(name);
		for (const gone of ['Back', 'Forward', 'Show sidebar']) {
			await expect(page.getByRole('button', { name: gone, exact: true })).toHaveCount(0);
		}
		await expect(page.getByRole('button', { name: 'App settings' })).toBeDisabled();
		expect((await box(recent)).y).toBeLessThan((await box(workspaces)).y);
		// One composition centered in the window with two cards as with many, its column as wide as its cards
		const start = page.getByRole('complementary', { name: 'Start' });
		const middle = (page.viewportSize()?.width ?? 0) / 2;
		await expect
			.poll(async () => {
				const [from, to] = [await box(start), await box(workspaces)];
				return Math.round(Math.abs((from.x + to.x + to.width) / 2 - middle));
			})
			.toBeLessThanOrEqual(1);
		const card = workspaces.getByRole('button', { name, exact: true });
		await expect(card).toHaveAttribute('aria-current', 'page');
		// The open workspace's card shows the page visited last in small
		await expect(card).toContainText('Welcome');
		await expect(recent.getByRole('button')).toHaveText([/^Welcome/, /^Garden plan/]);

		// The open workspace's card goes back to the pages as they were
		await card.click();
		await expect(windowTab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');
		await expect(editor(page)).toContainText('a plain file in a folder you own');
		await expect(tabs).toBeVisible();
		await expect(chip).toBeVisible();

		// A recent page opens in the tab, and the open workspace's card goes back to it
		await chip.click();
		await recent.getByRole('button', { name: 'Garden plan' }).click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		await chip.click();
		await card.click();
		await expect(sidebar(page)).toBeVisible();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
	});

	test("should go back to the tabs as they were from ← in the band, the open workspace's card, ⌘[ and Escape", async ({
		page,
		workspace
	}) => {
		const other = await createWorkspace('basic');
		try {
			// Another workspace opened before on this device, listed after the open one all the same
			await other.opened();
			await page.addInitScript((folder) => {
				localStorage.setItem(
					'kioku:recent-workspaces',
					JSON.stringify({ $schema: 'recent-workspaces@1', value: [folder] })
				);
			}, other.root);
			await workspace.open(page);
			await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
			await page.keyboard.press('Meta+t');
			await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
			await windowTab(page, 'Garden plan').click();
			const asTheyWere = async (): Promise<void> => {
				await expect(sidebar(page)).toBeVisible();
				await expect(windowTab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
				await expect(windowTab(page, 'Welcome')).toHaveAttribute('aria-selected', 'false');
				await expect(editor(page)).toContainText('Tomatoes along the fence.');
			};
			const { chip, workspaces } = home(page);

			// The open workspace's card comes first, marked Open
			await chip.click();
			const card = workspaces.getByRole('button', { name: /^kioku-e2e-/ }).first();
			await expect(card).toHaveAccessibleName(path.basename(workspace.root));
			await expect(card).toHaveAttribute('aria-current', 'page');
			await expect(card).toContainText('Open');
			await card.click();
			await asTheyWere();

			// ⌘[ is Back on Home, and so is "← workspace" in its band, which a person finds without knowing a key
			await chip.click();
			await expect(sidebar(page)).toBeHidden();
			await page.keyboard.press('Meta+BracketLeft');
			await asTheyWere();
			await chip.click();
			await home(page).back.click();
			await asTheyWere();

			// ⌘\ goes back to the pages with the sidebar shown, even after it was hidden
			await page.keyboard.press('Meta+Backslash');
			await expect(sidebar(page)).toBeHidden();
			await chip.click();
			await page.keyboard.press('Meta+Backslash');
			await asTheyWere();

			// Escape too, once a menu open on Home has had it
			await chip.click();
			await card.click({ button: 'right' });
			const menu = page.getByRole('menu');
			await expect(menu).toBeVisible();
			await page.keyboard.press('Escape');
			await expect(menu).toBeHidden();
			await expect(workspaces).toBeVisible();
			await page.keyboard.press('Escape');
			await asTheyWere();
		} finally {
			await other.remove();
		}
	});

	test('should open another workspace and a page of it from Home, and remove one from the list', async ({
		page,
		workspace
	}) => {
		const other = await createWorkspace('basic');
		try {
			// Opened before on this device, with a page visited there
			await other.opened();
			await page.addInitScript((folder) => {
				localStorage.setItem(
					'kioku:recent-workspaces',
					JSON.stringify({ $schema: 'recent-workspaces@1', value: [folder] })
				);
				localStorage.setItem(
					'kioku:recent-pages',
					JSON.stringify({
						$schema: 'recent-pages@1',
						value: [{ workspace: folder, path: 'garden-plan.md', at: Date.now() - 60_000 }]
					})
				);
			}, other.root);
			await workspace.open(page);
			const { chip, workspaces, recent } = home(page);
			await chip.click();

			// Read from its files without opening it: its name, a page of it in small, and its pages in Recent, named by
			// their workspace
			const otherName = path.basename(other.root);
			const otherCard = workspaces.getByRole('button', { name: otherName, exact: true });
			await expect(otherCard).toContainText('Garden plan');
			await expect(otherCard).not.toHaveAttribute('aria-current', 'page');
			const page2 = recent
				.getByRole('button', { name: 'Garden plan' })
				.filter({ hasText: otherName });
			await expect(page2).toBeVisible();

			// A page of it opens the workspace on that page
			await page2.click();
			await expect(sidebar(page)).toBeVisible();
			await expect(editor(page)).toContainText('Tomatoes along the fence.');
			await expect(
				sidebar(page).locator('footer').getByRole('button', { name: otherName })
			).toBeVisible();

			// Remove from list forgets the first workspace here, and leaves its files
			await chip.click();
			const firstName = path.basename(workspace.root);
			const firstCard = workspaces.getByRole('button', { name: firstName, exact: true });
			const firstPages = recent.getByRole('button').filter({ hasText: firstName });
			await expect(firstPages).not.toHaveCount(0);
			await firstCard.click({ button: 'right' });
			await page.getByRole('menuitem', { name: 'Remove from list' }).click();
			await expect(firstCard).toHaveCount(0);
			// Its pages leave Recent with it
			await expect(firstPages).toHaveCount(0);
			await expect(page2).toBeVisible();
			expect(await workspace.exists('welcome.md')).toBe(true);
			// The open one can't be removed, since it would come back at once
			await workspaces
				.getByRole('button', { name: otherName, exact: true })
				.click({ button: 'right' });
			await expect(page.getByRole('menuitem', { name: 'Remove from list' })).toBeDisabled();
		} finally {
			await other.remove();
		}
	});

	test('should take the tour without asking where, and come back to the same one', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const { chip, workspaces } = home(page);
		const takeTour = page
			.getByRole('group', { name: 'Start a workspace' })
			.getByRole('button', { name: 'Take the tour' });
		const title = page.getByRole('textbox', { name: 'Page title' });
		const footer = sidebar(page).locator('footer');

		// No panel asks for a folder: the tour opens at once in Kioku's own, on its welcome page
		await chip.click();
		await takeTour.click();
		await expect(title).toHaveText('Welcome to Kioku');
		await expect(footer.getByRole('button', { name: 'Kioku Tour' })).toBeVisible();
		await editor(page).getByText('Every page here', { exact: false }).click();
		await page.keyboard.press('Meta+ArrowDown');
		await page.keyboard.type(' Taken once.');

		// Taken again, it is the same workspace as it was left, listed once on Home
		await home(page).chip.click();
		await expect(workspaces.getByRole('button', { name: 'Kioku Tour', exact: true })).toHaveCount(
			1
		);
		await workspaces
			.getByRole('button', { name: path.basename(workspace.root), exact: true })
			.click();
		await expect(footer.getByRole('button', { name: path.basename(workspace.root) })).toBeVisible();
		await home(page).chip.click();
		await takeTour.click();
		await expect(title).toHaveText('Welcome to Kioku');
		await expect(editor(page)).toContainText('Taken once.');
		await home(page).chip.click();
		await expect(workspaces.getByRole('button', { name: 'Kioku Tour', exact: true })).toHaveCount(
			1
		);
	});

	test('should show Home without a workspace open, after Close workspace', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		// Rare, so the workspace menu leaves it to ⌘K and the File menu
		await sidebar(page).locator('footer').getByRole('button').first().click();
		await expect(page.getByRole('menuitem', { name: 'Trash' })).toBeVisible();
		await expect(page.getByRole('menuitem', { name: 'Close workspace' })).toHaveCount(0);
		await page.keyboard.press('Escape');
		await closeWorkspace(page);

		// No tabs, no house and nothing to go back to; the app's settings stay in their place
		const { chip, tabs, back, workspaces } = home(page);
		await expect(page.getByRole('button', { name: 'New workspace…' })).toBeVisible();
		await expect(chip).toHaveCount(0);
		await expect(tabs).toHaveCount(0);
		await expect(back).toHaveCount(0);
		const card = workspaces.getByRole('button', {
			name: path.basename(workspace.root),
			exact: true
		});
		await card.click();
		await expect(sidebar(page)).toBeVisible();
		await expect(chip).toBeVisible();
	});
});
