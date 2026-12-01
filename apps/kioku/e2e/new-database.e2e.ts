import { editor, expect, sidebar, test } from './test';

test.describe('new databases', () => {
	test('should make a database in the page from /database, named as typed, and show it there @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await editor(page).getByText('The pantry still has one jar of marmalade.').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/database');
		await page.keyboard.press('Enter');

		// Notion's panel: a new database, in the page or as a page, or a link to one there is
		const picker = page.getByRole('region', { name: 'Linked view of database' });
		await expect(picker.getByRole('option', { name: 'New database' })).toBeVisible();
		await page.keyboard.type('Pantry');
		await page.keyboard.press('Enter');

		await expect.poll(() => workspace.exists('Welcome/Pantry/database.yaml')).toBe(true);
		expect(await workspace.read('Welcome/Pantry/database.yaml')).toBe(
			'$kioku: database@1\nviews:\n  - name: Table\n    type: table\n'
		);
		await expect(page.getByRole('region', { name: /^Pantry · / })).toBeVisible();
		await expect
			.poll(() => workspace.read('welcome.md'))
			.toContain('```kioku-view@1\ndatabase: Welcome/Pantry\n```');
	});

	test('should name a database made in the page in its title, with its + and no tab repeating its view, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await editor(page).getByText('The pantry still has one jar of marmalade.').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/database');
		await page.keyboard.press('Enter');
		const picker = page.getByRole('region', { name: 'Linked view of database' });
		await expect(picker.getByRole('option', { name: 'New database' })).toBeVisible();
		await page.keyboard.press('Enter');

		// The title takes the caret, and naming it renames the database the block shows. Named as soon as the caret is
		// there, as a quick typist does, before the page's save of the new block: the page still links the database
		await page.waitForFunction(
			() => document.activeElement?.getAttribute('aria-label') === 'Database title',
			undefined,
			{ polling: 'raf' }
		);
		await page.keyboard.type('Trips');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('Welcome/Trips/database.yaml')).toBe(true);
		await expect.poll(() => workspace.exists('Welcome/Untitled')).toBe(false);
		await expect
			.poll(() => workspace.read('welcome.md'))
			.toContain('```kioku-view@1\ndatabase: Welcome/Trips\n```');

		const view = page.getByRole('region', { name: 'Trips · Table' });
		await expect(view.getByRole('button', { name: 'Add a property' })).toBeVisible();
		await expect(view.getByRole('button', { name: 'All', exact: true })).toHaveCount(0);
	});

	test('should keep a column width dragged in a database view in the page, in its block', async ({
		page,
		workspace
	}) => {
		await workspace.write('Shelf.md', 'Books\n\n```kioku-view\ndatabase: Reading list\n```\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		const edge = editor(page).getByRole('separator', { name: 'Resize Author' });
		const width = Number(await edge.getAttribute('aria-valuenow'));
		const at = await edge.boundingBox();
		if (at == null) {
			throw new Error('The column edge is not on screen');
		}
		await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
		await page.mouse.down();
		await page.mouse.move(at.x + at.width / 2 + 60, at.y + at.height / 2, { steps: 5 });
		await page.mouse.up();
		await expect
			.poll(() => workspace.read('Shelf.md'))
			.toContain(`widths:\n  Author: ${String(width + 60)}\n`);
		await expect(edge).toHaveAttribute('aria-valuenow', String(width + 60));
	});

	test('should make a full-page database from /database as a link line, its title taking the keys', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await editor(page).getByText('The pantry still has one jar of marmalade.').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/database full');
		await page.keyboard.press('Enter');

		const title = page.getByRole('textbox', { name: 'Database title' });
		await expect(title).toBeFocused();
		await expect(title).toHaveAttribute('placeholder', 'New database');
		await page.keyboard.type('Trips');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('Welcome/Trips/database.yaml')).toBe(true);
		await expect.poll(() => workspace.exists('Welcome/Untitled')).toBe(false);
		await expect(page.getByRole('heading', { name: 'Trips' })).toBeVisible();
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeVisible();
		// The page links it on a line of its own, as /page links a subpage, and the link follows the title
		await expect.poll(() => workspace.read('welcome.md')).toContain('\n\n[[Welcome/Trips]]\n');
	});

	test('should open a full-page database made in a database’s row, which the sidebar doesn’t list', async ({
		page,
		workspace
	}) => {
		await workspace.write('reading-list/piranesi.md', '---\ntitle: Piranesi\nStatus: Done\n---\nNotes\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page.getByRole('grid', { name: 'Pages' }).getByText('Piranesi').click();
		await page.getByRole('button', { name: 'Open as full page' }).click();
		await editor(page).getByText('Notes').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/database full');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('textbox', { name: 'Database title' })).toBeFocused();
		await page.keyboard.type('Quotes');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.exists('Reading list/Piranesi/Quotes/database.yaml'))
			.toBe(true);
		await expect(page.getByRole('heading', { name: 'Quotes' })).toBeVisible();
	});

	test('should make a database from ⌘K and from a sidebar row’s menu', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		await palette
			.getByRole('textbox', { name: 'Search pages or type a command' })
			.fill('New database');
		await palette.getByRole('button', { name: /^New database/ }).click();
		const title = page.getByRole('textbox', { name: 'Database title' });
		await expect(title).toBeFocused();
		await page.keyboard.type('Inbox');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('Inbox/database.yaml')).toBe(true);

		// Inside a page, in its folder of subpages
		const item = sidebar(page).getByRole('treeitem', { name: 'Garden plan' });
		await item.hover();
		await item.getByRole('button', { name: 'More' }).click();
		await page.getByRole('menuitem', { name: 'New database inside' }).click();
		await expect(title).toBeFocused();
		await expect.poll(() => workspace.exists('Garden plan/Untitled/database.yaml')).toBe(true);
		await page.keyboard.type('Beds');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('Garden plan/Beds/database.yaml')).toBe(true);
	});
});
