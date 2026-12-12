import type { Locator, Page } from '@playwright/test';
import {
	box,
	clickOnHover,
	drag,
	expect,
	linkedView,
	openDatabase,
	recordFoundAfterRelease,
	rowHandle,
	settled,
	sidebar,
	test,
	titled,
	type TWorkspace
} from '../test';

// A linked view of the reading list as a board
const SHELF = linkedView('Board', 'reading-list', 'type: board', 'group_by:', '  property: Status');

/** Carries `card` with the pointer onto `target`, a column or a card, at its top or its bottom */
async function dragCard(
	page: Page,
	card: Locator,
	target: Locator,
	at: 'top' | 'bottom' = 'bottom'
): Promise<void> {
	const to = await box(target);
	await drag(page, card, {
		x: to.x + to.width / 2,
		y: at === 'top' ? to.y + 4 : to.y + to.height - 6
	});
}

function column(page: Page, name: string): Locator {
	return page.getByRole('listitem', { name, exact: true });
}

// The Projects board with only some of Stage's columns, so they fit the window
const BOARD = `  - name: Pipeline
    type: board
    group_by:
      property: Stage
      hide: [Backlog, Researching, Building, Reviewing, Abandoned, Archived, null]
    columns: [Hours]
`;

async function withBoard(playground: TWorkspace): Promise<void> {
	const schema = await playground.read('projects/database.yaml');
	await playground.write('projects/database.yaml', `${schema.trimEnd()}\n${BOARD}`);
	playground.commit('Add the board');
}

test.describe('board', () => {
	test('should show a card’s pencil and ⋯ on hover, the ⋯ opening the row’s menu as the table’s ⋮⋮ does, as Notion’s', async ({
		page,
		workspace
	}) => {
		await workspace.write('shelf.md', titled('Shelf', SHELF));
		workspace.commit();
		await workspace.open(page);

		// The table's ⋮⋮ menu of the row, to compare with
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await (await rowHandle(page, 'Piranesi')).click();
		const menu = page.getByRole('menu');
		const tableItems = await menu.getByRole('menuitem').allInnerTexts();
		expect(tableItems).toContain('Move to Trash');
		await page.keyboard.press('Escape');
		await expect(menu).toBeHidden();

		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		const card = page.getByRole('link', { name: 'Piranesi', exact: true });
		// At rest the card shows neither
		await page.mouse.move(0, 0);
		await expect(card.getByRole('button', { name: 'Rename' }).locator('..')).toHaveCSS(
			'opacity',
			'0'
		);
		// Both on one plate, a block's hover toolbar's, so the pointer lights only the plate of the one it is on
		await expect(card.getByRole('toolbar', { name: 'Card tools' }).getByRole('button')).toHaveCount(
			2
		);
		await clickOnHover(card, card.getByRole('button', { name: 'More' }));
		await expect(menu).toBeVisible();
		expect(await menu.getByRole('menuitem').allInnerTexts()).toEqual(tableItems);
		// The press opened the menu, not the card's page, and a second press on ⋯ closes it, as any trigger's does
		await expect(page.getByRole('complementary', { name: 'Side peek' })).toHaveCount(0);
		const more = await box(card.getByRole('button', { name: 'More' }));
		await page.mouse.click(more.x + more.width / 2, more.y + more.height / 2);
		await expect(menu).toBeHidden();
		await settled(page);
		await expect(menu).toBeHidden();
		await clickOnHover(card, card.getByRole('button', { name: 'More' }));
		await expect(menu).toBeVisible();
		await menu.getByRole('menuitem', { name: 'Move to Trash' }).click();
		await expect(card).toBeHidden();
		await expect.poll(() => workspace.exists('reading-list/piranesi.md')).toBe(false);
	});

	test('should show a column’s ⋯ and + side by side in its heading, the content’s own buttons, as Notion does', async ({
		page,
		playground
	}) => {
		await withBoard(playground);
		await playground.open(page);
		await openDatabase(page, 'Projects');
		await page.getByRole('button', { name: 'Pipeline' }).click();
		const shipped = column(page, 'Shipped');
		await shipped.hover();
		const [more, add] = await Promise.all([
			box(shipped.getByRole('button', { name: 'Group actions' })),
			box(shipped.getByRole('button', { name: 'New page in Shipped' }).first())
		]);
		expect([more.width, more.height, add.width, add.height]).toEqual([24, 24, 24, 24]);
		expect(add.x).toBe(more.x + more.width);
	});

	test('should put the column without a value last, also while empty, and leave it out when the view hides empty groups, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.write('shelf.md', titled('Shelf', `Books\n\n${SHELF}`));
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		const columns = page.locator('[data-board-column]');
		const labels = (): Promise<(string | null)[]> =>
			columns.evaluateAll((all) => all.map((c) => c.getAttribute('aria-label')));
		// Matches Notion: the column without a value shows last while no card is in it
		await expect(columns).toHaveCount(4);
		expect(await labels()).toEqual(['To read', 'Reading', 'Done', 'No Status']);

		// Matches Notion: rows without a value gather in the last column
		await workspace.write(
			'reading-list/unsorted.md',
			'---\ntitle: Unsorted\nAuthor: Someone\n---\n'
		);
		await expect(columns).toHaveCount(4);
		await expect(columns.last()).toHaveAttribute('aria-label', 'No Status');

		// Matches Notion: it stays once empty again, and Hide empty groups leaves it out with the other empty ones
		await workspace.write(
			'reading-list/unsorted.md',
			'---\ntitle: Unsorted\nStatus: Done\nAuthor: Someone\n---\n'
		);
		await expect(columns).toHaveCount(4);
		await expect(columns.last()).toHaveAttribute('aria-label', 'No Status');
		const hiding = SHELF.replace('property: Status', '$&\n      hide_empty: true');
		await workspace.write('shelf.md', titled('Shelf', `Books\n\n${hiding}`));
		await expect(columns.last()).not.toHaveAttribute('aria-label', 'No Status');
		expect(await labels()).not.toContain('No Status');
	});

	test('should add a card in the column without a value with the filters’ values, where it was typed, as a table adds a row and Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'shelf.md',
			titled(
				'Shelf',
				linkedView(
					'Board',
					'reading-list',
					'type: board',
					'group_by: Status',
					'filter:',
					'  - property: Rating',
					'    is: 5'
				)
			)
		);
		await workspace.write('reading-list/unsorted.md', '---\ntitle: Zebra notes\nRating: 5\n---\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		const none = column(page, 'No Status');
		await expect(none).toContainText('Zebra notes');

		await none.getByRole('button', { name: 'New page', exact: true }).click();
		await page.keyboard.type('Atlas');
		await page.keyboard.press('Enter');

		// No Status keeps it, under the card typed above it although its title sorts first, with the filter's value
		await expect
			.poll(() => workspace.read('reading-list/atlas.md').catch(() => ''))
			.toBe('---\ntitle: Atlas\nRating: 5\n---\n');
		await expect(none.locator('[data-row-path]').last()).toContainText('Atlas');
		await page.reload();
		await expect(column(page, 'No Status').locator('[data-row-path]').last()).toContainText(
			'Atlas'
		);
	});

	test('should run a board in a page past the text to the page’s right edge, its first column in line with the text @visual', async ({
		page,
		playground
	}) => {
		await playground.write(
			'Project board.md',
			`Intro\n\n${linkedView('All', 'projects', 'type: board', 'group_by: Stage')}`
		);
		playground.commit('Add the page');
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Project board', exact: true }).click();
		const board = page.getByRole('list', { name: 'Board' });
		await expect(board.locator('[data-board-column]').first()).toBeVisible();
		const text = await box(page.getByRole('textbox', { name: 'Page text' }));
		const shown = await box(board);
		const first = await box(board.locator('[data-board-column]').first());
		expect(shown.x + shown.width).toBeGreaterThan(text.x + text.width + 40);
		expect(Math.abs(first.x - text.x)).toBeLessThanOrEqual(2);
	});

	test('should run a full-page database’s board to the window’s edge, as its table, with its last column shown plainly', async ({
		page,
		workspace
	}) => {
		await page.setViewportSize({ width: 1440, height: 800 });
		await workspace.write(
			'reading-list/database.yaml',
			'title: Reading list\nproperties:\n  - name: Status\n    type: select\n    options: [To read, Reading, Done]\n' +
				'views:\n  - name: Shelf\n    type: board\n    group_by: Status\n'
		);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const board = page.getByRole('list', { name: 'Board' });
		await expect(column(page, 'No Status')).toBeVisible();
		const [shown, toolbar, last] = await Promise.all([
			box(board),
			box(page.getByRole('button', { name: 'View settings' })),
			box(column(page, 'No Status'))
		]);
		// Past the toolbar's column to near the window's edge, and the column without a value whole inside it, cut by
		// no fade
		expect(shown.x + shown.width).toBeGreaterThan(1440 - 20);
		expect(toolbar.x + toolbar.width).toBeLessThan(1440 - 80);
		expect(last.x + last.width).toBeLessThanOrEqual(shown.x + shown.width);
		await expect
			.poll(() => board.evaluate((el) => getComputedStyle(el).webkitMaskImage))
			.toBe('none');
	});

	test('should draw a long column’s cards as the page scrolls to them, and move one of them to another column', async ({
		page,
		workspace
	}) => {
		await workspace.write('shelf.md', titled('Shelf', SHELF));
		for (let i = 1; i <= 80; i++) {
			const number = String(i).padStart(2, '0');
			await workspace.write(
				`reading-list/book-${number}.md`,
				`---\ntitle: Book ${number}\nStatus: To read\n---\n`
			);
		}
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		const toRead = column(page, 'To read');
		const cards = toRead.locator('[data-board-card]');
		const loadMore = toRead.getByRole('button', { name: /^Load \d+ more$/ });
		await expect(cards.first()).toBeVisible();

		// Of the 50 cards fetched, only those near the screen are drawn, and Load more waits until all are
		await expect.poll(() => cards.count()).toBeLessThan(50);
		await expect(loadMore).toBeHidden();

		// A card drags to another column while its own still has cards to draw
		await dragCard(page, page.getByRole('link', { name: 'Book 01' }), column(page, 'Reading'));
		await expect.poll(() => workspace.read('reading-list/book-01.md')).toContain('Status: Reading');
		await expect(column(page, 'Reading').getByRole('link', { name: 'Book 01' })).toBeVisible();

		// Scrolling down draws the rest, then Notion's Load more follows them
		const scroller = page.locator('[data-page-scroll]:visible');
		await expect
			.poll(async () => {
				await scroller.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
				return cards.count();
			})
			.toBe(50);
		await expect(loadMore).toBeVisible();
	});

	test('should add a board and move a card to another column @smoke', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'Projects');
		// "+" asks for the layout first, like Notion's
		await page.getByRole('button', { name: 'Add a view' }).click();
		await page.getByRole('menuitem', { name: 'Board' }).click();
		await page.getByRole('textbox', { name: 'View name' }).press('Enter');
		await expect
			.poll(() => playground.read('projects/database.yaml'))
			.toMatch(/- name: Board\n\s+type: board\n\s+group_by:\n\s+property: Stage/);

		// Stage's options in order. Matches Notion: a status, which every project has, shows no empty "No Stage"
		const board = page.getByRole('list', { name: 'Board' });
		await expect(board.getByRole('listitem').first()).toHaveAccessibleName('Idea');
		await expect(board.locator('[data-board-column]').last()).toHaveAttribute(
			'aria-label',
			'Archived'
		);
		await expect(column(page, 'No Stage')).toHaveCount(0);
		await expect(column(page, 'Idea')).toContainText('Balcony garden');
		await expect(column(page, 'Idea')).toContainText('1');

		// While carried, the column under it makes room of the card's height, so the card never hangs past its foot
		const card = page.getByRole('link', { name: 'Balcony garden' });
		const from = await box(card);
		const to = await box(column(page, 'Backlog'));
		await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
		await page.mouse.down();
		// Over the column's foot, below its last card
		await page.mouse.move(to.x + to.width / 2, to.y + to.height - 6, { steps: 8 });
		const slot = column(page, 'Backlog').locator('[data-drop-slot]');
		await expect(slot).toBeVisible();
		await expect
			.poll(async () => Math.round((await box(slot)).height))
			.toBe(Math.round(from.height));
		const lifted = page.locator('[data-board-card][tabindex="-1"]');
		await expect
			.poll(async () => {
				const grown = await box(column(page, 'Backlog'));
				const at = await box(lifted);
				return grown.y + grown.height - (at.y + at.height);
			})
			.toBeGreaterThan(0);
		// The drop line sits in the gap above the place, clear of the carried card's text, wherever it was grabbed
		const line = column(page, 'Backlog').locator('[data-drop-line]');
		await expect
			.poll(async () => {
				const [at, title] = [await box(line), await box(lifted.getByText('Balcony garden'))];
				return at.y + at.height <= title.y;
			})
			.toBe(true);
		await page.mouse.up();
		await expect
			.poll(() => playground.read('projects/balcony-garden.md'))
			.toContain('Stage: Backlog');
		await expect(
			column(page, 'Backlog').getByRole('link', { name: 'Balcony garden' })
		).toBeVisible();
		await expect(column(page, 'Idea').getByRole('link')).toHaveCount(0);
	});

	test('should reorder a column, add a card and hide a group', async ({ page, playground }) => {
		await withBoard(playground);
		await playground.open(page);
		await openDatabase(page, 'Projects');
		await page.getByRole('button', { name: 'Pipeline' }).click();
		const shipped = column(page, 'Shipped');
		await expect(shipped.getByRole('link')).toHaveText([/Budget spreadsheet/, /Race plan/]);

		// Within a column, without a sort, the dragged order is the view's
		await dragCard(
			page,
			shipped.getByRole('link', { name: 'Race plan' }),
			shipped.getByRole('link', { name: 'Budget spreadsheet' }),
			'top'
		);
		await expect(shipped.getByRole('link')).toHaveText([/Race plan/, /Budget spreadsheet/]);
		// Budget spreadsheet follows by title, so only Race plan is named
		await expect
			.poll(() => playground.read('projects/database.yaml'))
			.toMatch(/order:\n\s+- race-plan\n(?!\s+- [\w-]+\n)/);

		// "New" at a column's foot makes a page with the column's value
		await column(page, 'Planned').getByRole('button', { name: 'New page', exact: true }).click();
		await page.getByRole('textbox', { name: 'New page name' }).fill('Garage shelves');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => playground.read('projects/garage-shelves.md').catch(() => ''))
			.toContain('Stage: Planned');
		await expect(
			column(page, 'Planned').getByRole('link', { name: 'Garage shelves' })
		).toBeVisible();

		// Notion's ⋯ on a column renames its option in every row, keeping the color it showed, and recolors it
		await clickOnHover(
			column(page, 'Idea'),
			column(page, 'Idea').getByRole('button', { name: 'Group actions' })
		);
		await page.getByRole('textbox', { name: 'Option name' }).fill('Ideas');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => playground.read('projects/database.yaml'))
			.toContain('{ name: Ideas, group: todo, color: gray }');
		await expect(column(page, 'Ideas')).toBeVisible();
		await clickOnHover(
			column(page, 'Ideas'),
			column(page, 'Ideas').getByRole('button', { name: 'Group actions' })
		);
		await page.getByRole('button', { name: 'Blue' }).click();
		await expect
			.poll(() => playground.read('projects/database.yaml'))
			.toContain('{ name: Ideas, group: todo, color: blue }');

		// A hidden group moves to the drawer at the end, and shows again from there
		await page.getByRole('button', { name: 'Hide group' }).click();
		await expect(column(page, 'Ideas')).toBeHidden();
		const drawer = page.getByRole('region', { name: 'Hidden groups' });
		await expect(drawer).toContainText('Ideas');
		// Written into the list as the file has it, `[…]` here
		await expect
			.poll(() => playground.read('projects/database.yaml'))
			.toMatch(/hide: \[.*\bIdeas\b.*\]/);
		await clickOnHover(
			drawer.getByText('Researching'),
			drawer.getByRole('button', { name: 'Show Researching' })
		);
		await expect(column(page, 'Researching')).toContainText('Chapter outline');
	});

	test('should ask to remove the sort on a drop within a sorted column, as a table’s row drop does', async ({
		page,
		playground
	}) => {
		const schema = await playground.read('projects/database.yaml');
		const sorted = BOARD.replace(
			'    columns: [Hours]\n',
			'    columns: [Hours]\n    sort:\n      - property: Hours\n        direction: descending\n'
		);
		await playground.write('projects/database.yaml', `${schema.trimEnd()}\n${sorted}`);
		playground.commit('Add the sorted board');
		await playground.open(page);
		await openDatabase(page, 'Projects');
		await page.getByRole('button', { name: 'Pipeline' }).click();
		const shipped = column(page, 'Shipped');
		await expect(shipped.getByRole('link')).toHaveText([/Race plan/, /Budget spreadsheet/]);

		await dragCard(
			page,
			shipped.getByRole('link', { name: 'Budget spreadsheet' }),
			shipped.getByRole('link', { name: 'Race plan' }),
			'top'
		);
		const question = page.getByRole('alertdialog', { name: 'Would you like to remove sorting?' });
		await question.getByRole('button', { name: 'Remove', exact: true }).click();
		await expect(shipped.getByRole('link')).toHaveText([/Budget spreadsheet/, /Race plan/]);
		// The sort goes, and the order keeps every card as the sort showed it, naming only those their titles wouldn't
		// put there: Shipped's two now follow by title, so neither is named
		await expect
			.poll(() => playground.read('projects/database.yaml'))
			.not.toContain('direction: descending');
		expect(await playground.read('projects/database.yaml')).not.toContain('- budget-spreadsheet');
	});

	test('should save a drop among a sorted column’s cards the sort ties without asking, as a table’s row drop does', async ({
		page,
		playground
	}) => {
		const schema = await playground.read('ingredients/database.yaml');
		const board = `  - name: Shelves
    type: board
    group_by:
      property: Kind
    sort:
      - property: In pantry
        direction: descending
`;
		await playground.write('ingredients/database.yaml', `${schema.trimEnd()}\n${board}`);
		playground.commit('Add the board by kind');
		await playground.open(page);
		await openDatabase(page, 'Ingredients');
		await page.getByRole('button', { name: 'Shelves' }).click();
		const grain = column(page, 'Grain');
		// In the pantry first, by title as nothing else orders them
		const sorted = [/Flour/, /Oats/, /Pasta/, /Noodles/, /Tortillas/];
		await expect(grain.getByRole('link')).toHaveText(sorted);

		// Pasta above Flour, both in the pantry, lands and is written without asking
		await dragCard(
			page,
			grain.getByRole('link', { name: 'Pasta' }),
			grain.getByRole('link', { name: 'Flour' }),
			'top'
		);
		await expect(grain.getByRole('link')).toHaveText([
			/Pasta/,
			/Flour/,
			/Oats/,
			/Noodles/,
			/Tortillas/
		]);
		await expect(page.getByRole('alertdialog')).toBeHidden();
		await expect
			.poll(() => playground.read('ingredients/database.yaml'))
			.toMatch(/order:\n\s+- pasta\n(?!\s+- [\w-]+\n)/);
	});

	test('should hold a card added with the blue New last in its column, whatever the sort, until its peek closes, as a table its row', async ({
		page,
		playground
	}) => {
		const schema = await playground.read('projects/database.yaml');
		const sorted = BOARD.replace(
			'    columns: [Hours]\n',
			'    columns: [Hours]\n    sort:\n      - property: title\n        direction: ascending\n    filter:\n      - property: Stage\n        is: Shipped\n'
		);
		await playground.write('projects/database.yaml', `${schema.trimEnd()}\n${sorted}`);
		playground.commit('Add the sorted board');
		await playground.open(page);
		await openDatabase(page, 'Projects');
		await page.getByRole('button', { name: 'Pipeline' }).click();
		const cards = column(page, 'Shipped').getByRole('link');
		await expect(cards).toHaveText([/Budget spreadsheet/, /Race plan/]);

		await page.getByRole('button', { name: 'New page in Projects' }).click();
		await page.keyboard.type('A new garage');
		await page.keyboard.press('Enter');
		await expect.poll(() => playground.exists('projects/a-new-garage.md')).toBe(true);
		await settled(page);
		await expect(cards).toHaveText([/Budget spreadsheet/, /Race plan/, /A new garage/]);

		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');
		await expect(cards).toHaveText([/A new garage/, /Budget spreadsheet/, /Race plan/]);
	});

	test('should keep every key typed after a board’s New: the toolbar’s in the side peek, a column’s in the next card', async ({
		page,
		playground
	}) => {
		await withBoard(playground);
		await playground.open(page);
		await openDatabase(page, 'Projects');
		await page.getByRole('button', { name: 'Pipeline' }).click();

		// Like Notion's, the toolbar's New opens the card in the side peek, its title taking the keys and Enter going
		// on in its text. No waits, as a person types right after the click.
		await page.getByRole('button', { name: 'New page in Projects' }).click();
		await page.keyboard.type('Garage shelves');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Pine boards');
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Garage shelves');
		await expect
			.poll(() => playground.read('projects/garage-shelves.md').catch(() => ''))
			.toContain('Pine boards');
		await expect(page.getByRole('list', { name: 'Board' })).toBeVisible();
		expect(await playground.exists('projects/untitled.md')).toBe(false);
		await peek.getByRole('button', { name: 'Close' }).click();
		await expect(peek).toBeHidden();

		// A column's New adds the card on Enter and starts the next, and Escape adds what is typed there
		await column(page, 'Planned').getByRole('button', { name: 'New page', exact: true }).click();
		await page.keyboard.type('Bike rack');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Wall hooks');
		await page.keyboard.press('Escape');
		for (const [name, file] of [
			['Bike rack', 'bike-rack'],
			['Wall hooks', 'wall-hooks']
		]) {
			await expect
				.poll(() => playground.read(`projects/${file}.md`).catch(() => ''))
				.toContain('Stage: Planned');
			await expect(column(page, 'Planned').getByRole('link', { name })).toBeVisible();
		}
	});

	test('should keep a card added with a column’s New where it was typed, and mark the card in the peek', async ({
		page,
		playground
	}) => {
		await withBoard(playground);
		await playground.open(page);
		await openDatabase(page, 'Projects');
		await page.getByRole('button', { name: 'Pipeline' }).click();
		const shipped = column(page, 'Shipped');
		await expect(shipped.getByRole('link')).toHaveText([/Budget spreadsheet/, /Race plan/]);

		// Like Notion's, the card stays last in its column though its title sorts first
		await shipped.getByRole('button', { name: 'New page', exact: true }).click();
		await page.keyboard.type('Apple crate');
		await page.keyboard.press('Enter');
		await expect(shipped.getByRole('link')).toHaveText([
			/Budget spreadsheet/,
			/Race plan/,
			/Apple crate/
		]);
		await page.keyboard.press('Escape');
		await expect
			.poll(() => playground.read('projects/apple-crate.md').catch(() => ''))
			.toContain('Stage: Shipped');
		await expect(shipped.getByRole('link')).toHaveText([
			/Budget spreadsheet/,
			/Race plan/,
			/Apple crate/
		]);

		// And there when the board is read again from its files, as the card made last, with no order written
		expect(await playground.read('projects/database.yaml')).not.toContain('order:');
		await page.reload();
		await openDatabase(page, 'Projects');
		await expect(column(page, 'Shipped').getByRole('link')).toHaveText([
			/Budget spreadsheet/,
			/Race plan/,
			/Apple crate/
		]);

		// The card shown in the peek is marked, as the table marks its row
		const card = column(page, 'Shipped').getByRole('link', { name: 'Race plan' });
		await card.click();
		await expect(
			page
				.getByRole('complementary', { name: 'Side peek' })
				.getByRole('textbox', { name: 'Page title' })
		).toHaveText('Race plan');
		await expect(card).toHaveAttribute('data-peeked', '');
	});

	test('should move the peek through a board’s cards with ↑ and ↓, column by column', async ({
		page,
		playground
	}) => {
		await withBoard(playground);
		await playground.open(page);
		await openDatabase(page, 'Projects');
		await page.getByRole('button', { name: 'Pipeline' }).click();
		await expect(column(page, 'Shipped').getByRole('link')).toHaveCount(2);
		const titles = await page.locator('[data-row-path][role="link"]').allInnerTexts();
		expect(titles.length).toBeGreaterThan(2);
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await page.locator('[data-row-path][role="link"]').first().click();
		const next = peek.getByRole('button', { name: 'Next page' });
		for (const title of titles.slice(1)) {
			await next.click();
			const shown = peek.getByRole('textbox', { name: 'Page title' });
			await expect(shown).toHaveText(title.split('\n')[0] ?? '');
		}
		await expect(next).toBeDisabled();
	});

	test('should rename a card in place from the pencil on its hover, as Notion’s board does', async ({
		page,
		playground
	}) => {
		await withBoard(playground);
		await playground.open(page);
		await openDatabase(page, 'Projects');
		await page.getByRole('button', { name: 'Pipeline' }).click();
		const shipped = column(page, 'Shipped');
		const card = shipped.getByRole('link', { name: 'Race plan' });
		await clickOnHover(card, card.getByRole('button', { name: 'Rename' }));
		const field = card.getByRole('textbox', { name: 'Page title' });
		await expect(field).toBeFocused();
		await page.keyboard.type(' for May');
		await page.keyboard.press('Enter');

		// Renamed through the row's rename, and the card stays in its column without opening
		await expect(shipped.getByRole('link', { name: 'Race plan for May' })).toBeVisible();
		await expect(page.getByRole('complementary', { name: 'Side peek' })).toBeHidden();
		await expect.poll(() => playground.exists('projects/race-plan-for-may.md')).toBe(true);
	});

	test('should move cards in a board in a view block', async ({ page, playground }) => {
		await playground.write(
			'Project board.md',
			linkedView(
				'All',
				'projects',
				'type: board',
				'group_by:',
				'  property: Stage',
				'  hide: [Backlog, Planned, Researching, Reviewing, Shipped, Abandoned, Archived, null]'
			)
		);
		playground.commit('Add the page');
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Project board', exact: true }).click();
		await expect(column(page, 'Building')).toContainText('Gym routine v2');

		await dragCard(
			page,
			page.getByRole('link', { name: 'Balcony garden' }),
			column(page, 'Building')
		);
		await expect
			.poll(() => playground.read('projects/balcony-garden.md'))
			.toContain('Stage: Building');
		await expect(column(page, 'Building').getByRole('link')).toHaveCount(2);

		// The view block's layout switches from View settings, and the block keeps it
		await page.getByRole('button', { name: 'View settings' }).click();
		await page.getByRole('menuitem', { name: /^Layout/ }).click();
		await page.getByRole('radio', { name: 'Table' }).click();
		await expect.poll(() => playground.read('Project board.md')).not.toContain('type: board');
		await expect(page.getByRole('columnheader', { name: 'Stage' })).toBeVisible();
	});
	test('should scroll a board in a narrow column sideways, with a scroll bar that keeps its room', async ({
		page,
		playground
	}) => {
		const board = linkedView('All', 'projects', 'type: board', 'group_by: Stage');
		await playground.write(
			'Project board.md',
			`::::columns\n:::column\n${board}:::\n\n:::column\nNotes\n:::\n::::\n`
		);
		playground.commit('Add the page');
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Project board', exact: true }).click();
		const columns = page.getByRole('list', { name: 'Board' });
		await expect(column(page, 'Building')).toBeVisible();

		const last = columns.getByRole('listitem').last();
		await expect(last).not.toBeInViewport({ ratio: 1 });
		// The scroll bar keeps its room below the columns, shown while the pointer is over them as in Notion
		await expect
			.poll(() =>
				columns.evaluate((element) => (element as HTMLElement).offsetHeight - element.clientHeight)
			)
			.toBeGreaterThan(0);
		await columns.evaluate((element) => element.scrollTo({ left: element.scrollWidth }));
		await expect(last).toBeInViewport({ ratio: 1 });
	});

	test('should show a multi-select card in each of its columns, sort groups and turn colors off', async ({
		page,
		playground
	}) => {
		const schema = await playground.read('projects/database.yaml');
		await playground.write(
			'projects/database.yaml',
			`${schema.trimEnd()}\n  - name: Areas\n    type: board\n    group_by:\n      property: Category\n      hide: [null]\n    columns: [Hours]\n`
		);
		playground.commit('Add the board');
		await playground.open(page);
		await openDatabase(page, 'Projects');
		await page.getByRole('button', { name: 'Areas' }).click();

		// Newsletter is Writing and Money, so it shows in both columns, like Notion
		await expect(column(page, 'Writing').getByRole('link', { name: 'Newsletter' })).toBeVisible();
		await expect(column(page, 'Money').getByRole('link', { name: 'Newsletter' })).toBeVisible();

		// Dragging it out of Writing swaps that option, and it stays under Money
		await dragCard(
			page,
			column(page, 'Writing').getByRole('link', { name: 'Newsletter' }),
			column(page, 'Home')
		);
		await expect
			.poll(() => playground.read('projects/newsletter.md'))
			.toContain('Category:\n  - Money\n  - Home\n');
		await expect(column(page, 'Home').getByRole('link', { name: 'Newsletter' })).toBeVisible();
		await expect(column(page, 'Money').getByRole('link', { name: 'Newsletter' })).toBeVisible();
		await expect(column(page, 'Writing').getByRole('link', { name: 'Newsletter' })).toBeHidden();

		// The Group menu sorts the columns by name and turns their colors off
		await page.getByRole('button', { name: 'View settings' }).click();
		await page.getByRole('menuitem', { name: /^Group/ }).click();
		await page.getByRole('combobox', { name: 'Sort groups' }).click();
		await page.getByRole('option', { name: 'Reverse alphabetical' }).click();
		await expect(
			page.getByRole('list', { name: 'Board' }).getByRole('listitem').first()
		).toHaveAccessibleName('Writing');
		await page.getByRole('switch', { name: 'Color columns' }).click();
		await expect
			.poll(() => playground.read('projects/database.yaml'))
			.toMatch(/property: Category\n\s+sort: descending\n\s+colors: false\n/);
	});

	test('should list a row in the group of each of its options in a table, and a card under each page its relation links', async ({
		page,
		workspace
	}) => {
		await workspace.write('Trips/database.yaml', 'properties: []\n');
		await workspace.write('Trips/Lisbon.md', 'Tram\n');
		await workspace.write('Trips/Porto.md', 'Bridge\n');
		await workspace.write(
			'Tasks/database.yaml',
			`properties:
  - name: Tags
    type: multi_select
    options: [travel, urgent]
  - name: Notes
    type: text
  - name: Trip
    type: relation
    database: Trips
views:
  - name: By tag
    group_by: Tags
  - name: By trip
    type: board
    group_by: Trip
`
		);
		await workspace.write(
			'Tasks/Book.md',
			'---\nTags: [travel, urgent]\nTrip: ["[[Lisbon]]", "[[Porto]]"]\n---\nSeats\n'
		);
		await workspace.write('Tasks/Pack.md', '---\nTags: [urgent]\nTrip: "[[Porto]]"\n---\nBag\n');
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Tasks');
		await expect(page.locator('tr[data-row-path]')).toHaveText([/Book/, /Book/, /Pack/]);
		await expect(page.getByLabel('2 pages', { exact: true })).toBeVisible();

		// Each of its lines is its own place for the keys
		const second = page.locator('tr[data-row-path]').nth(1);
		await second.locator('[data-cell$=":2"]').click();
		await page.keyboard.type('Window seat');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read('Tasks/Book.md')).toContain('Notes: Window seat');
		await expect(page.locator('tr[data-row-path]').first()).toContainText('Window seat');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Charger');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read('Tasks/Pack.md')).toContain('Notes: Charger');

		await page.getByRole('button', { name: 'By trip' }).click();
		const card = (trip: string): Locator => column(page, trip).getByRole('link', { name: 'Book' });
		await expect(card('Lisbon')).toBeVisible();
		await expect(card('Porto')).toBeVisible();

		// Dragged out of one, its link goes to the other column's page, and the others stay
		await dragCard(
			page,
			column(page, 'Porto').getByRole('link', { name: 'Pack' }),
			column(page, 'Lisbon')
		);
		await expect
			.poll(() => workspace.read('Tasks/Pack.md'))
			.toContain('Trip:\n  - "[[Trips/Lisbon]]"\n');
		await dragCard(page, card('Lisbon'), column(page, 'No Trip'));
		await expect
			.poll(() => workspace.read('Tasks/Book.md'))
			.toContain('Trip: ["[[Trips/Porto]]"]\n');
		await expect(card('Lisbon')).toBeHidden();
		await expect(card('Porto')).toBeVisible();
	});

	test('should show sub-groups as rows across the columns, a card dropped in another cell taking both values, as Notion’s sub-grouped board', async ({
		page,
		playground
	}) => {
		const schema = await playground.read('habits/database.yaml');
		await playground.write(
			'habits/database.yaml',
			`${schema.trimEnd()}\n  - name: Routine\n    type: board\n    group_by: Frequency\n    sub_group_by:\n      property: Time of Day\n      hide_empty: true\n    columns: []\n`
		);
		playground.commit('Add the board');
		await playground.open(page);
		await openDatabase(page, 'Habits');
		await page.getByRole('button', { name: 'Routine' }).click();

		// The columns' headers once, then a row of cells per sub-group
		await expect(page.locator('[data-board-column]').first()).toBeVisible();
		await expect(page.getByRole('list', { name: 'Board' }).getByRole('group')).toHaveText([
			/^Morning3/,
			/^Afternoon1/,
			/^Evening2/
		]);
		const cell = (name: string): Locator => page.getByRole('region', { name, exact: true });
		await expect(cell('Daily, Evening').locator('[data-board-card]')).toHaveText([
			'Journal',
			'Read'
		]);
		await expect(cell('Weekly, Morning').locator('[data-board-card]')).toHaveText([
			'Plan the week'
		]);

		// A card dropped in another column's cell of another row takes both values in one write
		await dragCard(
			page,
			cell('Daily, Evening').getByRole('link', { name: 'Journal' }),
			cell('Weekly, Morning')
		);
		await expect
			.poll(() => playground.read('habits/journal.md'))
			.toMatch(/^(?=[^]*Frequency: Weekly)(?=[^]*Time of Day: Morning)/);
		await expect(cell('Weekly, Morning').locator('[data-board-card]')).toHaveText([
			'Plan the week',
			'Journal'
		]);

		// New in a cell gives the page both values
		await cell('Daily, Afternoon')
			.getByRole('button', { name: 'New page in Daily, Afternoon' })
			.click();
		await page.keyboard.type('Walk');
		await page.keyboard.press('Escape');
		await expect
			.poll(() => playground.read('habits/walk.md').catch(() => ''))
			.toMatch(/^(?=[^]*Frequency: Daily)(?=[^]*Time of Day: Afternoon)/);
	});

	test('should keep a dropped card where it landed from the release on, drop after drop', async ({
		page,
		visual
	}) => {
		await visual.open(page);
		await openDatabase(page, 'Reading list');
		await page.getByRole('button', { name: 'Board' }).click();
		const card = (name: string, path: string) => ({
			name,
			link: page.getByRole('link', { name }),
			selector: `[data-board-card][data-row-path="${path}"]`
		});
		const piranesi = card('Piranesi', 'reading-list/piranesi.md');
		const dispossessed = card('The Dispossessed', 'reading-list/the-dispossessed.md');
		await expect(column(page, 'Done').getByRole('link')).toHaveText([
			/The Dispossessed/,
			/The Overstory/
		]);

		// Below another column's last card, back into its own, below it again and within a column: each card draws
		// where it was let go on every frame from the release on, never in an older slot
		const drops = [
			{ card: piranesi, to: 'Done' },
			{ card: piranesi, to: 'Reading' },
			{ card: piranesi, to: 'Done' },
			{ card: dispossessed, to: 'Done' }
		];
		for (const drop of drops) {
			const frames = await recordFoundAfterRelease(page, drop.card.selector);
			await dragCard(page, drop.card.link, column(page, drop.to));
			await expect(column(page, drop.to).getByRole('link').last()).toHaveAccessibleName(
				drop.card.name
			);
			await settled(page);
			const landed = await box(drop.card.link);
			const drawn = (await frames()).map((at) =>
				at == null ? null : [at.x, at.y].map(Math.round)
			);
			expect(drawn).toEqual(drawn.map(() => [landed.x, landed.y].map(Math.round)));
		}
		await expect(column(page, 'Done').getByRole('link')).toHaveText([
			/The Overstory/,
			/Piranesi/,
			/The Dispossessed/
		]);
		// The Overstory is named, and the two after it follow by title
		await expect
			.poll(() => visual.read('reading-list/database.yaml'))
			.toMatch(/order:\n\s+- the-overstory\n/);
		expect(await visual.read('reading-list/database.yaml')).not.toContain('- piranesi');
	});

	test("should keep a card's long text inside the card", async ({ page, workspace }) => {
		const schema = await workspace.read('reading-list/database.yaml');
		const board =
			'  - name: Shelf\n    type: board\n    group_by:\n      property: Status\n    columns: [Author]\n';
		await workspace.write('reading-list/database.yaml', `${schema.trimEnd()}\n${board}`);
		const author =
			'Susanna Clarke, who also wrote Jonathan Strange and Mr Norrell, a long novel of English magic';
		await workspace.write(
			'reading-list/piranesi.md',
			`---\nStatus: Done\nAuthor: ${author}\n---\n`
		);
		workspace.commit('Add the board');
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await page.getByRole('button', { name: 'Shelf' }).click();

		// Like Notion's, the value ends in an ellipsis at the card's edge rather than running into the next column
		const card = column(page, 'Done').getByRole('link', { name: 'Piranesi' });
		await expect(card).toContainText('Susanna Clarke');
		const overflow = (): Promise<number> =>
			card.evaluate((element) => {
				const edge = element.getBoundingClientRect().right;
				const rights = Array.from(
					element.querySelectorAll('span'),
					(span) => span.getBoundingClientRect().right
				);
				return Math.max(...rights) - edge;
			});
		await expect.poll(overflow).toBeLessThanOrEqual(0);

		// The value in the text's color, as the title, never the muted one; the sizes are the visual suite's
		const color = (text: string | RegExp): Promise<string> =>
			card.getByText(text, { exact: true }).evaluate((element) => getComputedStyle(element).color);
		expect(await color(author)).toBe(await color(/^piranesi$/i));
	});
});
