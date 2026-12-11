import type { Locator, Page } from '@playwright/test';
import {
	expect,
	holdCalls,
	linkedView,
	openDatabase,
	openPage,
	openRow,
	rowHandle,
	rowTitles,
	settled,
	tableRow,
	test,
	titled
} from '../test';

/** The "+ New page" of the view in `place`, not the sidebar's */
function newPage(place: Locator): Locator {
	return place.getByRole('button', { name: 'New page', exact: true });
}

/** The name of a row being typed in the table or list in `place` */
function rowName(place: Locator): Locator {
	return place.locator('[data-row-path]').getByRole('textbox', { name: 'Page title' });
}

function peekOf(page: Page): Locator {
	return page.getByRole('complementary', { name: 'Side peek' });
}

// The reading list's books by title, those with an author only, which a new row has none of
const SORTED =
	'title: Reading list\nproperties:\n  - name: Status\n    type: select\n    options: [To read, Reading, Done]\n' +
	'  - name: Author\n    type: text\n  - name: Rating\n    type: number\n\nviews:\n' +
	'  - name: By title\n    sort:\n      - property: title\n        direction: ascending\n' +
	'  - name: Authored\n    filter:\n      - property: Author\n        is_not_empty: true\n';

test.describe('new rows', () => {
	test('should add a row with New page at once, the keys typed next its name in place, and open nothing, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const main = page.getByRole('main');
		await expect.poll(() => rowTitles(page)).toHaveLength(3);
		const before = await rowTitles(page);

		// Its row shows, with the caret in its name, before its file is there, and no key is lost
		const release = await holdCalls(page, 'create_from_template');
		await newPage(main).click();
		await page.keyboard.type('Kindred');
		await expect(rowName(main)).toBeFocused();
		await expect(rowName(main)).toHaveText('Kindred');
		expect(await workspace.exists('reading-list/untitled.md')).toBe(false);
		release();
		await expect.poll(() => workspace.exists('reading-list/untitled.md')).toBe(true);
		await expect(rowName(main)).toHaveText('Kindred');

		// Enter saves it and leaves its cell selected, with no other row and nothing opened
		await page.keyboard.press('Enter');
		await expect.poll(() => rowTitles(page)).toEqual([...before, 'Kindred']);
		await expect(rowName(main)).toHaveCount(0);
		await expect.poll(() => workspace.exists('reading-list/kindred.md')).toBe(true);
		expect(await workspace.exists('reading-list/untitled.md')).toBe(false);
		await expect(peekOf(page)).toBeHidden();

		// The keys are on its name: Enter edits it again, and Tab saves it and goes on to the next cell, whose value
		// typed is its
		await page.keyboard.press('Enter');
		await expect(rowName(main)).toHaveText('Kindred');
		await page.keyboard.type(' again');
		await page.keyboard.press('Tab');
		await page.keyboard.press('ArrowRight');
		await page.keyboard.type('Octavia Butler');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('reading-list/kindred-again.md').catch(() => ''))
			.toContain('Author: Octavia Butler');
	});

	test('should fill a table from the keyboard: names typed one after another, ⇧Enter and lines pasted each make rows, and lose nothing', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const main = page.getByRole('main');
		await expect.poll(() => rowTitles(page)).toHaveLength(3);
		const before = await rowTitles(page);

		// Enter leaves the named cell selected, as Notion's, and typing on names the next row, where Notion's replaces
		// the name just typed
		await newPage(main).click();
		for (const name of ['Kindred', 'Dawn', 'Wild Seed']) {
			await page.keyboard.type(name);
			await page.keyboard.press('Enter');
		}
		await expect.poll(() => rowTitles(page)).toEqual([...before, 'Kindred', 'Dawn', 'Wild Seed']);
		await expect(rowName(main)).toHaveCount(0);

		// ⇧Enter adds a row as Notion's does, also out of the name being typed
		await page.keyboard.press('Shift+Enter');
		await page.keyboard.type('Fledgling');
		await page.keyboard.press('Shift+Enter');
		await page.keyboard.type('Clay’s Ark');
		await page.keyboard.press('Enter');
		const typed = [...before, 'Kindred', 'Dawn', 'Wild Seed', 'Fledgling', 'Clay’s Ark'];
		await expect.poll(() => rowTitles(page)).toEqual(typed);

		// Lines pasted on the last row go past it, into rows of their own, all one step for ⌘Z
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('ArrowDown');
		await settled(page);
		await page.getByRole('grid', { name: 'Pages' }).evaluate((grid) => {
			const data = new DataTransfer();
			data.setData('text/plain', 'Mind of My Mind\nPatternmaster\nSurvivor');
			grid.dispatchEvent(
				new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
			);
		});
		await expect
			.poll(() => rowTitles(page))
			.toEqual([...typed.slice(0, -1), 'Mind of My Mind', 'Patternmaster', 'Survivor']);
		await settled(page);
		await page.keyboard.press('Meta+z');
		await expect.poll(() => rowTitles(page)).toEqual(typed);
	});

	test('should add a row below another with the + beside it, and keep it there, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await expect.poll(() => rowTitles(page)).toHaveLength(3);
		const [first = '', ...rest] = await rowTitles(page);

		await rowHandle(page, first);
		await page.getByRole('button', { name: 'Add a row below' }).click();
		await page.keyboard.type('Kindred');
		await expect(rowName(page.getByRole('main'))).toHaveText('Kindred');
		await page.keyboard.press('Enter');
		await expect.poll(() => rowTitles(page)).toEqual([first, 'Kindred', ...rest]);
		await expect
			.poll(() => workspace.read('reading-list/database.yaml'))
			.toMatch(/order:\s+- four-thousand-weeks\s+- kindred\s/);

		// Left, and the view read again, it is still there
		await page.keyboard.press('ArrowDown');
		await settled(page);
		await expect.poll(() => rowTitles(page)).toEqual([first, 'Kindred', ...rest]);
	});

	test('should leave a new row empty with Escape, named New page, and take it back with ⌘Z', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const main = page.getByRole('main');
		await expect.poll(() => rowTitles(page)).toHaveLength(3);
		const before = await rowTitles(page);

		await newPage(main).click();
		await expect(rowName(main)).toBeFocused();
		await page.keyboard.press('Escape');
		await expect.poll(() => rowTitles(page)).toEqual([...before, 'New page']);
		await expect.poll(() => workspace.exists('reading-list/untitled.md')).toBe(true);

		await page.keyboard.press('Meta+z');
		await expect.poll(() => rowTitles(page)).toEqual(before);
		await expect.poll(() => workspace.exists('reading-list/untitled.md')).toBe(false);
	});

	test('should hold a new row last whatever the view’s sort until it is left, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.write('reading-list/database.yaml', SORTED);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const books = ['Four Thousand Weeks', 'Piranesi', 'The Dispossessed'];
		await expect.poll(() => rowTitles(page)).toEqual(books);

		await newPage(page.getByRole('main')).click();
		await page.keyboard.type('A Wizard of Earthsea');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('reading-list/a-wizard-of-earthsea.md')).toBe(true);
		await settled(page);
		await expect.poll(() => rowTitles(page)).toEqual([...books, 'A Wizard of Earthsea']);

		// On to another row, it goes where the sort puts it
		await page.keyboard.press('ArrowUp');
		await expect.poll(() => rowTitles(page)).toEqual(['A Wizard of Earthsea', ...books]);
	});

	test('should hold a new row the view’s filters leave out until it is left, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.write('reading-list/database.yaml', SORTED);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await page.getByRole('button', { name: 'Authored' }).click();
		const main = page.getByRole('main');
		await expect.poll(() => rowTitles(page)).toHaveLength(3);

		await newPage(main).click();
		await page.keyboard.type('Beowulf');
		// A press outside the table saves the name and leaves the row, which the filter then takes out
		await expect.poll(() => workspace.exists('reading-list/untitled.md')).toBe(true);
		await expect(rowName(main)).toHaveText('Beowulf');
		await page.getByRole('heading', { name: 'Reading list' }).click();
		await expect.poll(() => workspace.exists('reading-list/beowulf.md')).toBe(true);
		await expect.poll(() => rowTitles(page)).toHaveLength(3);
		await expect(tableRow(page, 'Beowulf')).toHaveCount(0);
	});

	test('should add a row with an empty view’s New in its place, leaving the page in the side peek, which the blue New replaces, as Notion does', async ({
		page,
		workspace
	}) => {
		// A day's page, whose view of the reading list has no book yet
		await workspace.write(
			'days/database.yaml',
			'title: Days\nproperties: []\nviews:\n  - name: Table\n'
		);
		await workspace.write(
			'days/monday.md',
			titled(
				'Monday',
				linkedView('Books', 'reading-list', 'filter:', '  - property: Author', '    is: Nobody')
			)
		);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Days');
		await openRow(page, 'Monday');
		const peek = peekOf(page);
		const title = peek.getByRole('textbox', { name: 'Page title' }).first();
		await expect(title).toHaveText('Monday');

		await peek.getByRole('button', { name: 'New', exact: true }).click();
		await page.keyboard.type('Lost book');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('reading-list/lost-book.md').catch(() => ''))
			.toContain('Author: Nobody');
		await expect(peek.locator('[data-row-title]')).toHaveText(['Lost book']);
		await expect(title).toHaveText('Monday');

		// The blue New opens, and takes the place of the page in the peek
		await peek.getByRole('button', { name: 'New page in Reading list' }).click();
		await expect(title).toHaveText('');
		await page.keyboard.type('Found book');
		await expect(title).toHaveText('Found book');
	});

	test('should add a row with a list’s New page, its name typed in place with a button beside it that opens it, as Notion does', async ({
		page,
		workspace
	}) => {
		await openPage(
			page,
			workspace,
			'Shelf',
			linkedView(
				'Books',
				'reading-list',
				'type: list',
				'group_by: Status',
				'sort:',
				'  - property: title',
				'    direction: ascending'
			)
		);
		const view = page.getByRole('region', { name: /^Reading list/ });
		await view.getByRole('button', { name: 'New page in Done' }).click();
		await expect(rowName(view)).toHaveAttribute('data-placeholder', 'Type a name…');
		await page.keyboard.type('Beowulf');
		await page.keyboard.press('Enter');
		await expect(view.getByRole('link', { name: 'Beowulf' })).toBeFocused();
		await expect
			.poll(() => workspace.read('reading-list/beowulf.md').catch(() => ''))
			.toBe('---\ntitle: Beowulf\nStatus: Done\n---\n');
		await expect(peekOf(page)).toBeHidden();
		// Last in its group, until it is left
		const books = view.getByRole('link');
		await expect(books.last()).toHaveAccessibleName('Beowulf');
		await books.first().focus();
		await expect(books.last()).toHaveAccessibleName('Piranesi');

		await view.getByRole('button', { name: 'New page in Done' }).click();
		await page.keyboard.type('Circe');
		await view.getByRole('button', { name: 'Open in side peek' }).click();
		await expect(peekOf(page).getByRole('textbox', { name: 'Page title' })).toHaveText('Circe');
	});

	test('should hold the blue New’s row last while the peek shows it, and sort it as the peek closes', async ({
		page,
		workspace
	}) => {
		await workspace.write('reading-list/database.yaml', SORTED);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const books = ['Four Thousand Weeks', 'Piranesi', 'The Dispossessed'];
		await expect.poll(() => rowTitles(page)).toEqual(books);

		await page.getByRole('button', { name: 'New page in Reading list' }).click();
		await page.keyboard.type('Beowulf');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('reading-list/beowulf.md')).toBe(true);
		await settled(page);
		await expect.poll(() => rowTitles(page)).toEqual([...books, 'Beowulf']);
		await peekOf(page).getByRole('button', { name: 'Close' }).click();
		await expect.poll(() => rowTitles(page)).toEqual(['Beowulf', ...books]);
	});
});
