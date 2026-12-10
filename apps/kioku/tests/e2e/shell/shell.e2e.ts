import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator } from '@playwright/test';
import { box, clickOnHover, expect, openRow, settled, sidebar, tableRow, test } from '../test';

test.describe('shell', () => {
	test('should tick off the setup row’s steps from the workspace, and put it away and back', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const row = sidebar(page).getByRole('region', { name: 'Finish setting up' });
		const steps = row.getByRole('progressbar', { name: 'Steps done' });
		const menu = page.getByRole('menu');
		// The open steps, as the row's menu lists them, each with one place, its row
		const openSteps = async (): Promise<string[]> => {
			await row.getByRole('button', { name: /Finish setting up/ }).click();
			await expect(menu.getByRole('menuitem', { name: 'Hide setup' })).toBeVisible();
			const names = await menu.getByRole('menuitem').allInnerTexts();
			await page.keyboard.press('Escape');
			await expect(menu).toBeHidden();
			return names.map((name) => name.trim()).filter((name) => name !== 'Hide setup');
		};
		// Pages of its own, or one made by hand, don't count as an import
		await expect(steps).toHaveAttribute('aria-valuenow', '0');
		await expect(row).toContainText('0 of 4');
		await page.keyboard.press('Meta+n');
		await expect(page.getByRole('textbox', { name: 'Page title' })).toBeFocused();
		await expect(steps).toHaveAttribute('aria-valuenow', '0');
		expect(await openSteps()).toEqual([
			'Import from Notion',
			'Back up',
			'Connect an agent',
			'Add a favorite'
		]);

		// An import's report ticks off the import, as only an import leaves one
		await workspace.write('Imported from Notion.md', '# Imported from Notion\n');
		await expect(steps).toHaveAttribute('aria-valuenow', '1');
		expect(await openSteps()).toEqual(['Back up', 'Connect an agent', 'Add a favorite']);

		// An agent's first call through kioku mcp ticks off Connect an agent
		await workspace.agent().call('list_pages', {});
		await workspace
			.agent()
			.edit('welcome.md', '---\ntitle: Welcome\n---\n# Welcome\n\nHello.\n', 'Say hello');
		await expect(steps).toHaveAttribute('aria-valuenow', '2');
		expect(await openSteps()).toEqual(['Back up', 'Add a favorite']);

		// A step's row opens its step: adding the open page ticks off the favorites
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await row.getByRole('button', { name: /Finish setting up/ }).click();
		await menu.getByRole('menuitem', { name: 'Add a favorite' }).click();
		await page.getByRole('button', { name: 'Add “Garden plan” to Favorites' }).click();
		await expect(steps).toHaveAttribute('aria-valuenow', '3');
		expect(await openSteps()).toEqual(['Back up']);

		// Hide setup puts it away on this device, and the workspace menu brings it back
		await row.getByRole('button', { name: /Finish setting up/ }).click();
		await menu.getByRole('menuitem', { name: 'Hide setup' }).click();
		await expect(row).toBeHidden();
		await page.reload();
		await expect(sidebar(page).getByRole('tree', { name: 'Favorites' })).toBeVisible();
		await expect(row).toBeHidden();
		await sidebar(page)
			.getByRole('button', { name: /kioku-e2e-/ })
			.click();
		await page.getByRole('menuitem', { name: 'Finish setting up' }).click();
		await expect(row).toBeVisible();
		await expect(row).toContainText('3 of 4');
	});

	test('should keep the workspace menu to switching workspaces and Trash, as Notion’s switcher, with the version at its foot, copied on a click', async ({
		page,
		workspace
	}) => {
		// Another workspace opened before on this device, moved away since
		const other = path.join(path.dirname(workspace.root), 'kioku-e2e-moved', 'Recipes');
		await page.addInitScript((folder) => {
			localStorage.setItem(
				'kioku:recent-workspaces',
				JSON.stringify({ $schema: 'recent-workspaces@1', value: [folder] })
			);
		}, other);
		await workspace.open(page);
		const name = path.basename(workspace.root);

		// The trigger is the workspace's icon, named for hover and screen readers; the menu's head shows the icon beside
		// the name
		const trigger = sidebar(page).locator('footer').getByRole('button', { name });
		await expect(trigger.locator('[data-slot=avatar]')).toBeVisible();
		await expect(trigger).not.toContainText(name);
		await trigger.click();
		const menu = page.getByRole('menu');
		await expect(menu.locator('[data-slot=avatar]').first()).toBeVisible();
		await expect(menu.getByText(name, { exact: true })).toBeVisible();

		// The other workspaces to switch to, each after its icon, then what acts on the whole workspace; what is set
		// once is in Settings, and closing the workspace is the File menu's and ⌘K's
		await expect(menu.getByRole('menuitem')).toHaveText([
			/Recipes$/,
			'Open another workspace…',
			'Trash',
			/^v/,
			'License'
		]);

		// The foot says which Kioku this is, its version from the app's package and the commit it was built from, beside
		// its license, and a click copies the version and commit
		const { version } = JSON.parse(await fs.readFile('package.json', 'utf8')) as {
			version: string;
		};
		const foot = menu.locator('[data-slot=menu-foot]');
		await expect(foot).toHaveText(
			new RegExp(`^v${version.replaceAll('.', '\\.')} dev \\([0-9a-z-]+\\)·License$`)
		);
		await page
			.context()
			.grantPermissions(['clipboard-read', 'clipboard-write'])
			.catch(() => undefined);
		await foot.getByRole('menuitem', { name: /^v/ }).click();
		await expect(page.getByText('Copied the version')).toBeVisible();
		await trigger.click();

		// A workspace that isn't there any more says so and leaves the list
		await menu.getByRole('menuitem', { name: 'Recipes' }).click();
		await expect(page.getByText("Recipes isn't there any more")).toBeVisible();
		await trigger.click();
		await expect(menu.getByRole('menuitem', { name: 'Recipes' })).toHaveCount(0);
	});

	test('should show each place a page opens in by its one icon, wherever it is opened from', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const icon = (control: Locator): Locator => control.locator('svg').first();

		// The sidebar row's Open in side peek, and the peek's own mode once open
		const row = sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true });
		await clickOnHover(row, row.getByRole('button', { name: 'More' }));
		await expect(icon(page.getByRole('menuitem', { name: /^Open in side peek/ }))).toHaveClass(
			/lucide-side-peek/
		);
		await page.keyboard.press('Escape');

		// A row's menu opens it as its view does, with that place's icon, as the row's Open shows it, and as a full page
		// with that one's
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await tableRow(page, 'Piranesi').locator('[data-row-title]').click({ button: 'right' });
		for (const [name, place] of [
			['Open', /lucide-side-peek/],
			['Open as full page', /lucide-full-page/]
		] as const) {
			await expect(icon(page.getByRole('menuitem', { name, exact: true }))).toHaveClass(place);
		}
		await page.keyboard.press('Escape');

		// A view's row: the peek's Switch peek mode shows where it is by that place's icon alone, with no ⌄ that would read
		// as a third arrow beside ↑ and ↓, Open as full page the full page, and the menu names each place with its icon
		await openRow(page, 'Piranesi');
		await expect(icon(page.getByRole('button', { name: 'Switch peek mode' }))).toHaveClass(
			/lucide-side-peek/
		);
		await expect(page.getByRole('button', { name: 'Switch peek mode' }).locator('svg')).toHaveCount(
			1
		);
		await expect(icon(page.getByRole('button', { name: 'Open as full page' }))).toHaveClass(
			/lucide-full-page/
		);
		await page.getByRole('button', { name: 'Switch peek mode' }).click();
		for (const [name, place] of [
			['Side peek', 'side-peek'],
			['Center peek', 'center-peek'],
			['Full page', 'full-page']
		]) {
			await expect(icon(page.getByRole('menuitemradio', { name }))).toHaveClass(
				new RegExp(`lucide-${place}`)
			);
		}
		await page.keyboard.press('Escape');

		// The page panel's Page info, in the peek's bar as in the page's header
		await expect(
			icon(page.locator('[data-peek]').getByRole('button', { name: 'Page info' }))
		).toHaveClass(/lucide-page-panel/);
	});

	test('should open a parent from the breadcrumb', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');
		// From the side peek to the full page, which the breadcrumb follows
		await page.getByRole('button', { name: 'Open as full page' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');

		const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
		await expect(breadcrumb.getByRole('button', { name: 'Piranesi' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await breadcrumb.getByRole('button', { name: 'Reading list' }).click();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeVisible();
	});

	test('should set the breadcrumb tight as Notion’s, a “/” between crumbs whose plates stand clear of it @visual', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');
		await page.getByRole('button', { name: 'Open as full page' }).click();
		const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
		await expect(breadcrumb).toHaveText('Reading list/Piranesi');
		// Once the page is in place of its peek
		await settled(page);

		const [parent, separator, current] = await Promise.all([
			box(breadcrumb.getByRole('button', { name: 'Reading list' })),
			box(breadcrumb.getByText('/', { exact: true })),
			box(breadcrumb.getByRole('button', { name: 'Piranesi' }))
		]);
		// A plate under the pointer doesn't touch the "/", with the same room on either side of it
		expect(separator.x - (parent.x + parent.width)).toBeCloseTo(2, 0);
		expect(current.x - (separator.x + separator.width)).toBeCloseTo(2, 0);
		// Notion's titles sit about 20px apart; Kioku's chevron between padded buttons was 50
		expect(current.x - (parent.x + parent.width)).toBeLessThan(12);
	});

	test('should rename the page from its own crumb, as Notion does', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
		const field = page
			.getByRole('dialog', { name: 'Rename' })
			.getByRole('textbox', { name: 'Name' });

		await breadcrumb.getByRole('button', { name: 'Garden plan' }).click();
		await expect(field).toBeFocused();
		await expect(field).toHaveValue('Garden plan');
		// Its name is selected, so typing replaces it
		await page.keyboard.type('Summer garden');
		await page.keyboard.press('Enter');

		await expect(field).toBeHidden();
		await expect(breadcrumb.getByRole('button', { name: 'Summer garden' })).toBeVisible();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Summer garden');
		await expect.poll(() => workspace.exists('summer-garden.md')).toBe(true);
	});

	test('should name the agent that made the last edit', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(page.getByText('Edited just now by you')).toBeVisible();
		await workspace
			.agent()
			.edit(
				'garden-plan.md',
				'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nPeppers by the shed.\n',
				'Add the peppers'
			);
		const edited = page.getByRole('button', { name: /^Edited .+ by Claude Code/ });
		await expect(edited).toBeVisible({ timeout: 10_000 });
		await expect(edited).toHaveAccessibleName(/by Claude Code, not in a version yet$/);

		// Its version names the agent in its trailer, and the top bar still names it, now in a version
		await page.keyboard.press('Meta+s');
		await expect.poll(() => workspace.lastVersion()).toContain('Kioku-Agent: Claude Code');
		await expect(edited).toBeVisible({ timeout: 10_000 });
		await expect(edited).toHaveAccessibleName(/by Claude Code$/);
	});

	test('should list the pages of a plain folder', async ({ page, workspace }) => {
		await fs.mkdir(path.join(workspace.root, 'Trips'));
		await workspace.write('Trips/Lisbon.md', 'Pastéis at Belém.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Trips' }).click();
		await expect(page.getByRole('heading', { name: 'Trips' })).toBeVisible();
		await page.getByRole('list', { name: 'Pages in this folder' }).getByText('Lisbon').click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Lisbon');
	});
});
