import type { Locator, Page } from '@playwright/test';
import { expect, settled, sidebar, test } from './test';

async function openDatabase(page: Page, name: string): Promise<void> {
	await sidebar(page).getByRole('treeitem', { name, exact: true }).click();
	await expect(page.getByRole('heading', { name })).toBeVisible();
}

/** The table cell of a row's property, found by the column's header */
async function cell(page: Page, title: string, column: string): Promise<Locator> {
	await expect(page.getByRole('columnheader', { name: column })).toBeVisible();
	const headers = (await page.getByRole('columnheader').allInnerTexts()).map((t) => t.trim());
	return page
		.getByRole('row')
		.filter({ hasText: title })
		.locator('td')
		.nth(headers.indexOf(column));
}

test.describe('undo in databases', () => {
	test('should undo and redo a cell edit and a property rename with ⌘Z and ⌘⇧Z @smoke', async ({
		page,
		playground
	}) => {
		const ada = 'people/ada-example.md';
		await playground.open(page);
		await openDatabase(page, 'People');

		await (await cell(page, 'Ada Example', 'Organization')).click();
		await page.keyboard.type('Zeta');
		await page.keyboard.press('Enter');
		await expect.poll(() => playground.read(ada)).toContain('Organization: Zeta');
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.read(ada)).toContain('Organization: Example Labs');
		await page.keyboard.press('Meta+Shift+z');
		await expect.poll(() => playground.read(ada)).toContain('Organization: Zeta');
		await expect(await cell(page, 'Ada Example', 'Organization')).toHaveText('Zeta');

		// A property's rename across the rows and database.yaml is one step
		await page.getByRole('columnheader', { name: 'Organization' }).getByRole('button').click();
		await page.getByRole('textbox', { name: 'Property name', exact: true }).fill('Company');
		await page.keyboard.press('Enter');
		await page.keyboard.press('Escape');
		await expect.poll(() => playground.read(ada)).toContain('Company: Zeta');
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.read(ada)).toContain('Organization: Zeta');
		await expect
			.poll(() => playground.read('people/database.yaml'))
			.toContain('- name: Organization\n');
		await expect(page.getByRole('columnheader', { name: 'Organization' })).toBeVisible();
		// Then the cell edit before it
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.read(ada)).toContain('Organization: Example Labs');
	});

	test('should put a property that was there without a value back empty on ⌘Z, not take it out', async ({
		page,
		playground
	}) => {
		const ada = 'people/ada-example.md';
		const text = (await playground.read(ada)).replace(
			'Organization: Example Labs',
			'Organization:'
		);
		await playground.write(ada, text);
		playground.commit();
		await playground.open(page);
		await openDatabase(page, 'People');

		await (await cell(page, 'Ada Example', 'Organization')).click();
		await page.keyboard.type('Zeta');
		await page.keyboard.press('Enter');
		await expect.poll(() => playground.read(ada)).toContain('Organization: Zeta');
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.read(ada)).toBe(text);
	});

	test('should undo a card moved to another column, then the view that was added', async ({
		page,
		playground
	}) => {
		const schema = await playground.read('projects/database.yaml');
		await playground.open(page);
		await openDatabase(page, 'Projects');
		await page.getByRole('button', { name: 'Add a view' }).click();
		await page.getByRole('menuitem', { name: 'Board' }).click();
		await page.getByRole('textbox', { name: 'View name' }).press('Enter');
		await expect.poll(() => playground.read('projects/database.yaml')).toContain('type: board');

		const card = page.getByRole('link', { name: 'Balcony garden' });
		const backlog = page.getByRole('listitem', { name: 'Backlog', exact: true });
		const from = await card.boundingBox();
		const to = await backlog.boundingBox();
		if (from == null || to == null) {
			throw new Error('The card or its column is not on screen');
		}
		await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
		await page.mouse.down();
		await page.mouse.move(from.x + from.width / 2 + 8, from.y + from.height / 2 + 8, { steps: 2 });
		await page.mouse.move(to.x + to.width / 2, to.y + to.height - 6, { steps: 8 });
		await page.mouse.up();
		await expect
			.poll(() => playground.read('projects/balcony-garden.md'))
			.toContain('Stage: Backlog');
		// The card's value and the column's order it wrote a moment later go back together
		await expect.poll(() => playground.read('projects/database.yaml')).toContain('order:');

		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.read('projects/balcony-garden.md')).toContain('Stage: Idea');
		await expect.poll(() => playground.read('projects/database.yaml')).not.toContain('order:');
		await expect(
			page.getByRole('listitem', { name: 'Idea', exact: true }).getByRole('link', {
				name: 'Balcony garden'
			})
		).toBeVisible();

		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.read('projects/database.yaml')).toBe(schema);
	});

	test('should leave ⌘Z to the page editor while its text has the keys', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		await (await cell(page, 'Ada Example', 'Organization')).click();
		await page.keyboard.type('Zeta');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => playground.read('people/ada-example.md'))
			.toContain('Organization: Zeta');

		await page.getByRole('textbox', { name: 'Database title' }).click();
		await page.keyboard.press('End');
		await page.keyboard.type('!');
		await page.keyboard.press('Meta+z');
		await expect(page.getByRole('textbox', { name: 'Database title' })).toHaveValue('People');
		expect(await playground.read('people/ada-example.md')).toContain('Organization: Zeta');
	});

	test('should leave a cell edit alone on ⌘Z while another page shows, and undo it once its database shows again, as Notion does', async ({
		page,
		playground
	}) => {
		const ada = 'people/ada-example.md';
		await playground.open(page);
		await openDatabase(page, 'People');
		await (await cell(page, 'Ada Example', 'Organization')).click();
		await page.keyboard.type('Zeta');
		await page.keyboard.press('Enter');
		await expect.poll(() => playground.read(ada)).toContain('Organization: Zeta');

		// On another page ⌘Z has nothing on screen to take back
		await sidebar(page).getByRole('treeitem', { name: 'Life Hub', exact: true }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Life Hub');
		await page.keyboard.press('Meta+z');
		await settled(page);
		expect(await playground.read(ada)).toContain('Organization: Zeta');

		// Back on the database, it takes the edit back
		await openDatabase(page, 'People');
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.read(ada)).toContain('Organization: Example Labs');
	});

	test('should take a deleted template back with its settings as one step, from ⌘Z or its toast, never twice', async ({
		page,
		playground
	}) => {
		const template = 'recipes/_templates/new-recipe.md';
		const schema = await playground.read('recipes/database.yaml');
		await playground.open(page);
		await openDatabase(page, 'Recipes');
		const deleteTemplate = async (): Promise<void> => {
			await page.getByRole('button', { name: 'Choose a template' }).click();
			await page.getByRole('menu').getByRole('menuitem', { name: 'More for New recipe' }).click();
			await page.getByRole('menuitem', { name: 'Delete' }).click();
			await expect.poll(() => playground.exists(template)).toBe(false);
			await expect
				.poll(() => playground.read('recipes/database.yaml'))
				.not.toContain('default: new-recipe');
		};

		// The template and its place as the default come back together, and the toast goes with the step
		const toast = page.getByRole('dialog').filter({ hasText: 'Deleted “New recipe”' });
		await deleteTemplate();
		await expect(toast).toBeVisible();
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.exists(template)).toBe(true);
		await expect.poll(() => playground.read('recipes/database.yaml')).toBe(schema);
		await expect(toast).toBeHidden();

		// The toast's Undo takes the same step back, so ⌘Z after it finds nothing of the delete left
		await deleteTemplate();
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => playground.exists(template)).toBe(true);
		await expect.poll(() => playground.read('recipes/database.yaml')).toBe(schema);
		await page.keyboard.press('Meta+z');
		await settled(page);
		await expect(page.getByRole('dialog').filter({ hasText: /Couldn.t/ })).toHaveCount(0);
		expect(await playground.exists(template)).toBe(true);
		expect(await playground.read('recipes/database.yaml')).toBe(schema);
	});
});
