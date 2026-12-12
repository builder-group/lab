import type { Locator, Page } from '@playwright/test';
import {
	box,
	clickOnHover,
	editor,
	expect,
	linkedView,
	openDatabase,
	sidebar,
	slide,
	test,
	titled,
	type TWorkspace
} from '../test';

/** Opens a page, Shelf, holding `block`, a view of the reading list, and answers its view */
async function openShelf(page: Page, workspace: TWorkspace, block: string): Promise<Locator> {
	await workspace.write('shelf.md', titled('Shelf', block));
	workspace.commit();
	await workspace.open(page);
	await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
	return editor(page).getByRole('region', { name: /^Reading list · / });
}

const INLINE = '```kioku.view@1\ndatabase: reading-list\n```\n';

/** Adds a view from the + after the view's title, or after its tabs */
async function addView(page: Page, view: Locator, row: string): Promise<void> {
	await clickOnHover(view.locator('h3'), view.getByRole('button', { name: 'Add a view' }));
	await page.getByRole('menuitem', { name: row, exact: true }).click();
}

/** Picks a row of the shown view's menu, from its tab */
async function pick(page: Page, view: Locator, tab: string, row: string): Promise<void> {
	await view.getByRole('button', { name: tab, exact: true }).click();
	await page.getByRole('menuitem', { name: row, exact: true }).click();
}

test.describe('the views of a database in a page', () => {
	test('should add, rename, duplicate and delete the database’s views from an inline database, its block staying as written', async ({
		page,
		workspace
	}) => {
		const yaml = 'reading-list/database.yaml';
		const before = await workspace.read(yaml);
		await workspace.write(
			yaml,
			`${before.slice(0, before.indexOf('views:'))}views:\n  - name: Books\n    type: table\n`
		);
		const view = await openShelf(page, workspace, INLINE);

		// One view has no tab and a + after the title, under the pointer
		await expect(view.getByRole('button', { name: 'Books', exact: true })).toHaveCount(0);
		await expect(view.getByRole('img', { name: /^Linked view/ })).toHaveCount(0);
		await addView(page, view, 'Board');
		const name = view.getByRole('textbox', { name: 'View name' });
		await expect(name).toBeFocused();
		await expect(name).toHaveValue('Board');
		await page.keyboard.type('By status');
		await page.keyboard.press('Enter');
		await expect(view).toHaveAccessibleName('Reading list · By status');
		await expect.poll(() => workspace.read(yaml)).toContain('- name: By status\n    type: board\n');

		await pick(page, view, 'By status', 'Duplicate');
		await expect(view).toHaveAccessibleName('Reading list · By status copy');
		await pick(page, view, 'By status copy', 'Rename');
		await page.keyboard.type('Other');
		await page.keyboard.press('Enter');
		await expect(view).toHaveAccessibleName('Reading list · Other');
		await expect.poll(() => workspace.read(yaml)).toContain('- name: Other\n    type: board\n');
		// It has the database's sidebar and page too
		await pick(page, view, 'Other', 'Delete view');
		await expect.poll(() => workspace.read(yaml)).not.toContain('Other');
		await expect(view).toHaveAccessibleName('Reading list · By status');
		await pick(page, view, 'By status', 'Delete view');
		await expect(view).toHaveAccessibleName('Reading list · Books');
		await expect.poll(() => workspace.read(yaml)).not.toContain('By status');
		expect(await workspace.read('shelf.md')).toBe(titled('Shelf', INLINE));
	});

	test('should change the database’s view from an inline database, which ⌘Z takes back, its page staying as written', async ({
		page,
		workspace
	}) => {
		const yaml = 'reading-list/database.yaml';
		const before = await workspace.read(yaml);
		const view = await openShelf(page, workspace, INLINE);
		await clickOnHover(view, view.getByRole('button', { name: 'Filter', exact: true }));
		await page.getByRole('option', { name: 'Status' }).click();
		await page.getByRole('checkbox', { name: 'Done' }).click();
		await page.keyboard.press('Escape');
		await expect(view.getByLabel('1 of 3 pages')).toBeVisible();
		await expect
			.poll(() => workspace.read(yaml))
			.toContain('      - property: Status\n        is: Done\n');
		expect(await workspace.read('shelf.md')).toBe(titled('Shelf', INLINE));

		// The database's own page shows it too
		await view.getByRole('button', { name: 'Open Reading list' }).click();
		await expect(page.getByRole('button', { name: 'Status: Done' })).toBeVisible();
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		await expect(view.getByLabel('1 of 3 pages')).toBeVisible();

		await expect(async () => {
			await page.keyboard.press('Meta+z');
			await expect.poll(() => workspace.read(yaml), { timeout: 1000 }).toBe(before);
		}).toPass();
		await expect(view.getByLabel('3 pages')).toBeVisible();
	});

	test('should lock an inline database’s rows and views with its page, keeping its tabs and search, as Notion’s Lock page', async ({
		page,
		workspace
	}) => {
		await workspace.write('shelf.md', `---\ntitle: Shelf\nlocked: true\n---\n${INLINE}`);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		const view = editor(page).getByRole('region', { name: /^Reading list · / });
		await expect(view.getByRole('row', { name: /Piranesi/ })).toBeVisible();

		// The view's bar stays, without what changes the view or adds a row
		await expect(view.getByRole('button', { name: 'Search in view' })).toBeVisible();
		await expect(view.getByRole('button', { name: 'View settings' })).toBeHidden();
		await expect(view.getByRole('button', { name: /^New page in / })).toBeHidden();
		await expect(view.getByRole('button', { name: 'New page' })).toBeHidden();

		// A row's menu only opens and links, as everywhere nothing can change
		await view.getByRole('row', { name: /Piranesi/ }).click({ button: 'right' });
		const menu = page.getByRole('menu', { name: 'Row actions' });
		await expect(menu.getByRole('menuitem', { name: 'Copy link' })).toBeVisible();
		await expect(menu.getByRole('menuitem', { name: 'Move to Trash' })).toBeHidden();
	});

	test('should add, rename, duplicate and delete a linked view’s own views in its block alone', async ({
		page,
		workspace
	}) => {
		const yaml = await workspace.read('reading-list/database.yaml');
		const block = linkedView('Books', 'reading-list');
		const view = await openShelf(page, workspace, block);
		const covers = '  - name: Covers\n    database: reading-list\n    type: gallery\n';
		const written = (added: string): Promise<void> =>
			expect
				.poll(() => workspace.read('shelf.md'))
				.toBe(titled('Shelf', block.replace(/```\n$/, `${added}$&`)));

		await expect(
			view.getByRole('img', { name: 'Linked view of Reading list', exact: true })
		).toBeVisible();
		await expect(view.getByRole('button', { name: 'Books', exact: true })).toHaveCount(0);
		await addView(page, view, 'Gallery');
		await expect(view.getByRole('textbox', { name: 'View name' })).toBeFocused();
		// Slow enough for the block's file to be written and read again on the way
		await page.keyboard.type('Covers', { delay: 100 });
		await page.keyboard.press('Enter');
		await expect(view).toHaveAccessibleName('Reading list · Covers');
		await expect(view.getByRole('button', { name: 'Books', exact: true })).toBeVisible();
		await written(covers);

		await pick(page, view, 'Covers', 'Duplicate');
		await expect(view).toHaveAccessibleName('Reading list · Covers copy');
		await written(`${covers}${covers.replace('Covers', 'Covers copy')}`);
		await pick(page, view, 'Covers copy', 'Delete view');
		await expect(view).toHaveAccessibleName('Reading list · Covers');
		await pick(page, view, 'Covers', 'Delete view');
		await expect(view).toHaveAccessibleName('Reading list · Books');
		await written('');
		expect(await workspace.read('reading-list/database.yaml')).toBe(yaml);
	});

	test('should reorder a linked view’s views in its block by dragging their tabs', async ({
		page,
		workspace
	}) => {
		const yaml = await workspace.read('reading-list/database.yaml');
		const [first, last] = ['Books', 'Covers'].map(
			(name) => `  - name: ${name}\n    database: reading-list\n`
		);
		const block = (views: string): string => `\`\`\`kioku.view@1\nviews:\n${views}\`\`\`\n`;
		const view = await openShelf(page, workspace, block(`${first}${last}`));
		const tabs = view.locator('[data-view-tab]');
		await expect(tabs).toHaveText(['Books', 'Covers']);

		const left = await box(tabs.first());
		await slide(page, tabs.last(), { x: left.x + 4, y: left.y + left.height / 2 });
		await expect(tabs).toHaveText(['Covers', 'Books']);
		await expect(view).toHaveAccessibleName('Reading list · Books');
		await expect
			.poll(() => workspace.read('shelf.md'))
			.toBe(titled('Shelf', block(`${last}${first}`)));
		await page.keyboard.press('ControlOrMeta+z');
		await expect(tabs).toHaveText(['Books', 'Covers']);
		expect(await workspace.read('reading-list/database.yaml')).toBe(yaml);
	});

	test('should add a copy of one of its database’s views to a linked view, and a view of another database', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'errands/database.yaml',
			'title: Errands\nproperties: []\nviews:\n  - name: Open\n    type: list\n'
		);
		await workspace.write('errands/post.md', titled('Post a letter', ''));
		const view = await openShelf(page, workspace, linkedView('Books', 'reading-list'));
		const read = (): Promise<string> => workspace.read('shelf.md');

		await clickOnHover(view.locator('h3'), view.getByRole('button', { name: 'Add a view' }));
		await expect(page.getByText('Views on Reading list')).toBeVisible();
		await page.getByRole('menuitem', { name: 'Finished', exact: true }).click();
		await expect(view).toHaveAccessibleName('Reading list · Finished');
		await expect
			.poll(read)
			.toContain(
				'  - name: Finished\n    database: reading-list\n    filter:\n      - property: Status\n        is: Done\n'
			);

		// Notion's New view of the other one: a plain table, or a copy of one of its views
		await view.getByRole('button', { name: 'Add a view' }).click();
		await page.getByRole('menuitem', { name: 'View of another database…' }).click();
		await page
			.getByRole('dialog', { name: 'View of another database' })
			.getByRole('option', { name: 'Errands' })
			.click();
		const errands = editor(page).getByRole('region', { name: /^Errands · / });
		await expect(errands.getByText('Post a letter')).toBeVisible();
		await page
			.getByRole('dialog', { name: 'New view' })
			.getByRole('option', { name: 'Open' })
			.click();
		await expect(errands).toHaveAccessibleName('Errands · Open');
		await expect(errands.getByRole('textbox', { name: 'Database title' })).toHaveText('Errands');
		await expect.poll(read).toContain('  - name: Open\n    database: errands\n    type: list\n```');

		// New adds to the shown view's database
		await errands.getByRole('button', { name: 'New page in Errands' }).click();
		await page.keyboard.type('Buy stamps');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('errands/buy-stamps.md')).toBe(true);
	});

	test('should show the view picked last on the database’s page in its inline block, and say what a block misses', async ({
		page,
		workspace
	}) => {
		const mixed = '```kioku.view@1\ndatabase: errands\nviews:\n  - name: Books\n```\n';
		const view = await openShelf(page, workspace, `${INLINE}\n${mixed}`);
		const missing = editor(page).getByRole('region', { name: 'View block' });
		await expect(missing).toContainText("This view doesn't name its database");
		await expect(view).toHaveAccessibleName('Reading list · All books');

		await openDatabase(page, 'Reading list');
		await page.getByRole('button', { name: 'Finished' }).click();
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		await expect(view).toHaveAccessibleName('Reading list · Finished');

		// A database picked for it is the view's
		await missing.getByRole('option', { name: 'Reading list' }).click();
		await expect(editor(page).getByRole('region', { name: 'Reading list · Books' })).toContainText(
			"its own `database:` isn't used"
		);
		await expect
			.poll(() => workspace.read('shelf.md'))
			.toContain('  - name: Books\n    database: reading-list\n');
	});
});
