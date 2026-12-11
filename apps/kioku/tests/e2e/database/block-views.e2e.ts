import type { Locator, Page } from '@playwright/test';
import { clickOnHover, editor, expect, sidebar, test, type TWorkspace } from '../test';

/** Opens a page, Shelf, holding `block`, a view of the reading list, and answers its view */
async function openShelf(page: Page, workspace: TWorkspace, block: string): Promise<Locator> {
	await workspace.write('shelf.md', `---\ntitle: Shelf\n---\n\`\`\`kioku.view@1\n${block}\n\`\`\`\n`);
	workspace.commit();
	await workspace.open(page);
	await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
	return editor(page).getByRole('region', { name: /^Reading list · / });
}

/** Adds a view of a layout from the + after the view's title, or after its tabs */
async function addView(page: Page, view: Locator, layout: string): Promise<void> {
	await clickOnHover(view.locator('h3'), view.getByRole('button', { name: 'Add a view' }));
	await page.getByRole('menuitem', { name: layout, exact: true }).click();
}

/** Picks a row of the shown view's menu, from its tab */
async function pick(page: Page, view: Locator, tab: string, row: string): Promise<void> {
	await view.getByRole('button', { name: tab, exact: true }).click();
	await page.getByRole('menuitem', { name: row, exact: true }).click();
}

test.describe('the views of a database in a page', () => {
	test('should add, rename, duplicate and delete the database’s saved views from a block that is the database', async ({
		page,
		workspace
	}) => {
		const yaml = 'reading-list/database.yaml';
		const before = await workspace.read(yaml);
		await workspace.write(
			yaml,
			`${before.slice(0, before.indexOf('views:'))}views:\n  - name: Books\n    type: table\n`
		);
		const view = await openShelf(page, workspace, 'database: reading-list');

		// One view has no tab and a + after the title, under the pointer
		await expect(view.getByRole('button', { name: 'Books', exact: true })).toHaveCount(0);
		await expect(view.getByRole('img', { name: 'Linked view' })).toHaveCount(0);
		await addView(page, view, 'Board');
		const name = view.getByRole('textbox', { name: 'View name' });
		await expect(name).toBeFocused();
		await expect(name).toHaveValue('Board');
		await page.keyboard.type('By status');
		await page.keyboard.press('Enter');
		await expect(view).toHaveAccessibleName('Reading list · By status');
		await expect.poll(() => workspace.read(yaml)).toContain('- name: By status\n    type: board\n');
		await expect.poll(() => workspace.read('shelf.md')).toContain('view: By status\n```');

		await pick(page, view, 'By status', 'Duplicate');
		await expect(view).toHaveAccessibleName('Reading list · By status copy');
		await pick(page, view, 'By status copy', 'Rename');
		await page.keyboard.type('Other');
		await page.keyboard.press('Enter');
		await expect(view).toHaveAccessibleName('Reading list · Other');
		await expect.poll(() => workspace.read(yaml)).toContain('- name: Other\n    type: board\n');
		await expect.poll(() => workspace.read('shelf.md')).toContain('view: Other\n```');
		// It has the database's sidebar and page too
		await pick(page, view, 'Other', 'Delete view');
		await expect.poll(() => workspace.read(yaml)).not.toContain('Other');
		await expect(view).toHaveAccessibleName('Reading list · By status');
		await pick(page, view, 'By status', 'Delete view');
		await expect(view).toHaveAccessibleName('Reading list · Books');
		await expect.poll(() => workspace.read(yaml)).not.toContain('By status');
		expect(await workspace.read('shelf.md')).toContain(
			'```kioku.view@1\ndatabase: reading-list\n```'
		);
	});

	test('should add, rename, duplicate and delete a linked view’s own views in its block alone', async ({
		page,
		workspace
	}) => {
		const yaml = await workspace.read('reading-list/database.yaml');
		const block = 'database: reading-list\ntabs:\n  - name: Books';
		const view = await openShelf(page, workspace, block);
		const written = (text: string): Promise<void> =>
			expect.poll(() => workspace.read('shelf.md')).toContain(`\`\`\`kioku.view@1\n${text}\n\`\`\``);

		await expect(view.getByRole('img', { name: 'Linked view' })).toBeVisible();
		await expect(view.getByRole('button', { name: 'Books', exact: true })).toHaveCount(0);
		await addView(page, view, 'Gallery');
		await expect(view.getByRole('textbox', { name: 'View name' })).toBeFocused();
		await page.keyboard.type('Covers');
		await page.keyboard.press('Enter');
		await expect(view).toHaveAccessibleName('Reading list · Covers');
		await expect(view.getByRole('button', { name: 'Books', exact: true })).toBeVisible();
		await written(`${block}\n  - name: Covers\n    type: gallery`);

		await pick(page, view, 'Covers', 'Duplicate');
		await expect(view).toHaveAccessibleName('Reading list · Covers copy');
		await written(
			`${block}\n  - name: Covers\n    type: gallery\n  - name: Covers copy\n    type: gallery`
		);
		await pick(page, view, 'Covers copy', 'Delete view');
		await expect(view).toHaveAccessibleName('Reading list · Covers');
		await pick(page, view, 'Covers', 'Delete view');
		await expect(view).toHaveAccessibleName('Reading list · Books');
		await written(block);
		expect(await workspace.read('reading-list/database.yaml')).toBe(yaml);
	});
});
