import fs from 'node:fs/promises';
import path from 'node:path';
import {
	clickOnHover,
	editor,
	expect,
	expectPage,
	openRow,
	openTemplateMore,
	settled,
	sidebar,
	test
} from '../test';

/*
 * Renaming and moving pages as one Rust op with what belongs to them, links that more than one page fits, and
 * titles unique within a database. See `pages::rename` and `pages::resolve`.
 */
test.describe('page ops', () => {
	test('should rename a page with its folder of images and subpages, and a template with its default', async ({
		page,
		workspace
	}) => {
		for (const folder of ['lisbon', 'reading-list/_templates']) {
			await fs.mkdir(path.join(workspace.root, folder), { recursive: true });
		}
		await workspace.write(
			'lisbon.md',
			'---\ntitle: Lisbon\n---\n![Beach](lisbon/beach.png)\n\nSee [[lisbon/day-1]].\n'
		);
		await workspace.write('lisbon/beach.png', 'png');
		await workspace.write('lisbon/day-1.md', '---\ntitle: Day 1\n---\nTrams up the hill.\n');
		await workspace.write('plans.md', '---\ntitle: Plans\n---\nOff to [[lisbon]] in spring.\n');
		await workspace.write('kioku.yaml', 'format: 1\nfavorites:\n  - lisbon.md\n');
		await workspace.write(
			'reading-list/_templates/book.md',
			'---\ntitle: Book\nStatus: To read\n---\n'
		);
		const schema = await workspace.read('reading-list/database.yaml');
		await workspace.write('reading-list/database.yaml', `${schema}\ntemplates:\n  default: book\n`);
		workspace.commit();
		await workspace.open(page);

		await sidebar(page).getByRole('treeitem', { name: 'Lisbon', exact: true }).first().click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('Lisbon');
		await title.fill('Porto');
		await title.press('ArrowDown');

		// The page, its folder and what points at them move as one, the file named for the new title. The files
		// land one after another, so each is waited for rather than read once after the first. A link that no longer
		// finds the page is written by its full path
		await expect.poll(() => workspace.exists('porto/day-1.md')).toBe(true);
		await expect.poll(() => workspace.exists('porto/beach.png')).toBe(true);
		await expect.poll(() => workspace.exists('lisbon')).toBe(false);
		await expectPage(workspace, 'porto.md', {
			title: 'Porto',
			body: '![Beach](porto/beach.png)\n\nSee [[porto/day-1]].\n'
		});
		await expectPage(workspace, 'plans.md', {
			title: 'Plans',
			body: 'Off to [[porto]] in spring.\n'
		});
		await expect
			.poll(() => workspace.read('kioku.yaml'))
			.toBe('format: 1\nfavorites:\n  - porto.md\n');
		const favorites = sidebar(page).getByRole('tree', { name: 'Favorites' });
		await expect(favorites.getByRole('treeitem', { name: 'Porto' })).toBeVisible();
		await expect(editor(page)).toContainText('Day 1');
		await settled(page);

		// A renamed template stays its database's default
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		await openTemplateMore(page, 'Book');
		await page.getByRole('menuitem', { name: 'Edit' }).click();
		await expect(title).toHaveText('Book');
		await title.fill('Novel');
		await title.press('Enter');
		await expect
			.poll(() => workspace.read('reading-list/database.yaml'))
			.toContain('templates:\n  default: novel\n');
		expect(await workspace.exists('reading-list/_templates/novel.md')).toBe(true);
	});

	test('should point a link made a moment before at the page renamed from the sidebar', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await editor(page).getByText('The pantry still has one jar of marmalade.').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Beds');
		for (let i = 0; i < 'Beds'.length; i++) {
			await page.keyboard.press('Shift+ArrowLeft');
		}
		await page.keyboard.press('Meta+k');
		await page.getByRole('textbox', { name: 'Paste link or search pages…' }).fill('garden pl');
		await page.getByRole('option', { name: 'Garden plan' }).click();

		// Renamed before the page's save of the link: the rename waits for it, so the link follows
		const row = sidebar(page).getByRole('treeitem', { name: 'Garden plan' });
		await clickOnHover(row, row.getByRole('button', { name: 'More' }));
		await page.getByRole('menuitem', { name: 'Rename' }).click();
		await page.keyboard.type('Vegetable plan');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('vegetable-plan.md')).toBe(true);
		await expect
			.poll(() => workspace.read('welcome.md'))
			.toContain('\n\n[[vegetable-plan|Beds]]\n');
		await expect(editor(page).getByRole('link', { name: 'Beds' })).toBeVisible();
		expect(await workspace.read('welcome.md')).not.toContain('garden-plan');
	});

	test('should show a chip on a link more than one page fits, and point it at the page picked', async ({
		page,
		workspace
	}) => {
		await fs.mkdir(path.join(workspace.root, 'Archive'));
		await workspace.write('Archive/Piranesi.md', 'A first draft of the review.\n');
		await workspace.write('Notes.md', 'Compare with [[Piranesi]] first.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Notes' }).click();

		const link = editor(page).locator('a[data-type="wikilink"]');
		await expect(link).toHaveAttribute('data-ambiguous', '2');
		await expect(link).toContainText('2 pages');
		await link.click();
		const picker = page.getByRole('dialog', { name: 'Pages this link may mean' });
		await expect(picker.getByRole('button')).toHaveCount(2);
		await picker.getByRole('button', { name: /Archive/ }).click();

		await expect
			.poll(() => workspace.read('Notes.md'))
			.toBe('Compare with [[Archive/Piranesi]] first.\n');
		await expect(link).not.toHaveAttribute('data-ambiguous');
		await link.click();
		await expect(editor(page)).toContainText('A first draft of the review.');
	});

	test('should take a title another row of the database has, naming its file apart', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('Piranesi');

		// Two rows may share a title, as in Notion; only their file names differ
		await title.fill('The Dispossessed');
		await title.press('Enter');
		await expect.poll(() => workspace.exists('reading-list/the-dispossessed-2.md')).toBe(true);
		await expect(page.getByRole('alert')).toBeHidden();
		await expect(title).toHaveText('The Dispossessed');
		expect(await workspace.exists('reading-list/piranesi.md')).toBe(false);
		expect(await workspace.read('reading-list/the-dispossessed-2.md')).toMatch(
			/^---\ntitle: The Dispossessed\n/
		);
		expect(await workspace.read('reading-list/the-dispossessed.md')).toMatch(
			/^---\ntitle: The Dispossessed\n/
		);
	});

	test('should duplicate a page with its subpages and files, the copy linking its own, and take the copy back with ⌘Z', async ({
		page,
		workspace
	}) => {
		const list =
			'---\ntitle: Van list\norder:\n  - fuses\n  - inverter-notes\n---\n![Wiring](van-list/wiring.png)\n\n[[van-list/inverter-notes]]\n\n[[van-list/fuses]]\n';
		const fuses = '---\ntitle: Fuses\n---\nBlade fuses.\n';
		await fs.mkdir(path.join(workspace.root, 'van-list'), { recursive: true });
		await workspace.write('van-list.md', list);
		await workspace.write(
			'van-list/inverter-notes.md',
			'---\ntitle: Inverter notes\n---\nPure sine.\n'
		);
		await workspace.write('van-list/fuses.md', fuses);
		await workspace.write('van-list/wiring.png', 'png');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Van list', exact: true }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('Van list');

		await page.getByRole('button', { name: 'Page actions' }).click();
		await page.getByRole('menuitem', { name: 'Duplicate' }).click();
		// The copy's title and file name take the same number
		await expect(title).toHaveText('Van list 2');
		await expect.poll(() => workspace.exists('van-list-2/inverter-notes.md')).toBe(true);
		expect(await workspace.read('van-list-2/fuses.md')).toBe(fuses);
		expect(await workspace.exists('van-list-2/wiring.png')).toBe(true);
		expect(await workspace.read('van-list-2.md')).toBe(
			'---\ntitle: Van list 2\norder:\n  - fuses\n  - inverter-notes\n---\n![Wiring](van-list-2/wiring.png)\n\n[[van-list-2/inverter-notes]]\n\n[[van-list-2/fuses]]\n'
		);
		expect(await workspace.read('van-list.md')).toBe(list);

		// One step: ⌘Z moves the copy and its subpages to Trash, ⌘⇧Z brings them back
		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.exists('van-list-2.md')).toBe(false);
		await expect.poll(() => workspace.exists('van-list-2/fuses.md')).toBe(false);
		expect(await workspace.read('van-list/fuses.md')).toBe(fuses);
		await page.keyboard.press('Meta+Shift+z');
		await expect.poll(() => workspace.exists('van-list-2/fuses.md')).toBe(true);
	});

	test('should move a page into another page and into a database as a row, with Undo in the toast and on ⌘Z @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('Garden plan');
		const moveTo = async (name: string): Promise<void> => {
			await page.keyboard.press('Meta+Shift+p');
			const dialog = page.getByRole('dialog', { name: 'Move to' });
			await expect(dialog).toBeVisible();
			await page.keyboard.type(name);
			await dialog.getByRole('option', { name, exact: true }).click();
		};

		// The breadcrumb names the page's parent once the window took in where it is, which comes after Rust wrote the
		// file; the next move starts from what the window shows
		const crumbs = page.getByRole('main').getByRole('navigation', { name: 'Breadcrumb' });
		const isUnder = (parent: string) => crumbs.getByRole('button', { name: parent, exact: true });

		await moveTo('Welcome');
		await expect(isUnder('Welcome')).toBeVisible();
		await page.keyboard.press('Meta+z');
		await expect(isUnder('Welcome')).toHaveCount(0);
		await expect.poll(() => workspace.exists('welcome/garden-plan.md')).toBe(false);
		await expect.poll(() => workspace.exists('garden-plan.md')).toBe(true);

		// A database is a place to move to, and the page becomes one of its rows
		await moveTo('Reading list');
		await expect(isUnder('Reading list')).toBeVisible();
		// The toast of this move, in front of the one before it
		await page
			.getByRole('dialog', { name: 'Moved “Garden plan” to Reading list' })
			.getByRole('button', { name: 'Undo' })
			.click();
		await expect(isUnder('Reading list')).toHaveCount(0);
		await expect.poll(() => workspace.exists('reading-list/garden-plan.md')).toBe(false);
		await expect.poll(() => workspace.exists('garden-plan.md')).toBe(true);
		// The toast's Undo was the step's, so ⌘Z doesn't move it back a second time
		await page.keyboard.press('Meta+z');
		await settled(page);
		expect(await workspace.exists('garden-plan.md')).toBe(true);
	});

	test('should show a page moved with Move to in its new place before Rust moves it, with its tab, and ⌘Z', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('Garden plan');
		let release = (): void => undefined;
		const released = new Promise<void>((resolve) => {
			release = resolve;
		});
		await page.route('**/invoke/move_path', async (route) => {
			await released;
			await route.continue();
		});

		await page.keyboard.press('Meta+Shift+p');
		const dialog = page.getByRole('dialog', { name: 'Move to' });
		await page.keyboard.type('Welcome');
		await dialog.getByRole('option', { name: 'Welcome', exact: true }).click();

		// Inside Welcome, which opens to show it, while the write waits; the tab keeps the page
		const moved = sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true });
		await expect(moved).toHaveAttribute('aria-busy', 'true');
		await expect(moved).toHaveAttribute('aria-level', '2');
		await expect(
			sidebar(page).getByRole('treeitem', { name: 'Welcome', exact: true })
		).toHaveAttribute('aria-expanded', 'true');
		await expect(title).toHaveText('Garden plan');
		expect(await workspace.exists('garden-plan.md')).toBe(true);

		release();
		await expect.poll(() => workspace.exists('welcome/garden-plan.md')).toBe(true);
		await expect(moved).not.toHaveAttribute('aria-busy');
		await expect(title).toHaveText('Garden plan');
		await page.unroute('**/invoke/move_path');

		await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.exists('garden-plan.md')).toBe(true);
		await expect(moved).toHaveAttribute('aria-level', '1');
	});

	test('should find a database’s row by typing in Move to, which the sidebar doesn’t list, and move a page inside it, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true }).click();
		await page.keyboard.press('Meta+Shift+p');
		const dialog = page.getByRole('dialog', { name: 'Move to' });
		// Before typing, the sidebar's places only
		await expect(dialog.getByRole('option', { name: 'Reading list', exact: true })).toBeVisible();
		await expect(dialog.getByRole('option', { name: 'Piranesi', exact: true })).toHaveCount(0);

		await page.keyboard.type('Piran');
		await dialog.getByRole('option', { name: 'Piranesi', exact: true }).click();
		await expect.poll(() => workspace.exists('reading-list/piranesi/garden-plan.md')).toBe(true);
		expect(await workspace.exists('garden-plan.md')).toBe(false);
	});
});
