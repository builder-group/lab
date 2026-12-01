import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
	editor,
	expect,
	showHistory,
	sidebar,
	sidebarTab,
	test,
	toggle,
	windowTabs,
	type TWorkspace
} from './test';

/** The page panel on the right of a page tab */
/** The tab's page's panel */
function panel(page: Page): Locator {
	return page.locator('[data-page-panel="page"]');
}

/** The peeked page's panel, inside the peek */
function peekPanel(page: Page): Locator {
	return page.locator('[data-page-panel="peek"]');
}

async function openPage(page: Page, workspace: TWorkspace, title: string): Promise<void> {
	await workspace.open(page);
	await sidebar(page).getByRole('treeitem', { name: title, exact: true }).click();
	await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue(title);
}

test.describe('page panel', () => {
	test('should open and close with ⇧⌘I, follow the tab, stay out of reviews and come back after a reload', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Garden plan');
		await expect(panel(page)).toBeHidden();

		await page.keyboard.press('Meta+Shift+i');
		await expect(panel(page).getByRole('region', { name: 'Info' })).toBeVisible();
		await expect(panel(page).getByRole('group', { name: 'Words' })).toContainText('4');
		await page.keyboard.press('Meta+Shift+i');
		await expect(panel(page)).toBeHidden();

		// Open, it shows each tab's page
		await page.keyboard.press('Meta+Shift+i');
		await sidebar(page)
			.getByRole('treeitem', { name: 'Welcome', exact: true })
			.click({
				modifiers: ['Meta', 'Shift']
			});
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Welcome');
		await expect(panel(page).getByLabel('Path Welcome.md')).toBeVisible();

		// A review has none; its page tab still does
		const history = await showHistory(page);
		await history.getByRole('button', { name: /^Create workspace/ }).click();
		await history
			.getByRole('group', { name: 'Files in Create workspace' })
			.getByRole('button', { name: /^Welcome/ })
			.click();
		await expect(page.getByRole('tab', { name: 'History: Welcome' })).toBeVisible();
		await expect(panel(page)).toBeHidden();
		await page.getByRole('tab', { name: 'Welcome', exact: true }).click();
		await expect(panel(page).getByLabel('Path Welcome.md')).toBeVisible();

		// Kept on this device, on the same view
		await panel(page).getByRole('button', { name: 'Contents' }).click();
		await page.reload();
		await expect(panel(page)).toContainText('No headings yet');
		await expect(panel(page).getByRole('button', { name: 'Contents' })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
	});

	test("should show a plain page's properties and change one line of its file", async ({
		page,
		workspace
	}) => {
		await page.clock.setSystemTime(new Date('2026-11-28T10:00:00'));
		const body = 'Tomatoes along the fence.\n';
		await workspace.write(
			'garden-plan.md',
			`---\ntitle: Garden plan\nstatus: draft\ndue: 2026-12-02\nicon: 🍅\n---\n${body}`
		);
		workspace.commit('Plan the garden');
		await openPage(page, workspace, 'Garden plan');
		await page.keyboard.press('Meta+Shift+i');

		const properties = panel(page).getByRole('list', { name: 'Properties' });
		await expect(properties.getByRole('listitem', { name: 'status' })).toContainText('draft');
		// The page's own icon isn't one of its properties
		await expect(properties.getByRole('listitem', { name: 'icon' })).toHaveCount(0);

		await properties.locator('[data-property="due"]').click();
		await page.getByRole('gridcell', { name: '9 Dec 2026', exact: true }).click();
		await expect
			.poll(() => workspace.read('garden-plan.md'))
			.toBe(`---\ntitle: Garden plan\nstatus: draft\ndue: 2026-12-09\nicon: 🍅\n---\n${body}`);

		// A new one by type, then name, with no value yet: its type is the workspace's, for every page's "Planted"
		await panel(page).getByRole('button', { name: 'Add a property' }).click();
		await page.getByRole('button', { name: 'Date', exact: true }).click();
		const name = page.getByRole('textbox', { name: 'Name the new property' });
		await expect(name).toHaveValue('Date');
		await name.fill('Planted');
		await name.press('Enter');
		await expect
			.poll(() => workspace.read('garden-plan.md'))
			.toBe(
				`---\ntitle: Garden plan\nstatus: draft\ndue: 2026-12-09\nicon: 🍅\nPlanted:\n---\n${body}`
			);
		await expect
			.poll(() => workspace.read('kioku.yaml').catch(() => ''))
			.toBe('$kioku: workspace@1\nproperties:\n  Planted: date\n');

		// It edits with its type's editor
		await properties.locator('[data-property="Planted"]').click();
		await page.getByRole('gridcell', { name: '30 Nov 2026', exact: true }).click();
		await expect
			.poll(() => workspace.read('garden-plan.md'))
			.toContain('icon: 🍅\nPlanted: 2026-11-30\n---');
		await page.keyboard.press('Escape');

		// Its name opens its menu: renamed in its place, then deleted from this page only
		await properties.getByRole('button', { name: 'status property' }).click();
		const rename = page.getByRole('textbox', { name: 'Property name' });
		await rename.fill('Stage');
		await rename.press('Enter');
		await expect
			.poll(() => workspace.read('garden-plan.md'))
			.toBe(
				`---\ntitle: Garden plan\nStage: draft\ndue: 2026-12-09\nicon: 🍅\nPlanted: 2026-11-30\n---\n${body}`
			);
		await properties.getByRole('button', { name: 'due property' }).click();
		await page.getByRole('button', { name: 'Delete property' }).click();
		await expect
			.poll(() => workspace.read('garden-plan.md'))
			.toBe(`---\ntitle: Garden plan\nStage: draft\nicon: 🍅\nPlanted: 2026-11-30\n---\n${body}`);

		// Another page reuses the name with its type, suggested as it is typed
		await sidebar(page).getByRole('treeitem', { name: 'Welcome', exact: true }).click();
		await panel(page).getByRole('button', { name: 'Add a property' }).click();
		await page.getByRole('textbox', { name: 'New property name' }).fill('Pla');
		await page.getByRole('button', { name: 'Planted', exact: true }).click();
		await expect
			.poll(() => workspace.read('welcome.md'))
			.toMatch(/^---\ntitle: Welcome\nPlanted:\n---\n/);
		await expect(panel(page).locator('[data-property="Planted"]')).toContainText('Empty');
	});

	test("should leave a row's properties under its title", async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page
			.getByRole('row')
			.filter({ hasText: 'Piranesi' })
			.getByRole('button', { name: 'Open', exact: true })
			.click({ modifiers: ['Meta'] });
		await page.getByRole('tab', { name: 'Piranesi' }).click();
		await page.keyboard.press('Meta+Shift+i');

		await expect(panel(page).getByRole('region', { name: 'Info' })).toBeVisible();
		await expect(panel(page).getByRole('list', { name: 'Properties' })).toHaveCount(0);
		await expect(page.locator('.kioku-properties')).toBeVisible();
	});

	test('should tell when the page was made and changed, its words and path, and copy the path', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Garden plan');
		await page.keyboard.press('Meta+Shift+i');
		const info = panel(page).getByRole('region', { name: 'Info' });
		await expect(info.getByRole('group', { name: 'Created' })).toContainText('you');
		await expect(info.getByRole('group', { name: 'Edited' })).toContainText('you');
		await expect(info.getByRole('group', { name: 'Words' })).toContainText('4');

		await editor(page).click();
		await page.keyboard.press('End');
		await page.keyboard.type(' And basil.');
		await expect(info.getByRole('group', { name: 'Words' })).toContainText('6');
		await expect(info.getByRole('group', { name: 'Edited' })).toContainText('Not in a version yet');

		await info.getByRole('button', { name: 'Copy path' }).click();
		await expect(page.getByText('Copied path')).toBeVisible();
		// Only here now, no longer in the page's menu
		await page.getByRole('button', { name: 'Page actions' }).click();
		await expect(page.getByRole('menuitem', { name: 'Copy path' })).toHaveCount(0);
	});

	test('should keep a long path clear of its buttons, eliding it before the extension', async ({
		page,
		workspace
	}) => {
		const title = 'Selling a sailboat abroad and the paperwork that follows it everywhere';
		await workspace.write(`${title}.md`, 'Notes.\n');
		workspace.commit('Long');
		await openPage(page, workspace, title);
		await page.keyboard.press('Meta+Shift+i');
		const info = panel(page).getByRole('region', { name: 'Info' });
		// Polled, since the panel eases open and its row is narrower than its parts until it has
		await expect
			.poll(async () => {
				const shown = await info.getByLabel(`Path ${title}.md`).boundingBox();
				const copy = await info.getByRole('button', { name: 'Copy path' }).boundingBox();
				return (copy?.x ?? 0) - ((shown?.x ?? 0) + (shown?.width ?? 0));
			})
			.toBeGreaterThanOrEqual(0);
		await expect(info.getByLabel(`Path ${title}.md`)).toContainText('.md');
	});

	test('should list the pages linking here, without links that name another page', async ({
		page,
		workspace
	}) => {
		await fs.mkdir(path.join(workspace.root, 'Notes'));
		await workspace.write('Notes/Garden plan.md', 'Another plan with the same title.\n');
		await workspace.write('Seeds.md', 'Order for the [[Notes/Garden plan]].\n');
		workspace.commit('Seeds');
		await openPage(page, workspace, 'Welcome');
		await page.keyboard.press('Meta+Shift+i');
		const linked = panel(page).getByRole('region', { name: 'Linked from' });
		await expect(linked).toContainText('No pages link here');

		// A link written meanwhile shows once the file is saved
		await workspace.write('Diary.md', 'Read the [[Welcome]] page.\n');
		await expect(linked.getByRole('listitem', { name: 'Diary' })).toBeVisible();

		// Garden plan's own panel leaves out the link that names the other Garden plan
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true }).first().click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Garden plan');
		await expect(linked).toContainText('No pages link here');
	});

	test("should open from Edited on the page's history, the newest selected, and open an older version", async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes by the wall.\n'
		);
		workspace.commit('Move the tomatoes');
		await openPage(page, workspace, 'Garden plan');
		await page.getByRole('button', { name: /^Edited / }).click();

		const history = panel(page).getByRole('list', { name: 'Page history' });
		await expect(
			history.getByRole('button', { name: /^Edited · Move the tomatoes/ })
		).toHaveAttribute('aria-current', 'true');
		await expect(sidebarTab(page, 'Home')).toHaveAttribute('aria-selected', 'true');

		await history.getByRole('button', { name: /^Created · Create workspace/ }).click();
		await expect(page.getByRole('main').getByRole('toolbar', { name: 'Version' })).toBeVisible();
	});

	test('should show a version in place of the page, go back, and restore it', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes by the wall.\n'
		);
		workspace.commit('Move the tomatoes');
		await openPage(page, workspace, 'Garden plan');
		await page.keyboard.press('Meta+Shift+i');
		const history = panel(page).getByRole('list', { name: 'Page history' });
		const older = history.getByRole('button', { name: /^Created · Create workspace/ });
		const version = page.getByRole('main').getByRole('toolbar', { name: 'Version' });

		// The version shows in place of the page, with its changes, the panel open and no new tab, under the
		// floating bar at the page's foot
		await older.click();
		await expect(version).toContainText('You created');
		await expect(version.getByRole('button', { name: /Compared with/ })).toContainText(
			'Previous version'
		);
		const bar = await version.boundingBox();
		const viewport = page.viewportSize();
		expect((bar?.y ?? 0) + (bar?.height ?? 0)).toBeGreaterThan((viewport?.height ?? 0) - 80);
		await expect(page.getByRole('main').getByText('Tomatoes along the fence.')).toBeVisible();
		await expect(editor(page)).toBeHidden();
		await expect(older).toHaveAttribute('aria-current', 'true');
		await expect(windowTabs(page)).toHaveCount(1);
		await expect(sidebarTab(page, 'Home')).toHaveAttribute('aria-selected', 'true');

		// Escape, the current version or the bar's close goes back to the page
		await page.keyboard.press('Escape');
		await expect(version).toBeHidden();
		await expect(editor(page)).toContainText('Tomatoes by the wall.');
		await older.click();
		await history.getByRole('button', { name: /^Edited · Move the tomatoes/ }).click();
		await expect(version).toBeHidden();
		await older.click();
		await version.getByRole('button', { name: 'Back to the page' }).click();
		await expect(version).toBeHidden();

		// Restore writes it as your edit and shows the page again
		await older.click();
		await version.getByRole('button', { name: 'Restore version' }).click();
		await expect
			.poll(() => workspace.read('garden-plan.md'))
			.toBe('---\ntitle: Garden plan\n---\nTomatoes along the fence.\n');
		await expect(version).toBeHidden();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
	});

	test("should start a page's history where it was made from a template, and date an import by Notion's time", async ({
		page,
		workspace
	}) => {
		// A template with versions of its own, then a page made from it
		const template =
			'## Morning\n\n- [ ] Stretch\n- [ ] Plan the day\n\n## Evening\n\n- [ ] Review\n';
		await workspace.write('Templates/Routine.md', template);
		workspace.commit('Add routine template');
		await workspace.write('Templates/Routine.md', `${template}\nNotes\n`);
		workspace.commit('Edit routine template');
		await workspace.write('Routine day.md', `${template}\nNotes\n`);
		// An imported page, made in Notion long before the import's version
		await workspace.write('Old notes.md', '---\ncreated: 2024-08-26T10:00\n---\nFrom Notion.\n');
		workspace.commit('Add routine day');
		await openPage(page, workspace, 'Routine day');
		await page.keyboard.press('Meta+Shift+i');

		const history = panel(page).getByRole('list', { name: 'Page history' });
		await expect(history.getByRole('button', { name: /^Created · Add routine day/ })).toBeVisible();
		await expect(history.getByRole('button', { name: /routine template/ })).toHaveCount(0);

		await sidebar(page).getByRole('treeitem', { name: 'Old notes', exact: true }).click();
		const info = panel(page).getByRole('region', { name: 'Info' });
		await expect(info.getByRole('group', { name: 'Created' })).toContainText('26 Aug 2024');
		// `created:` is the page's own, not a property
		await expect(panel(page).getByText('created', { exact: true })).toHaveCount(0);
	});

	test('should stay open beside the side peek, which has a panel of its own', async ({
		page,
		workspace
	}) => {
		await page.setViewportSize({ width: 1600, height: 900 });
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes, see [[Welcome]].\n'
		);
		workspace.commit('Link');
		await openPage(page, workspace, 'Garden plan');
		const toggle = page.getByRole('button', { name: 'Page info' });
		await expect(toggle.locator('svg')).toHaveClass(/lucide-page-panel/);
		await toggle.click();
		await panel(page).getByRole('button', { name: 'Contents' }).click();

		// The peek opens beside the panel, which keeps its view
		await page.getByRole('link', { name: 'Welcome' }).click({ modifiers: ['Alt'] });
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek).toBeVisible();
		await expect(panel(page)).toContainText('No headings yet');

		// The peek's own Page info shows the peeked page's panel inside it, and ⇧⌘I in the peek closes it alone
		await peek.getByRole('button', { name: 'Page info' }).click();
		await expect(peekPanel(page).getByRole('region', { name: 'Info' })).toBeVisible();
		await expect(panel(page)).toContainText('No headings yet');
		await page.keyboard.press('Meta+Shift+i');
		await expect(peekPanel(page)).toBeHidden();
		await expect(peek).toBeVisible();
		await expect(panel(page)).toContainText('No headings yet');
	});

	test('should keep the side peek open where there is no room for both', async ({
		page,
		workspace
	}) => {
		await page.setViewportSize({ width: 1100, height: 800 });
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes, see [[Welcome]].\n'
		);
		workspace.commit('Link');
		await openPage(page, workspace, 'Garden plan');
		await page.getByRole('link', { name: 'Welcome' }).click({ modifiers: ['Alt'] });
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek).toBeVisible();

		// The page's info opens over its right edge, and the peek stays
		await page.getByRole('button', { name: 'Page info' }).first().click();
		await expect(panel(page).getByRole('region', { name: 'Info' })).toBeVisible();
		await expect(peek).toBeVisible();

		// The peeked page's info opens inside the peek, which stays too
		await peek.getByRole('button', { name: 'Page info' }).click();
		await expect(peekPanel(page).getByRole('region', { name: 'Info' })).toBeVisible();
		await expect(peek).toBeVisible();
		await expect(peekPanel(page).getByRole('region', { name: 'Info' })).toContainText('welcome.md');
	});

	test('should open over the page in a narrow window and close on Escape', async ({
		page,
		workspace
	}) => {
		await page.setViewportSize({ width: 760, height: 700 });
		await openPage(page, workspace, 'Garden plan');
		await page.keyboard.press('Meta+Shift+i');
		await expect(panel(page)).toBeVisible();
		await expect(panel(page)).toHaveCSS('position', 'absolute');
		await page.keyboard.press('Escape');
		await expect(panel(page)).toBeHidden();
	});
});

test.describe('page contents', () => {
	test('should list headings by level, follow typing and say when there are none', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'plans.md',
			'---\ntitle: Plans\n---\n# Year\n\n## Spring\n\n### Seeds\n\n## Summer\n'
		);
		workspace.commit('Plans');
		await openPage(page, workspace, 'Plans');
		await page.keyboard.press('Meta+Shift+i');
		await panel(page).getByRole('button', { name: 'Contents' }).click();
		const contents = panel(page).getByRole('list', { name: 'Contents' });
		await expect(contents.getByRole('listitem')).toHaveText(['Year', 'Spring', 'Seeds', 'Summer']);

		// Typed, before any save
		await editor(page).getByText('Summer').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('## Autumn');
		await expect(contents.getByRole('listitem')).toHaveText([
			'Year',
			'Spring',
			'Seeds',
			'Summer',
			'Autumn'
		]);

		await sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true }).click();
		await expect(panel(page)).toContainText('No headings yet');
	});

	test('should scroll to a heading, open its toggle, keep the caret and follow the scroll', async ({
		page,
		workspace
	}) => {
		const filler = Array.from({ length: 40 }, (_, i) => `Line ${i + 1}.`).join('\n\n');
		await workspace.write(
			'long.md',
			`---\ntitle: Long\n---\n# Start\n\n${filler}\n\n## Middle\n\n${filler}\n\n${toggle('More', '## Hidden')}\n\n${filler}\n`
		);
		workspace.commit('Long');
		await openPage(page, workspace, 'Long');
		await page.keyboard.press('Meta+Shift+i');
		await panel(page).getByRole('button', { name: 'Contents' }).click();
		const contents = panel(page).getByRole('list', { name: 'Contents' });
		await editor(page).getByText('Line 1.', { exact: true }).first().click();
		await page.keyboard.press('End');

		await contents.getByRole('button', { name: 'Middle' }).click();
		await expect(editor(page).getByText('Middle', { exact: true })).toBeInViewport();
		await expect(contents.getByRole('button', { name: 'Middle' })).toHaveAttribute(
			'aria-current',
			'true'
		);
		// The caret stays in the first line
		await page.keyboard.type('!');
		await expect.poll(() => workspace.read('long.md')).toContain('Line 1.!');

		await contents.getByRole('button', { name: 'Hidden' }).click();
		await expect(editor(page).getByText('Hidden', { exact: true })).toBeInViewport();

		// Scrolling by hand moves the selection
		await page.locator('[data-page-scroll]').evaluate((el) => el.scrollTo({ top: 0 }));
		await expect(contents.getByRole('button', { name: 'Start' })).toHaveAttribute(
			'aria-current',
			'true'
		);
	});
});
