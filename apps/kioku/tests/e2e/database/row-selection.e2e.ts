import type { Locator, Page } from '@playwright/test';
import {
	box,
	clickOnHover,
	expect,
	linkedView,
	openDatabase,
	sidebar,
	tableRow,
	test,
	titled,
	type TWorkspace
} from '../test';

/*
 * Selecting several rows, as Notion does: a table's checkboxes in its gutter, the header's box, Shift- and ⌘-click, a
 * rectangle from the empty margin, and the cards of a board, a list and a gallery by ⌘- and Shift-click, with one
 * floating bar of actions and one alert before Backspace moves several to Trash. A view is one concept wherever it
 * shows, so the table's run on a database's page, in an inline database and in a linked view.
 */

const PEOPLE = ['Ada Example', 'Bo Sample', 'Cleo Writer'];

// Where a view shows, and how a test's name says it
const PLACES = [
	['page', 'on the database’s page'],
	['inline database', 'in an inline database in a page'],
	['linked view', 'in a linked view']
] as const;

/** Shows the People database's table in `place`: on its page, as an inline database or as a linked view in a page */
async function showPeople(
	page: Page,
	playground: TWorkspace,
	place: (typeof PLACES)[number][0]
): Promise<void> {
	if (place !== 'page') {
		const block =
			place === 'linked view'
				? linkedView('All people', 'people')
				: '```kioku.view@1\ndatabase: people\n```\n';
		await playground.write('shelf.md', titled('Shelf', `Intro\n\n${block}`));
		playground.commit('Show the people');
	}
	await playground.open(page);
	if (place === 'page') {
		await openDatabase(page, 'People');
	} else {
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
	}
	await expect(tableRow(page, PEOPLE[2] ?? '')).toBeVisible();
}

function rowBox(page: Page, title: string): Locator {
	return page.getByRole('checkbox', { name: `Select ${title}`, exact: true });
}

function bar(page: Page): Locator {
	return page.getByRole('toolbar', { name: 'Selected pages' });
}

test.describe('row selection', () => {
	for (const [place, where] of PLACES) {
		test(`should select rows by their checkboxes, the header’s box, Shift- and ⌘-click, and let go with Escape, ${where}`, async ({
			page,
			playground
		}) => {
			await showPeople(page, playground, place);
			const [ada = '', bo = '', cleo = ''] = PEOPLE;

			// A hovered row shows its box in the gutter, and a click on it selects the row
			await expect(rowBox(page, ada)).toHaveCount(0);
			await clickOnHover(tableRow(page, ada), rowBox(page, ada));
			await expect(bar(page)).toContainText('1 selected');
			// Then every row shows its box
			await expect(rowBox(page, cleo)).toBeVisible();

			// Shift-click spans from the one ticked last, ⌘-click takes one out
			await rowBox(page, cleo).click({ modifiers: ['Shift'] });
			await expect(bar(page)).toContainText('3 selected');
			await rowBox(page, bo).click({ modifiers: ['Meta'] });
			await expect(bar(page)).toContainText('2 selected');
			await expect(rowBox(page, bo)).not.toBeChecked();
			await expect(rowBox(page, cleo)).toBeChecked();

			// Escape lets go
			await page.keyboard.press('Escape');
			await expect(bar(page)).toBeHidden();

			// The header's box selects every row shown, and lets go of them
			const all = page.getByRole('checkbox', { name: 'Select all' });
			await clickOnHover(page.getByRole('columnheader').first(), all);
			await expect(bar(page)).toContainText('3 selected');
			await all.click();
			await expect(bar(page)).toBeHidden();
		});

		test(`should select the rows a rectangle from the margin crosses, ${where}`, async ({
			page,
			playground
		}) => {
			await showPeople(page, playground, place);
			const [ada = '', bo = ''] = PEOPLE;
			const first = await box(tableRow(page, ada));
			const second = await box(tableRow(page, bo));
			// From the gutter left of the rows, clear of the hovered row's + and ⋮⋮, down across the first two rows
			const x = first.x - 6;
			await page.mouse.move(x, first.y + 4);
			await page.mouse.down();
			await page.mouse.move(x - 10, first.y + 20, { steps: 4 });
			await page.mouse.move(x - 10, second.y + second.height / 2, { steps: 4 });
			await expect(page.locator('[data-slot="marquee"]')).toBeVisible();
			await page.mouse.up();
			await expect(bar(page)).toContainText('2 selected');
			await expect(page.locator('[data-slot="marquee"]')).toHaveCount(0);
			await expect(rowBox(page, ada)).toBeChecked();
			await expect(rowBox(page, bo)).toBeChecked();
			// The keys act on what it selected
			await page.keyboard.press('Escape');
			await expect(bar(page)).toBeHidden();
		});
	}

	test('should ask in an alert before Backspace moves several rows to Trash, and bring them back as one step', async ({
		page,
		playground
	}) => {
		await showPeople(page, playground, 'page');
		const [ada = '', bo = ''] = PEOPLE;
		await clickOnHover(tableRow(page, ada), rowBox(page, ada));
		await rowBox(page, bo).click({ modifiers: ['Shift'] });
		await expect(bar(page)).toContainText('2 selected');

		// Cancel keeps both, and the selection
		await page.keyboard.press('Backspace');
		const alert = page.getByRole('alertdialog', { name: 'Move 2 pages to Trash?' });
		await expect(alert.getByRole('button', { name: 'Move to Trash' })).toBeFocused();
		await alert.getByRole('button', { name: 'Cancel' }).click();
		await expect(alert).toBeHidden();
		expect(await playground.exists('people/ada-example.md')).toBe(true);
		await expect(bar(page)).toContainText('2 selected');

		// Return moves both
		await page.keyboard.press('Backspace');
		await expect(alert).toBeVisible();
		await page.keyboard.press('Enter');
		await expect.poll(() => playground.exists('people/ada-example.md')).toBe(false);
		await expect.poll(() => playground.exists('people/bo-sample.md')).toBe(false);
		await expect(bar(page)).toBeHidden();
		await page.getByRole('grid', { name: 'Pages' }).focus();
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.exists('people/ada-example.md')).toBe(true);
		await expect.poll(() => playground.exists('people/bo-sample.md')).toBe(true);
	});

	test('should duplicate and move selected rows from the bar’s ⋯, each one step of ⌘Z', async ({
		page,
		playground
	}) => {
		await showPeople(page, playground, 'page');
		const [ada = '', bo = ''] = PEOPLE;
		await clickOnHover(tableRow(page, ada), rowBox(page, ada));
		await rowBox(page, bo).click({ modifiers: ['Shift'] });

		await bar(page).getByRole('button', { name: 'More actions' }).click();
		const menu = page.getByRole('menu', { name: 'Row actions' });
		await menu.getByRole('menuitem', { name: 'Duplicate' }).click();
		await expect.poll(() => playground.exists('people/ada-example-2.md')).toBe(true);
		await expect.poll(() => playground.exists('people/bo-sample-2.md')).toBe(true);
		await page.getByRole('grid', { name: 'Pages' }).focus();
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.exists('people/ada-example-2.md')).toBe(false);
		await expect.poll(() => playground.exists('people/bo-sample-2.md')).toBe(false);

		// Move to… takes both to another page
		await bar(page).getByRole('button', { name: 'More actions' }).click();
		await menu.getByRole('menuitem', { name: 'Move to…' }).click();
		const move = page.getByRole('dialog', { name: 'Move to' });
		await move.getByRole('textbox').fill('Playground');
		await move
			.getByRole('option', { name: /^Playground/ })
			.first()
			.click();
		await expect.poll(() => playground.exists('people/ada-example.md')).toBe(false);
		await expect.poll(() => playground.exists('playground/ada-example.md')).toBe(true);
		await expect.poll(() => playground.exists('playground/bo-sample.md')).toBe(true);
	});

	test('should select a board’s cards by ⌘- and Shift-click and a rectangle in its empty area, with the same bar', async ({
		page,
		workspace
	}) => {
		const board = linkedView(
			'Board',
			'reading-list',
			'type: board',
			'group_by:',
			'  property: Status'
		);
		await workspace.write('shelf.md', titled('Shelf', board));
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		const cards = page.locator('[data-board-card][data-row-path]');
		await expect(cards.first()).toBeVisible();
		const names = await cards.evaluateAll((all) =>
			all.map((card) => card.getAttribute('aria-label') ?? '')
		);
		const [first = '', second = ''] = names;
		const card = (name: string): Locator => page.getByRole('link', { name, exact: true });

		// ⌘-click picks a card rather than opening it, and ⌘-click again lets go of it
		await card(first).click({ modifiers: ['Meta'] });
		await expect(bar(page)).toContainText('1 selected');
		await expect(card(first)).toHaveAttribute('data-selected', '');
		await expect(page.getByRole('complementary', { name: 'Side peek' })).toHaveCount(0);
		await card(second).click({ modifiers: ['Meta'] });
		await expect(bar(page)).toContainText('2 selected');
		await card(second).click({ modifiers: ['Meta'] });
		await expect(bar(page)).toContainText('1 selected');

		// Shift-click spans as the board lists its cards
		await card(names[2] ?? '').click({ modifiers: ['Shift'] });
		await expect(bar(page)).toContainText('3 selected');
		await page.keyboard.press('Escape');
		await expect(bar(page)).toBeHidden();

		// A rectangle from the board's empty gap between the first two columns, across the first column's first card
		const column = await box(page.locator('[data-board-column]').first());
		const firstCard = await box(
			page
				.locator('[data-board-column]')
				.first()
				.locator('[data-board-card][data-row-path]')
				.first()
		);
		const start = { x: column.x + column.width + 5, y: column.y + 4 };
		await page.mouse.move(start.x, start.y);
		await page.mouse.down();
		await page.mouse.move(start.x - 20, start.y + 10, { steps: 3 });
		await page.mouse.move(column.x + column.width / 2, firstCard.y + firstCard.height / 2, {
			steps: 3
		});
		await page.mouse.up();
		await expect(bar(page)).toContainText('1 selected');
	});

	for (const layout of ['list', 'gallery'] as const) {
		test(`should select a ${layout}’s rows by ⌘- and Shift-click, with the same bar`, async ({
			page,
			playground
		}) => {
			const view = linkedView('People', 'people', `type: ${layout}`);
			await playground.write('shelf.md', titled('Shelf', `Intro\n\n${view}`));
			playground.commit('Show the people');
			await playground.open(page);
			await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
			const [ada = '', , cleo = ''] = PEOPLE;
			const item = (name: string): Locator => page.locator(`[data-row-path][aria-label="${name}"]`);
			await expect(item(cleo)).toBeVisible();

			// On the title, clear of the properties' own buttons
			const title = { x: 40, y: 14 };
			await item(ada).click({ modifiers: ['Meta'], position: title });
			await expect(bar(page)).toContainText('1 selected');
			await expect(item(ada)).toHaveAttribute('data-selected', '');
			await item(cleo).click({ modifiers: ['Shift'], position: title });
			await expect(bar(page)).toContainText('3 selected');
			await page.keyboard.press('Escape');
			await expect(bar(page)).toBeHidden();
		});
	}
});
