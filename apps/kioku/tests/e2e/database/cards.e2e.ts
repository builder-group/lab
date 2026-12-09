import type { Page } from '@playwright/test';
import { box, expect, openDatabase, test, type TWorkspace } from '../test';

// The reading list with a property of each kind the cards show, as a gallery and a board showing them all
const SCHEMA = `title: Reading list
properties:
  - name: Status
    type: select
    options: [To read, Reading, Done]
  - name: Author
    type: text
  - name: Rating
    type: number
  - name: Genre
    type: multi_select
    options: [Fiction, Essays]
  - name: Started
    type: date
  - name: Owned
    type: checkbox

views:
  - name: All books
  - name: Covers
    type: gallery
    preview: none
    columns: [Author, Rating, Status, Genre, Started, Owned]
  - name: Shelf
    type: board
    group_by: Status
    columns: [Author, Rating, Genre, Started, Owned]
`;

async function openCards(page: Page, workspace: TWorkspace, view: string): Promise<void> {
	await workspace.write('reading-list/database.yaml', SCHEMA);
	await workspace.write(
		'reading-list/piranesi.md',
		'---\ntitle: Piranesi\nStatus: Done\nAuthor: Susanna Clarke\nRating: 5\nGenre: [Fiction]\nStarted: 2026-11-30\nOwned: true\n---\n'
	);
	// Without an author, a rating, genres or a day, and not owned
	await workspace.write(
		'reading-list/four-thousand-weeks.md',
		'---\ntitle: Four Thousand Weeks\nStatus: To read\n---\n'
	);
	workspace.commit('Show the cards');
	await workspace.open(page);
	await openDatabase(page, 'Reading list');
	await page.getByRole('button', { name: view }).click();
}

/** Checks the two books' cards, the one without values showing `shownOfEmpty` of them */
async function expectCards(page: Page, shownOfEmpty: number): Promise<void> {
	const card = (name: string) => page.getByRole('link', { name, exact: true });

	// Each value in the view's order, as the table draws it: text, a number, chips and a day, then the box and its name
	const full = card('Piranesi');
	await expect(full).toContainText('Susanna Clarke');
	await expect(full).toContainText('5');
	await expect(full).toContainText('Fiction');
	await expect(full).toContainText('Nov 30, 2026');
	await expect(full.getByRole('checkbox', { name: 'Owned' })).toBeChecked();
	await expect(full).toContainText('Owned');

	// Empty values leave no line, while an unticked checkbox still shows, as Notion's does
	const empty = card('Four Thousand Weeks');
	await expect(empty.getByRole('checkbox', { name: 'Owned' })).not.toBeChecked();
	await expect(empty.locator('[data-property]')).toHaveCount(shownOfEmpty);
	await expect(empty.locator('[data-property="Author"]')).toHaveCount(0);
	await expect(empty.locator('[data-property="Rating"]')).toHaveCount(0);

	// Notion's rows: 10px between the values' lines, 18px at its 16px body, so 28 apart
	const author = await box(full.locator('[data-property="Author"]'));
	const rating = await box(full.locator('[data-property="Rating"]'));
	const line = await full.evaluate((element) => {
		const probe = document.createElement('div');
		probe.style.height = 'var(--content-card-line)';
		element.append(probe);
		const height = probe.getBoundingClientRect().height;
		probe.remove();
		return height;
	});
	expect(rating.y - author.y).toBeCloseTo(10 + line, 0);
}

test.describe('card properties', () => {
	test('should show a gallery card’s values by type, hiding empty ones but an unticked checkbox, as Notion’s cards do', async ({
		page,
		workspace
	}) => {
		await openCards(page, workspace, 'Covers');
		// The status and the box on the card without values
		await expectCards(page, 2);
	});

	test('should show a board card’s values by type, hiding empty ones but an unticked checkbox, as Notion’s cards do', async ({
		page,
		workspace
	}) => {
		await openCards(page, workspace, 'Shelf');
		// Only the box, its column saying its status
		await expectCards(page, 1);
	});

	test('should tick a checkbox on a card in place, without opening it, and take it back with ⌘Z, as Notion does', async ({
		page,
		workspace
	}) => {
		await openCards(page, workspace, 'Shelf');
		const card = page.getByRole('link', { name: 'Four Thousand Weeks', exact: true });
		const box = card.getByRole('checkbox', { name: 'Owned' });
		const file = 'reading-list/four-thousand-weeks.md';

		await box.click();
		await expect(box).toBeChecked();
		await expect.poll(() => workspace.read(file)).toContain('Owned: true');
		// The card stays where it is, its page not opened
		await expect(page.getByRole('complementary', { name: 'Side peek' })).toHaveCount(0);

		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.read(file)).not.toContain('Owned: true');
		await expect(box).not.toBeChecked();
	});

	test('should edit a card’s value in place from a click on it, a click beside it opening the page, as Notion does', async ({
		page,
		workspace
	}) => {
		await openCards(page, workspace, 'Covers');
		const card = page.getByRole('link', { name: 'Piranesi', exact: true });
		const file = 'reading-list/piranesi.md';

		// An option opens its picker over the value, as the table's cell does
		await card.locator('[data-property="Status"]').click();
		await page.getByRole('option', { name: 'Reading' }).click();
		await expect.poll(() => workspace.read(file)).toContain('Status: Reading');
		await page.keyboard.press('Escape');
		await expect(page.getByRole('complementary', { name: 'Side peek' })).toHaveCount(0);

		// A number in a box over it, Enter saving it
		await card.locator('[data-property="Rating"]').click();
		await page.getByRole('textbox', { name: 'Rating' }).fill('4');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read(file)).toContain('Rating: 4');
		await expect(page.getByRole('complementary', { name: 'Side peek' })).toHaveCount(0);

		// Beside a value the card is the card's, which opens its page
		const row = await box(card.locator('[data-property="Author"]'));
		const edge = await box(card);
		await page.mouse.click(edge.x + edge.width - 12, row.y + row.height / 2);
		await expect(page.getByRole('complementary', { name: 'Side peek' })).toBeVisible();
	});
});
