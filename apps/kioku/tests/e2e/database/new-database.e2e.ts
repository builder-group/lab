import type { Locator } from '@playwright/test';
import {
	box,
	clickOnHover,
	editor,
	expect,
	holdCalls,
	linkedView,
	noteTints,
	openPage,
	openRow,
	sidebar,
	test
} from '../test';

test.describe('new databases', () => {
	test('should make a database in the page from /database at once, named in its title, and show it there @smoke', async ({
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

		// Matches Notion: Database - Inline puts an empty database in at once, its title taking the caret, with no
		// panel to pick from
		await expect(page.getByRole('textbox', { name: 'Database title' })).toBeFocused();
		await expect(page.getByRole('region', { name: 'View block' })).toHaveCount(0);
		await page.keyboard.type('Pantry');
		await page.keyboard.press('Enter');

		// Its folder is named for the title, which its file keeps, and the view names it by its folder
		await expect.poll(() => workspace.exists('welcome/pantry/database.yaml')).toBe(true);
		expect(await workspace.read('welcome/pantry/database.yaml')).toBe(
			'title: Pantry\nviews:\n  - name: Table\n    type: table\n'
		);
		await expect(page.getByRole('region', { name: /^Pantry · / })).toBeVisible();
		await expect
			.poll(() => workspace.read('welcome.md'))
			.toContain('```kioku.view@1\ndatabase: welcome/pantry\n```');
	});

	test('should show a database made from /database with its table as its block is placed, read while the block was on its way', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await editor(page).getByText('The pantry still has one jar of marmalade.').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/database');
		// The block's YAML is slow to come; what the block shows is read meanwhile, its first rows last
		const placeBlock = await holdCalls(page, 'with_view_block');
		const rowsRead = page.waitForResponse(
			(response) =>
				response.url().endsWith('/invoke/query_rows') &&
				/^welcome\//.test(String(response.request().postDataJSON()?.query?.folder))
		);
		await page.keyboard.press('Enter');
		await rowsRead;

		// The block's own reads wait, so it shows from what was read ahead, its title taking the caret
		const releaseViews = await holdCalls(page, 'view_queries');
		const releaseRows = await holdCalls(page, 'query_rows');
		placeBlock();
		await expect(page.getByRole('textbox', { name: 'Database title' })).toBeFocused();
		await expect(editor(page).getByRole('grid', { name: 'Pages' })).toBeVisible();
		releaseViews();
		releaseRows();
		await page.keyboard.type('Pantry');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('region', { name: /^Pantry · / })).toBeVisible();
	});

	test('should offer a new empty database, then the databases there are, in a linked view, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		const text = editor(page).getByText('The pantry still has one jar of marmalade.');
		const linkedViewHere = async (): Promise<void> => {
			await text.click();
			await page.keyboard.press('End');
			await page.keyboard.press('Enter');
			await page.keyboard.type('/linked');
			await expect(page.getByRole('option').first()).toContainText('Linked view of database');
			await page.keyboard.press('Enter');
		};

		// Notion's Linked view of data source: a new empty one first, then the databases there are, and those that
		// match what is typed before a new one named for it
		await linkedViewHere();
		const picker = page.getByRole('region', { name: 'View block' });
		const options = picker.getByRole('option');
		await expect(picker).toContainText('Linked view of database');
		await expect(options.first()).toHaveAccessibleName('New empty database');
		await expect(picker.getByText('Existing databases')).toBeVisible();
		await page.keyboard.type('read');
		await expect(options).toHaveText(['Reading list', 'New database “read”']);
		await picker.getByRole('button', { name: 'Delete' }).click();
		await expect(picker).toHaveCount(0);

		// A pick links that one
		await linkedViewHere();
		await page.keyboard.type('reading');
		await page.keyboard.press('Enter');
		const view = page.getByRole('region', { name: /^Reading list · / });
		await expect(view).toHaveAccessibleName('Reading list · Table');
		await expect
			.poll(() => workspace.read('welcome.md'))
			.toContain(linkedView('Table', 'reading-list'));
		// Its one view is the block's own, so no tab names it, and the ↗ says it is linked
		await expect(view.getByRole('img', { name: 'Linked view of Reading list' })).toBeVisible();
		await expect(view.getByRole('button', { name: 'All', exact: true })).toHaveCount(0);

		// Notion's New view: a plain table, or a copy of one of the database's views
		const views = page.getByRole('dialog', { name: 'New view' });
		await expect(views.getByText('Views on Reading list')).toBeVisible();
		await expect(views.getByRole('option', { name: 'New table view' })).toHaveAttribute(
			'data-highlighted'
		);
		await page.keyboard.type('fin');
		await page.keyboard.press('Enter');
		await expect(views).toBeHidden();
		await expect(view).toHaveAccessibleName('Reading list · Finished');
		await expect
			.poll(() => workspace.read('welcome.md'))
			.toContain(
				linkedView('Finished', 'reading-list', 'filter:', '  - property: Status', '    is: Done')
			);
	});

	test('should make a linked view a database of its own from its New empty database, its title taking the caret', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await editor(page).getByText('The pantry still has one jar of marmalade.').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/linked');
		await page.keyboard.press('Enter');
		await page
			.getByRole('region', { name: 'View block' })
			.getByRole('option', { name: 'New empty database' })
			.click();
		await expect(page.getByRole('textbox', { name: 'Database title' })).toBeFocused();
		await page.keyboard.type('Larder');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('welcome.md'))
			.toContain('```kioku.view@1\ndatabase: welcome/larder\n```');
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

		// The title takes the caret, and naming it renames the database the block shows. Named as soon as the caret is
		// there, as a quick typist does, before the page's save of the new block: the page still links the database
		await page.waitForFunction(
			() => document.activeElement?.getAttribute('aria-label') === 'Database title',
			undefined,
			{ polling: 'raf' }
		);
		const tinted = await noteTints(page);
		await page.keyboard.type('Trips');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('welcome/trips/database.yaml')).toBe(true);
		await expect.poll(() => workspace.exists('welcome/untitled')).toBe(false);
		await expect
			.poll(() => workspace.read('welcome.md'))
			.toContain('```kioku.view@1\ndatabase: welcome/trips\n```');
		// The title lands just after the link that names the database's folder
		await expect
			.poll(() => workspace.read('welcome/trips/database.yaml'))
			.toContain('title: Trips\n');
		// The person's own change, so the block isn't tinted as one from outside; alone in the page, it needs no order
		expect(await tinted()).toEqual([]);
		expect(await workspace.read('welcome.md')).not.toContain('order:');

		const view = page.getByRole('region', { name: 'Trips · Table' });
		await expect(view.getByRole('button', { name: 'Add a property' })).toBeVisible();
		await expect(view.getByRole('button', { name: 'All', exact: true })).toHaveCount(0);
		// Without an icon it shows none, its name starting at the text's edge, as Notion's does
		await expect(view.locator('h3').locator('..').locator('.icon-glyph')).toHaveCount(0);
		// With one view, no tab names it, and its toolbar sits on the title's row, as Notion's does
		await expect(view.getByRole('button', { name: /^Table/ })).toHaveCount(0);
		await view.hover();
		const middle = async (locator: Locator): Promise<number> => {
			const { y, height } = await box(locator);
			return Math.round(y + height / 2);
		};
		await expect
			.poll(async () =>
				Math.abs(
					(await middle(view.getByRole('button', { name: 'View settings' }))) -
						(await middle(view.getByRole('textbox', { name: 'Database title' })))
				)
			)
			.toBeLessThanOrEqual(2);
	});

	test('should show a database made in the page at once, and keep showing it as its name renames it, with nothing else in between', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await editor(page).getByText('The pantry still has one jar of marmalade.').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		// Anything the page shows for a moment in the database's place: a loading line, of the block or its rows, or
		// the panel that says no database is named
		await page.evaluate(() => {
			const text = document.querySelector('[aria-label="Page text"]');
			const seen = new Set<string>();
			document.documentElement.dataset['between'] = '';
			new MutationObserver(() => {
				const shows = [
					...(text?.querySelectorAll(
						'.animate-pulse, [aria-busy="true"], [aria-label="View block"]'
					) ?? [])
				];
				for (const element of shows) {
					seen.add(element.textContent ?? '');
				}
				document.documentElement.dataset['between'] = [...seen].join(' | ');
			}).observe(document.body, {
				subtree: true,
				childList: true,
				characterData: true,
				attributes: true
			});
		});
		const between = (): Promise<string | null> => page.locator('html').getAttribute('data-between');
		await page.keyboard.type('/database');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('textbox', { name: 'Database title' })).toBeFocused();
		await expect(page.getByRole('region', { name: 'New page · Table' })).toBeVisible();
		expect(await between()).toBe('');

		await page.keyboard.type('Trips');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('welcome.md'))
			.toContain('```kioku.view@1\ndatabase: welcome/trips\n```');
		await expect(page.getByRole('region', { name: 'Trips · Table' })).toBeVisible();
		expect(await between()).toBe('');
	});

	test('should take the caret in an unnamed database’s title in the page from a click on its gray name', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		const text = editor(page).getByText('The pantry still has one jar of marmalade.');
		await text.click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/database');
		await page.keyboard.press('Enter');
		const title = page.getByRole('textbox', { name: 'Database title' });
		await expect(title).toBeFocused();
		await text.click();
		await expect(title).not.toBeFocused();

		await title.click();
		await page.keyboard.type('Trips');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('welcome.md'))
			.toContain('```kioku.view@1\ndatabase: welcome/trips\n```');
	});

	test('should keep a column width dragged in a database view in the page, in its block', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Shelf', `Books\n\n${linkedView('Wide', 'reading-list')}`);
		const edge = editor(page).getByRole('separator', { name: 'Resize Author' });
		const width = Number(await edge.getAttribute('aria-valuenow'));
		const at = await box(edge);
		await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
		await page.mouse.down();
		await page.mouse.move(at.x + at.width / 2 + 60, at.y + at.height / 2, { steps: 5 });
		await page.mouse.up();
		await expect
			.poll(() => workspace.read('Shelf.md'))
			.toContain(`    widths:\n      Author: ${String(width + 60)}\n`);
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
		await expect(title).toHaveAttribute('data-placeholder', 'New database');
		await page.keyboard.type('Trips');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('welcome/trips/database.yaml')).toBe(true);
		await expect.poll(() => workspace.exists('welcome/untitled')).toBe(false);
		await expect(page.getByRole('heading', { name: 'Trips' })).toBeVisible();
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeVisible();
		// The page links it on a line of its own by its full path, as /page links a subpage, and the link follows the
		// title
		await expect.poll(() => workspace.read('welcome.md')).toContain('\n\n[[welcome/trips]]\n');
	});

	test('should open a full-page database made in a database’s row, which the sidebar doesn’t list', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'reading-list/piranesi.md',
			'---\ntitle: Piranesi\nStatus: Done\n---\nNotes\n'
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');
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
			.poll(() => workspace.exists('reading-list/piranesi/quotes/database.yaml'))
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
		await palette.getByRole('option', { name: /^New database/ }).click();
		const title = page.getByRole('textbox', { name: 'Database title' });
		await expect(title).toBeFocused();
		await page.keyboard.type('Inbox');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('inbox/database.yaml')).toBe(true);

		// Inside a page, in its folder of subpages
		const item = sidebar(page).getByRole('treeitem', { name: 'Garden plan' });
		await clickOnHover(item, item.getByRole('button', { name: 'More' }));
		await page.getByRole('menuitem', { name: 'New database inside' }).click();
		await expect(title).toBeFocused();
		await expect.poll(() => workspace.exists('garden-plan/untitled/database.yaml')).toBe(true);
		await page.keyboard.type('Beds');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('garden-plan/beds/database.yaml')).toBe(true);
	});
});
