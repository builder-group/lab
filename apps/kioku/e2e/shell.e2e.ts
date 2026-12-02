import fs from 'node:fs/promises';
import path from 'node:path';
import { clickOnHover, editor, expect, sidebar, test } from './test';

// A 1×1 PNG, for uploading an icon through the browser's file input
const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
	'base64'
);

test.describe('shell', () => {
	test('should tick off the setup card’s steps from the workspace, and put it away and back', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const card = sidebar(page).getByRole('region', { name: 'Finish setting up' });
		const steps = card.getByRole('progressbar', { name: 'Steps done' });
		// Pages of its own, or one made by hand, don't count as an import; each step has one place, its row
		await expect(steps).toHaveAttribute('aria-valuenow', '0');
		await page.keyboard.press('Meta+n');
		await expect(page.getByRole('textbox', { name: 'Page title' })).toBeFocused();
		await expect(steps).toHaveAttribute('aria-valuenow', '0');
		await expect(card.getByRole('listitem')).toHaveText([
			'Import from Notion',
			'Back up',
			'Connect an agent',
			'Add a favorite'
		]);
		await expect(card.getByRole('button', { name: 'Import from Notion' })).toHaveCount(1);

		// An import's report ticks off the import, as only an import leaves one
		await workspace.write('Imported from Notion.md', '# Imported from Notion\n');
		await expect(steps).toHaveAttribute('aria-valuenow', '1');
		await expect(card.getByRole('listitem')).toHaveText([
			'Back up',
			'Connect an agent',
			'Add a favorite'
		]);

		// An agent's first call through kioku mcp ticks off Connect an agent
		await workspace.agent().call('list_pages', {});
		await workspace
			.agent()
			.edit('welcome.md', '---\ntitle: Welcome\n---\n# Welcome\n\nHello.\n', 'Say hello');
		await expect(steps).toHaveAttribute('aria-valuenow', '2');
		await expect(card.getByRole('listitem')).toHaveText(['Back up', 'Add a favorite']);

		// A row opens its step: adding the open page ticks off the favorites
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await card.getByRole('button', { name: 'Add a favorite' }).click();
		await page.getByRole('button', { name: 'Add “Garden plan” to Favorites' }).click();
		await expect(steps).toHaveAttribute('aria-valuenow', '3');
		await expect(card.getByRole('listitem')).toHaveText(['Back up']);

		// × puts it away on this device, and the workspace menu brings it back
		await card.getByRole('button', { name: 'Dismiss setup' }).click();
		await expect(card).toBeHidden();
		await page.reload();
		await expect(sidebar(page).getByRole('tree', { name: 'Favorites' })).toBeVisible();
		await expect(card).toBeHidden();
		await sidebar(page)
			.getByRole('button', { name: /kioku-e2e-/ })
			.click();
		await page.getByRole('menuitem', { name: 'Finish setting up' }).click();
		await expect(card).toBeVisible();
		await expect(card.getByRole('button', { name: 'Back up' })).toBeVisible();
	});

	test('should star a page into Favorites and kioku.yaml', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await page.getByRole('button', { name: 'Add to Favorites' }).click();

		const favorites = sidebar(page).getByRole('tree', { name: 'Favorites' });
		await expect(favorites.getByRole('treeitem', { name: 'Garden plan' })).toBeVisible();
		// A new kioku.yaml starts with its format's tag
		await expect
			.poll(() => workspace.read('kioku.yaml').catch(() => ''))
			.toBe('$kioku: workspace@1\nfavorites:\n  - garden-plan.md\n');

		// From a favorite, like from its row under Pages
		await sidebar(page)
			.getByRole('tree', { name: 'Pages' })
			.getByRole('treeitem', { name: 'Welcome' })
			.click();
		await favorites.getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Garden plan');

		await page.getByRole('button', { name: 'Remove from Favorites' }).click();
		await expect(favorites).toBeHidden();
		await expect.poll(() => workspace.read('kioku.yaml')).toBe('$kioku: workspace@1\n');
	});

	test('should open a parent from the breadcrumb', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page
			.getByRole('grid', { name: 'Pages' })
			.getByRole('button', { name: 'Piranesi' })
			.first()
			.click();
		// From the side peek to the full page, which the breadcrumb follows
		await page.getByRole('button', { name: 'Open as full page' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Piranesi');

		const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
		await expect(breadcrumb.getByRole('button', { name: 'Piranesi' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await breadcrumb.getByRole('button', { name: 'Reading list' }).click();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeVisible();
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
		await expect(page.getByRole('button', { name: /^Edited .+ by Claude Code/ })).toBeVisible({
			timeout: 10_000
		});

		// Its version names the agent in its trailer, and the top bar still names it
		await page.keyboard.press('Meta+s');
		await expect.poll(() => workspace.lastVersion()).toContain('Kioku-Agent: Claude Code');
		await expect(page.getByRole('button', { name: /^Edited .+ by Claude Code/ })).toBeVisible({
			timeout: 10_000
		});
		await expect(page.getByText('Unsaved', { exact: true })).toBeHidden();
	});

	test('should bold the letters search matched', async ({ page, workspace }) => {
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });
		await page.keyboard.press('Meta+k');
		// A workspace just opened has no recent page but the one open, so its first pages show before typing
		await expect(palette.getByRole('group', { name: 'Pages' })).toBeVisible();
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('plan');
		const result = palette.getByRole('button', { name: /^Garden plan/ });
		await expect(result.locator('mark')).toHaveText('plan');
	});

	test('should upload an image as a page icon', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await clickOnHover(
			page.getByRole('textbox', { name: 'Page title' }),
			page.getByRole('button', { name: 'Add icon' })
		);
		await page.getByRole('tab', { name: 'Upload' }).click();
		await expect(page.getByRole('button', { name: 'Upload an image' })).toBeVisible();
		await page
			.getByLabel('Upload icon')
			.setInputFiles({ name: 'sprout.png', mimeType: 'image/png', buffer: PNG });

		await expect
			.poll(() => workspace.read('garden-plan.md'))
			.toContain('icon: garden-plan/sprout.png');
		expect(await workspace.exists('garden-plan/sprout.png')).toBe(true);
		// Shown as an image in the header and the sidebar
		await expect(page.getByRole('button', { name: 'Change icon' }).locator('img')).toBeVisible();
		await expect(
			sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).locator('img')
		).toBeVisible();
	});

	test('should write today’s page on its first edit when ⌘J opens it before its repeat', async ({
		page,
		workspace
	}) => {
		// No fixed clock: the editor's change events are debounced by the time
		const now = new Date();
		const pad = (n: number): string => String(n).padStart(2, '0');
		const today = `journal/${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.md`;
		// Due only from a minute before midnight, so opening the workspace doesn't make it
		await fs.mkdir(path.join(workspace.root, 'journal', '_templates'), { recursive: true });
		await workspace.write(
			'journal/database.yaml',
			'properties:\n  - name: Date\n    type: date\ntemplates:\n  repeat:\n    - template: daily\n      every: day\n      at: "23:59"\n'
		);
		await workspace.write(
			'journal/_templates/daily.md',
			'---\ntitle: Daily\n---\n## What happened\n'
		);
		workspace.commit();
		await workspace.open(page);
		await expect(sidebar(page).getByRole('button', { name: 'Search' })).toBeVisible();
		await expect(sidebar(page).getByRole('treeitem', { name: 'Today', exact: true })).toBeHidden();

		await page.keyboard.press('Meta+j');
		await expect(page.getByRole('heading', { level: 1 })).toContainText(String(now.getFullYear()));
		expect(await workspace.exists(today)).toBe(false);
		await editor(page).getByText('What happened').click();
		await page.keyboard.press('End');
		await page.keyboard.type('Slept well');
		await expect.poll(() => workspace.read(today).catch(() => '')).toContain('Slept well');
		expect(await workspace.read(today)).toContain('What happened');
		expect(await workspace.read(today)).toMatch(
			/^---\ntitle: "\d{4}-\d{2}-\d{2}"\nDate: \d{4}-\d{2}-\d{2}\n---\n/
		);
	});

	test('should list the pages of a plain folder', async ({ page, workspace }) => {
		await fs.mkdir(path.join(workspace.root, 'Trips'));
		await workspace.write('Trips/Lisbon.md', 'Pastéis at Belém.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Trips' }).click();
		await expect(page.getByRole('heading', { name: 'Trips' })).toBeVisible();
		await page.getByRole('list', { name: 'Pages in this folder' }).getByText('Lisbon').click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Lisbon');
	});
});
