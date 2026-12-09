import type { RowPage, RowQuery } from '../../../src/environment';
import {
	cell,
	expect,
	invoke,
	openDatabase,
	openRow,
	rowHandle,
	sidebar,
	test,
	type TWorkspace
} from '../test';

/** Rows of a playground database as the index returns them, on a fixed day inside the fixture's dates */
function query(
	workspace: TWorkspace,
	query: Partial<RowQuery> & { folder: string }
): Promise<RowPage> {
	const full: RowQuery = {
		filters: [],
		sorts: [],
		groupBy: null,
		limit: 100,
		this: null,
		today: '2026-10-14',
		...query
	};
	return invoke<RowPage>('query_rows', { rootPath: workspace.root, query: full });
}

function row(page: RowPage, title: string): Record<string, unknown> {
	const found = page.rows.find((r) => r.title === title);
	expect(found, title).toBeDefined();
	return found?.properties ?? {};
}

test.describe('relations', () => {
	test('should show rollups and relations in the table', async ({ page, playground }) => {
		// The Recent view shows weeks of the past 30 days, so the browser's day is inside the fixture
		await page.clock.setFixedTime(new Date('2026-10-14T12:00:00'));
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Weekly reviews' }).click();
		await expect(page.getByRole('heading', { name: 'Weekly reviews' })).toBeVisible();
		await expect(page.getByLabel('5 of 9 pages', { exact: true })).toBeVisible();
		// A row named by its week shows its title as its page does
		const week = page.getByRole('row').filter({ hasText: '2026-W40' });
		// The week starting September 28 links its month
		await expect(week).toContainText('2026-09');
		const weeks = await query(playground, { folder: 'weekly-reviews' });
		const steps = row(weeks, '2026-W40')['Average steps'] as number;
		await expect(week).toContainText(String(Math.round(steps * 100) / 100));
	});

	test('should show a row page’s created and edited times and rollups when it opens first, its file named apart from its title', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		await palette
			.getByRole('textbox', { name: 'Search pages or type a command' })
			.fill('Everything filled');
		await palette
			.getByRole('group', { name: 'Pages' })
			.getByRole('option', { name: /^Everything filled/ })
			.click();
		const properties = page.locator('.kioku-properties');
		await expect(properties.locator('[data-property="Related"]')).toContainText('Long text');
		// A page that exists was made and edited at some time, and its rollups read its two related rows
		await expect(properties.locator('[data-property="Created"]')).toHaveText(/\d/);
		await expect(properties.locator('[data-property="Edited"]')).toHaveText(/\d/);
		await expect(properties.locator('[data-property="Related count"]')).toHaveText('2');
		await expect(properties.locator('[data-property="Related names"]')).toContainText(
			'Date and time'
		);
	});

	test('should show the rows related to a page in its linked view, and link a row added there back to it in one ⌘Z step', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		// A recipe from the default template, whose view shows the ingredients that list it. Recipes stores the
		// relation, so on Ingredients the view filters by the reverse side, Recipes.
		await openDatabase(page, 'Recipes');
		await page.getByRole('button', { name: 'Table', exact: true }).click();
		await page.getByRole('textbox', { name: 'New page', exact: true }).fill('Shakshuka');
		await page.keyboard.press('Enter');
		const recipe = 'recipes/shakshuka.md';
		await expect.poll(() => playground.read(recipe).catch(() => '')).toContain('contains: $this');
		await openRow(page, 'Shakshuka');
		await page.getByRole('button', { name: 'Open as full page' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Shakshuka');
		const view = page.getByRole('region', { name: 'Ingredients · All ingredients' });
		// None of the 14 ingredients is in this recipe yet
		await expect(view.getByLabel('0 pages', { exact: true })).toHaveText('0 of 14');

		// The filter hides every ingredient, so the view offers New, as Notion's, which opens the new row in the peek
		await view.getByRole('button', { name: 'New', exact: true }).click();
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toBeFocused();
		await page.keyboard.type('Feta');
		await page.keyboard.press('Enter');
		await expect.poll(() => playground.exists('ingredients/feta.md')).toBe(true);
		await expect(view.getByRole('row').filter({ hasText: 'Feta' })).toBeVisible();
		await expect(view.getByLabel('1 page', { exact: true })).toHaveText('1 of 15');
		// The recipe holds the link, as it stores the relation, and the ingredient none
		await expect
			.poll(() => playground.read(recipe))
			.toContain('Ingredients:\n  - "[[ingredients/feta]]"');
		expect(await playground.read('ingredients/feta.md')).not.toContain('Recipes');

		// ⌘Z takes back the title typed, then the row and its link together, and ⌘⇧Z does them again
		await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.exists('ingredients/feta.md')).toBe(false);
		await expect.poll(() => playground.read(recipe)).toContain('[[ingredients/untitled]]');
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.exists('ingredients/untitled.md')).toBe(false);
		await expect.poll(() => playground.read(recipe)).not.toContain('Ingredients:');
		await expect(view.getByLabel('0 pages', { exact: true })).toHaveText('0 of 14');
		await page.keyboard.press('Meta+Shift+z');
		await expect.poll(() => playground.exists('ingredients/untitled.md')).toBe(true);
		await page.keyboard.press('Meta+Shift+z');
		await expect.poll(() => playground.exists('ingredients/feta.md')).toBe(true);
		await expect
			.poll(() => playground.read(recipe))
			.toContain('Ingredients:\n  - "[[ingredients/feta]]"');
		await expect(view.getByRole('row').filter({ hasText: 'Feta' })).toBeVisible();
	});

	test('should show related pages as chips, a click in a table opening the picker and ⌘-click the page, as Notion does', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Life Hub', exact: true }).click();
		// The pillar cards roll up their habits by name, as pages
		const health = page.getByRole('link', { name: 'Health' });
		await expect(health.getByRole('button', { name: 'Meditate' })).toBeVisible();
		await health.getByRole('button', { name: 'Workout' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Workout');

		// Matches Notion: in a table, a click on a relation's chip opens the picker, the table staying
		await sidebar(page).getByRole('treeitem', { name: 'Goal Outcomes' }).click();
		await page.getByRole('button', { name: 'Planning' }).click();
		const squat = page.getByRole('row').filter({ hasText: 'Squat 100 kg' });
		const chip = squat.locator('[data-slot="chip"]', { hasText: 'Health' });
		await chip.click();
		const open = page.getByRole('button', { name: 'Open Health' });
		await expect(open).toBeVisible();
		await expect(squat).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(open).toBeHidden();

		// ⌘-click opens the page in a tab behind, and the picker's Open in place
		await chip.click({ modifiers: ['Meta'] });
		await expect(page.getByRole('tab', { name: 'Health' })).toBeVisible();
		await expect(squat).toBeVisible();
		await chip.click();
		await page.getByRole('button', { name: 'Open Health' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Health');
	});

	test('should show only the rows a relation’s links name, a deleted row gone from both sides until its delete is undone, as Notion does', async ({
		page,
		playground
	}) => {
		// A link no row answers to, as a template's variable that Kioku doesn't fill leaves it
		const recipe = 'recipes/bean-tacos.md';
		const text = await playground.read(recipe);
		await playground.write(
			recipe,
			text.replace('  - "[[Onions]]"\n', '  - "[[Onions]]"\n  - "[[{{day:title}}]]"\n')
		);
		playground.commit();
		await playground.open(page);
		const chips = async (column: string) =>
			(await cell(page, 'Bean tacos', column)).locator('[data-slot="chip"]');

		// Matches Notion: a relation to nothing shows no chip
		await openDatabase(page, 'Recipes');
		// The view stays chosen when the database opens again
		await page.getByRole('button', { name: 'Table', exact: true }).click();
		await expect(await chips('Ingredients')).toHaveText(['Beans', 'Tortillas', 'Onions']);

		// Deleted, the row leaves the relation and its reverse side, the page's header and its rollups alike
		await openDatabase(page, 'Ingredients');
		await expect(await cell(page, 'Beans', 'Recipes')).toContainText('Bean tacos');
		await (await rowHandle(page, 'Beans')).click();
		await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
		await expect.poll(() => playground.exists('ingredients/beans.md')).toBe(false);
		// The handle selected the row, which leaves the selection with its delete, and the bar with it
		await expect(page.getByRole('toolbar', { name: 'Selected pages' })).toBeHidden();
		await openDatabase(page, 'Recipes');
		await expect(await chips('Ingredients')).toHaveText(['Tortillas', 'Onions']);
		await openRow(page, 'Bean tacos');
		const header = page
			.getByRole('complementary', { name: 'Side peek' })
			.locator('.kioku-properties');
		await expect(header.locator('[data-property="Ingredients"] [data-slot="chip"]')).toHaveText([
			'Tortillas',
			'Onions'
		]);
		await expect(header.locator('[data-property="Ingredient list"] [data-slot="chip"]')).toHaveText(
			['Tortillas', 'Onions']
		);
		// The recipe's file keeps its links, so the row shows again once its delete is undone
		expect(await playground.read(recipe)).toContain('[[Beans]]');
		await page.keyboard.press('Escape');

		await openDatabase(page, 'Ingredients');
		await page.getByRole('grid', { name: 'Pages' }).focus();
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.exists('ingredients/beans.md')).toBe(true);
		await expect(await cell(page, 'Beans', 'Recipes')).toContainText('Bean tacos');
		await openDatabase(page, 'Recipes');
		await expect(await chips('Ingredients')).toHaveText(['Beans', 'Tortillas', 'Onions']);
	});
});
