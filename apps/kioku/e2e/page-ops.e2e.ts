import fs from 'node:fs/promises';
import path from 'node:path';
import { editor, expect, sidebar, test } from './test';

/*
 * Renaming and moving pages as one Rust op with what belongs to them, links that more than one page fits, and
 * titles unique within a database. See `pages::rename` and `pages::resolve`.
 */
test.describe('page ops', () => {
	test('should rename a page with its folder of images and subpages, and a template with its default', async ({
		page,
		workspace
	}) => {
		for (const folder of ['Lisbon', 'Templates/Reading list']) {
			await fs.mkdir(path.join(workspace.root, folder), { recursive: true });
		}
		await workspace.write('Lisbon.md', '![Beach](Lisbon/beach.png)\n\nSee [[Lisbon/Day 1]].\n');
		await workspace.write('Lisbon/beach.png', 'png');
		await workspace.write('Lisbon/Day 1.md', 'Trams up the hill.\n');
		await workspace.write('Plans.md', 'Off to [[Lisbon]] in spring.\n');
		await workspace.write('kioku.yaml', 'kioku: workspace@1\nfavorites:\n  - Lisbon.md\n');
		await workspace.write('Templates/Reading list/Book.md', '---\nStatus: To read\n---\n');
		const schema = await workspace.read('Reading list/database.yaml');
		await workspace.write('Reading list/database.yaml', `${schema}\ntemplates:\n  default: Book\n`);
		workspace.commit();
		await workspace.open(page);

		await sidebar(page).getByRole('treeitem', { name: 'Lisbon', exact: true }).first().click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveValue('Lisbon');
		await title.fill('Porto');
		await title.press('Enter');

		// The page, its folder and what points at them move as one
		await expect.poll(() => workspace.exists('Porto/Day 1.md')).toBe(true);
		expect(await workspace.exists('Porto/beach.png')).toBe(true);
		expect(await workspace.exists('Lisbon')).toBe(false);
		expect(await workspace.read('Porto.md')).toBe(
			'![Beach](Porto/beach.png)\n\nSee [[Porto/Day 1]].\n'
		);
		expect(await workspace.read('Plans.md')).toBe('Off to [[Porto]] in spring.\n');
		expect(await workspace.read('kioku.yaml')).toBe(
			'kioku: workspace@1\nfavorites:\n  - Porto.md\n'
		);
		const favorites = sidebar(page).getByRole('tree', { name: 'Favorites' });
		await expect(favorites.getByRole('treeitem', { name: 'Porto' })).toBeVisible();
		await expect(editor(page)).toContainText('Day 1');

		// A renamed template stays its database's default
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		await page.getByRole('menuitem', { name: 'More for Book' }).click();
		await page.getByRole('menuitem', { name: 'Edit' }).click();
		await expect(title).toHaveValue('Book');
		await title.fill('Novel');
		await title.press('Enter');
		await expect
			.poll(() => workspace.read('Reading list/database.yaml'))
			.toContain('templates:\n  default: Novel\n');
		expect(await workspace.exists('Templates/Reading list/Novel.md')).toBe(true);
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
		await row.hover();
		await row.getByRole('button', { name: 'More' }).click();
		await page.getByRole('menuitem', { name: 'Rename' }).click();
		await page.keyboard.type('Vegetable plan');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('Vegetable plan.md')).toBe(true);
		await expect
			.poll(() => workspace.read('Welcome.md'))
			.toContain('\n\n[[Vegetable plan|Beds]]\n');
		await expect(editor(page).getByRole('link', { name: 'Beds' })).toBeVisible();
		expect(await workspace.read('Welcome.md')).not.toContain('Garden plan');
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

	test('should refuse a title the database already has, saying so under the title', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page
			.getByRole('grid', { name: 'Pages' })
			.getByRole('button', { name: 'Piranesi' })
			.first()
			.click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveValue('Piranesi');

		// Titles are compared without case or accents, as links match them
		await title.fill('the dispossessed');
		await title.press('Enter');
		await expect(page.getByRole('alert')).toHaveText(
			'Reading list already has a page called The Dispossessed. Titles in a database are unique, without case or accents, so choose another name.'
		);
		await expect(title).toHaveValue('Piranesi');
		expect(await workspace.exists('Reading list/Piranesi.md')).toBe(true);

		await title.fill('Piranesi (2020)');
		await expect(page.getByRole('alert')).toBeHidden();
		await title.press('Enter');
		await expect.poll(() => workspace.exists('Reading list/Piranesi (2020).md')).toBe(true);
	});
});
