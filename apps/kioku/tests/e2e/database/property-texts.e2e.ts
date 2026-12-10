import type { Locator, Page } from '@playwright/test';
import {
	box,
	cell,
	clickOnHover,
	expect,
	openDatabase,
	openPage,
	sidebar,
	tabPane,
	test
} from '../test';

const BOOK = 'reading-list/piranesi.md';

/** The day, as a mention is written */
function isoToday(): string {
	return new Date().toLocaleDateString('sv');
}

/** The text being typed in a property named Author */
function authorField(page: Page): Locator {
	return page.getByRole('textbox', { name: 'Author' });
}

/** The title of the page in the tab */
function openedTitle(page: Page): Locator {
	return tabPane(page).getByRole('textbox', { name: 'Page title' });
}

function mentions(page: Page): Locator {
	return page.getByRole('listbox', { name: 'Mention' });
}

test.describe('text properties', () => {
	test('should mention a day and a page in a cell with the menu a page’s text has, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await (await cell(page, 'Piranesi', 'Author')).click();

		// `@` opens the menu; Escape closes it and leaves the text being typed, as it is
		await page.keyboard.type(' @');
		// Whole, past the cell's field
		await expect(mentions(page).getByRole('option', { name: 'Garden plan' })).toBeInViewport();
		await page.keyboard.type('tod');
		await expect(mentions(page).getByRole('option', { name: 'Today' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(mentions(page)).toBeHidden();
		await expect(authorField(page)).toBeFocused();
		for (let i = 0; i < '@tod'.length; i++) {
			await page.keyboard.press('Backspace');
		}

		// Enter picks in the menu and keeps the value without it
		await page.keyboard.type('@tod');
		await expect(mentions(page).getByRole('option', { name: 'Today' })).toBeVisible();
		await page.keyboard.press('Enter');
		await page.keyboard.type('and [[garden');
		await page
			.getByRole('listbox', { name: 'Link to page' })
			.getByRole('option', { name: 'Garden plan' })
			.click();
		await expect(authorField(page)).toHaveText('Susanna Clarke @Today and Garden plan ');
		await page.keyboard.press('Enter');

		const author = await cell(page, 'Piranesi', 'Author');
		await expect(author).toHaveText('Susanna Clarke @Today and Garden plan');
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeFocused();
		const value = `Author: Susanna Clarke @${isoToday()} and [[garden-plan]]`;
		await expect.poll(() => workspace.read(BOOK)).toContain(`${value}\n`);

		// Typed on, its mention and link stay what they were, and one step of ⌘Z takes the edit back
		await author.click();
		await expect(authorField(page)).toHaveText('Susanna Clarke @Today and Garden plan');
		await page.keyboard.type('!');
		await page.keyboard.press('Escape');
		await expect.poll(() => workspace.read(BOOK)).toContain(`${value}!\n`);
		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.read(BOOK)).toContain(`${value}\n`);
	});

	test('should type and show a mention on a row’s page, whose link opens with a click', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const row = page.getByRole('row').filter({ hasText: 'Piranesi' });
		await clickOnHover(row, row.getByRole('button', { name: 'Open', exact: true }));
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		const author = peek.locator('[data-property="Author"]');
		await author.click();
		await page.keyboard.type(', see [[garden');
		await page
			.getByRole('listbox', { name: 'Link to page' })
			.getByRole('option', { name: 'Garden plan' })
			.click();
		// Left by a press elsewhere, it is kept
		await peek.getByRole('textbox', { name: 'Page title' }).click();
		await expect
			.poll(() => workspace.read(BOOK))
			.toContain('Author: Susanna Clarke, see [[garden-plan]]\n');
		await author.getByRole('link', { name: 'Garden plan' }).click();
		await expect(openedTitle(page)).toHaveText('Garden plan');
	});

	test('should keep text that only looks like a mention or a link as it was typed', async ({
		page,
		workspace
	}) => {
		const typed = 'C:\\temp *not* [[]] ana@example.com #1';
		await workspace.write(BOOK, `---\ntitle: Piranesi\nAuthor: '${typed}'\n---\n`);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const author = await cell(page, 'Piranesi', 'Author');
		await expect(author).toHaveText(typed);
		await author.click();
		await expect(authorField(page)).toHaveText(typed);
		await page.keyboard.type('2');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read(BOOK)).toContain(`Author: '${typed}2'\n`);

		// A number has no mentions
		await (await cell(page, 'Piranesi', 'Rating')).click();
		await page.keyboard.type('@tod');
		await expect(mentions(page)).toBeHidden();
	});

	test('should hold a mention and a link in a page outside a database too, its link following a rename', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\nup: "[[welcome]]"\n---\nTomatoes.\n'
		);
		workspace.commit();
		await openPage(page, workspace, 'Garden plan');
		await page.keyboard.press('Meta+Shift+i');
		const up = page
			.getByRole('complementary', { name: 'Page panel' })
			.locator('[data-property="up"]');
		await expect(up.getByRole('link', { name: 'Welcome' })).toBeVisible();

		// Beside the link, which a click opens
		const { width, height } = await box(up);
		await up.click({ position: { x: width - 4, y: height / 2 } });
		await page.keyboard.type(' by @tom');
		await expect(mentions(page).getByRole('option', { name: 'Tomorrow' })).toBeVisible();
		await page.keyboard.press('Enter');
		await page.keyboard.press('Escape');
		await expect(up).toHaveText('Welcome by @Tomorrow');

		const row = sidebar(page).getByRole('treeitem', { name: 'Welcome' });
		await clickOnHover(row, row.getByRole('button', { name: 'More' }));
		await page.getByRole('menuitem', { name: 'Rename' }).click();
		await page.keyboard.type('Start here');
		await page.keyboard.press('Enter');
		await expect(up).toHaveText('Start here by @Tomorrow');
		await expect
			.poll(() => workspace.read('garden-plan.md'))
			.toMatch(/^up: "?\[\[start-here\]\] by @\d{4}-\d{2}-\d{2}"?$/m);
	});
});
