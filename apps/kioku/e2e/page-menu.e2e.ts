import type { Locator, Page } from '@playwright/test';
import { clickOnHover, editor, expect, sidebar, test, toggle, type TWorkspace } from './test';

/*
 * The page's ⋯ menu, like Notion's: Copy link, Full width and Lock page kept in the page's frontmatter, Find in page
 * and who edited the page last. See `shell/TopBar.tsx` and `page/page-settings.ts`.
 */
test.describe('page menu', () => {
	test('should widen a page to the panel with Full width, kept in its frontmatter', async ({
		page,
		workspace
	}) => {
		const text = '---\nicon: 🌿\n---\nBeds by the fence.\n';
		await openPage(page, workspace, 'Garden notes', text);
		const narrow = await widthOf(page);

		await page.getByRole('button', { name: 'Page actions' }).click();
		await page.getByRole('menuitemcheckbox', { name: 'Full width' }).click();
		await expect
			.poll(() => workspace.read('Garden notes.md'))
			.toBe('---\nicon: 🌿\nfull_width: true\n---\nBeds by the fence.\n');
		await page.keyboard.press('Escape');
		await expect.poll(() => widthOf(page)).toBeGreaterThan(narrow + 100);

		// Read from the file: written by another app, and kept after a reload
		await page.reload();
		await expect(editor(page)).toContainText('Beds by the fence.');
		await expect.poll(() => widthOf(page)).toBeGreaterThan(narrow + 100);
		await page.getByRole('button', { name: 'Page actions' }).click();
		const fullWidth = page.getByRole('menuitemcheckbox', { name: 'Full width' });
		await expect(fullWidth).toHaveAttribute('aria-checked', 'true');
		await fullWidth.click();
		await expect.poll(() => workspace.read('Garden notes.md')).toBe(text);
		await page.keyboard.press('Escape');
		await expect.poll(() => widthOf(page)).toBe(narrow);
	});

	test('should keep a locked page from edits until it is unlocked', async ({ page, workspace }) => {
		const text = 'Beds by the fence.\n';
		await openPage(page, workspace, 'Garden notes', text);
		await page.getByRole('button', { name: 'Page actions' }).click();
		await page.getByRole('menuitemcheckbox', { name: 'Lock page' }).click();
		await expect
			.poll(() => workspace.read('Garden notes.md'))
			.toBe('---\nlocked: true\n---\nBeds by the fence.\n');
		await page.keyboard.press('Escape');

		// Its text and title can't be changed, nor the page deleted from its menu
		await expect(editor(page)).toHaveAttribute('contenteditable', 'false');
		await expect(page.getByRole('textbox', { name: 'Page title' })).toBeHidden();
		await page.getByRole('button', { name: 'Page actions' }).click();
		await expect(page.getByRole('menuitem', { name: 'Move to Trash' })).toBeDisabled();
		await page.keyboard.press('Escape');

		// "Locked" after the crumbs unlocks it, as in Notion
		await page.getByRole('button', { name: 'Locked' }).click();
		await expect.poll(() => workspace.read('Garden notes.md')).toBe(text);
		await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
		await editor(page).getByText('Beds by the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Tulips.');
		await expect.poll(() => workspace.read('Garden notes.md')).toBe('Beds by the fence. Tulips.\n');
	});

	test('should find text in the page and step through its matches', async ({ page, workspace }) => {
		const text = [
			'Plant the apple tree.',
			'Water the apple tree.',
			toggle('Later', 'Pick an apple.')
		].join('\n\n');
		await openPage(page, workspace, 'Orchard', `${text}\n`);
		await editor(page).getByText('Plant the apple tree.').click();

		await page.keyboard.press('Meta+f');
		const find = page.getByRole('search', { name: 'Find in page' });
		await find.getByRole('textbox').fill('APPLE');
		// Not in the closed toggle, and the caret's page isn't changed
		await expect(find).toContainText('1/2');
		await page.keyboard.press('Enter');
		await expect(find).toContainText('2/2');
		await page.keyboard.press('Enter');
		await expect(find).toContainText('1/2');

		// Opening the toggle finds what is in it
		await editor(page).locator('[data-kind="toggle"] > .kk-lead').click();
		await expect(find).toContainText('/3');
		await find.getByRole('textbox').fill('pear');
		await expect(find).toContainText('No matches');
		await find.getByRole('textbox').press('Escape');
		await expect(find).toBeHidden();
		expect(await workspace.read('Orchard.md')).toBe(`${text}\n`);

		// The page's menu opens it too
		await page.getByRole('button', { name: 'Page actions' }).click();
		await page.getByRole('menuitem', { name: 'Find in page' }).click();
		await expect(find.getByRole('textbox')).toBeFocused();
	});

	test("should copy a page's link, which pastes into another page as a link to it", async ({
		page,
		workspace
	}) => {
		// Records what the page copies, since WebKit's clipboard can't be read in tests
		await page.addInitScript(() => {
			const copied: string[] = [];
			Object.assign(window, { copied });
			Object.defineProperty(navigator, 'clipboard', {
				value: { writeText: (text: string) => Promise.resolve(void copied.push(text)) }
			});
		});
		await workspace.write('Plans.md', 'Next spring:\n');
		await openPage(page, workspace, 'Garden notes', 'Beds by the fence.\n');

		await page.getByRole('button', { name: 'Page actions' }).click();
		// Who edited it last, at the menu's foot
		await expect(page.getByRole('note', { name: 'Last edited' })).toContainText('You');
		await page.getByRole('menuitem', { name: 'Copy link' }).click();
		const link = await page.evaluate(() => (window as unknown as { copied: string[] }).copied[0]);
		expect(link).toBe(`file://${encodeURI(`${workspace.root}/Garden notes.md`)}`);

		await sidebar(page).getByRole('treeitem', { name: 'Plans' }).click();
		await editor(page).getByText('Next spring:').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' ');
		await editor(page).evaluate((element, text) => {
			const data = new DataTransfer();
			data.setData('text/plain', text);
			element.dispatchEvent(
				new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
			);
		}, link);
		await expect.poll(() => workspace.read('Plans.md')).toBe('Next spring: [[Garden notes]]\n');
	});

	test('should offer the same page actions from the sidebar, the page and a database, with their shortcuts', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Garden notes', 'Beds.\n');
		const shared = [
			'Copy link',
			'Duplicate',
			'Open in new tab',
			'Move to…',
			'Version history',
			'Move to Trash'
		];

		// The open page's ⋯
		await page.getByRole('button', { name: 'Page actions' }).click();
		for (const name of shared) {
			await expect(page.getByRole('menuitem', { name: new RegExp(`^${name}`) })).toBeVisible();
		}
		await expect(page.getByRole('menuitem', { name: /^Move to…/ })).toContainText('⇧⌘P');
		await page.keyboard.press('Escape');

		// The sidebar row's ⋯ adds its own, with Notion's keys
		const row = sidebar(page).getByRole('treeitem', { name: 'Garden notes', exact: true });
		await clickOnHover(row, row.getByRole('button', { name: 'More' }));
		for (const name of [
			...shared.filter((n) => n !== 'Version history'),
			'Rename',
			'Open in side peek',
			'Add to Favorites'
		]) {
			await expect(page.getByRole('menuitem', { name: new RegExp(`^${name}`) })).toBeVisible();
		}
		await expect(page.getByRole('menuitem', { name: /^Rename/ })).toContainText('⇧⌘R');
		await page.keyboard.press('Escape');

		// A database's ⋯ is the same list, Copy link rather than Copy path, and Duplicate copies its views and rows
		await sidebar(page).getByRole('treeitem', { name: 'Reading list', exact: true }).click();
		await page.getByRole('button', { name: 'Page actions' }).click();
		for (const name of shared) {
			await expect(page.getByRole('menuitem', { name: new RegExp(`^${name}`) })).toBeVisible();
		}
		await expect(page.getByRole('menuitem', { name: /^Copy path/ })).toHaveCount(0);
		await page.getByRole('menuitem', { name: /^Duplicate/ }).click();
		// Its title numbered as its folder's name is
		await expect(page.getByRole('heading', { name: 'Reading list 2' })).toBeVisible();
		await expect
			.poll(() => workspace.read('reading-list-2/piranesi.md'))
			.toBe(await workspace.read('reading-list/piranesi.md'));
		expect(await workspace.read('reading-list-2/database.yaml')).toBe(
			(await workspace.read('reading-list/database.yaml')).replace(
				'title: Reading list\n',
				'title: Reading list 2\n'
			)
		);
	});

	test('should search with ⌘P, move with ⌘⇧P, rename with ⌘⇧R and open the parent with ⌘⇧U, as in Notion', async ({
		page,
		workspace
	}) => {
		await workspace.write('Trips.md', 'Where we went.\n');
		await workspace.write('Trips/Lisbon.md', 'Trams.\n');
		workspace.commit();
		await workspace.open(page);
		await page.keyboard.press('Meta+p');
		const palette = page.getByRole('dialog').filter({ has: page.getByRole('combobox') });
		await page.keyboard.type('Lisbon');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Lisbon');
		await expect(palette).toBeHidden();

		await page.keyboard.press('Meta+Shift+u');
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Trips');

		await page.keyboard.press('Meta+Shift+p');
		await expect(page.getByRole('dialog', { name: 'Move to' })).toBeVisible();
		await page.keyboard.press('Escape');

		// In its sidebar row, as Notion's rename does
		await page.keyboard.press('Meta+Shift+r');
		const rename = sidebar(page).getByRole('textbox');
		await expect(rename).toBeFocused();
		await page.keyboard.type('Journeys');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('Journeys.md')).toBe(true);
	});

	test('should search the menu’s actions, run one with Enter and give the caret back after Escape', async ({
		page,
		workspace
	}) => {
		const text = 'Beds by the fence.\n';
		await openPage(page, workspace, 'Garden notes', text);
		await editor(page).getByText('Beds by the fence.').click();
		const trigger = page.getByRole('button', { name: 'Page actions' });

		// Like Notion's: a search field with the caret, shortcuts beside actions that have one, Move to Trash
		await trigger.click();
		const search = page.getByRole('combobox', { name: 'Search actions' });
		await expect(search).toBeFocused();
		await expect(page.getByRole('menuitem', { name: /^Find in page/ })).toContainText('⌘F');
		await expect(page.getByRole('menuitem', { name: 'Move to Trash' })).toBeVisible();

		// Typing narrows the actions to the matches, the first highlighted, and Enter runs it
		await page.keyboard.type('wid');
		await expect(page.getByRole('menuitemcheckbox')).toHaveCount(1);
		await expect(page.getByRole('menuitem')).toHaveCount(0);
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('Garden notes.md'))
			.toBe(`---\nfull_width: true\n---\n${text}`);
		await expect(page.getByRole('menuitemcheckbox', { name: 'Full width' })).toHaveAttribute(
			'aria-checked',
			'true'
		);

		// Escape closes it, and the ⋯ button keeps no focus ring
		await page.keyboard.press('Escape');
		await expect(search).toBeHidden();
		await expect(trigger).not.toBeFocused();
		await expect(editor(page)).toBeFocused();
	});

	test('should give focus back after Escape with a ring only when the menu was reached by keyboard', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Garden notes', 'Beds by the fence.\n');
		const row = sidebar(page).getByRole('treeitem', { name: 'Garden notes', exact: true });
		const trigger = page.getByRole('button', { name: 'Page actions' });
		const hasRing = (locator: Locator): Promise<boolean> =>
			locator.evaluate((element) => element.matches(':focus-visible'));

		// By mouse: the row clicked before gets focus back, without a ring, as Notion shows none
		await expect(row).toBeFocused();
		await trigger.click();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('combobox', { name: 'Search actions' })).toBeHidden();
		await expect(row).toBeFocused();
		expect(await hasRing(row)).toBe(false);

		// By keyboard: Tab to ⋯ and Enter, and Escape gives it back its ring
		for (let i = 0; i < 40 && !(await trigger.evaluate((e) => e === document.activeElement)); i++) {
			await page.keyboard.press('Tab');
		}
		await expect(trigger).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('combobox', { name: 'Search actions' })).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(trigger).toBeFocused();
		expect(await hasRing(trigger)).toBe(true);
	});
});

/** Writes a page with `text`, saves it in a version and opens it from the sidebar */
async function openPage(
	page: Page,
	workspace: TWorkspace,
	title: string,
	text: string
): Promise<void> {
	await workspace.write(`${title}.md`, text);
	workspace.commit();
	await workspace.open(page);
	await sidebar(page).getByRole('treeitem', { name: title, exact: true }).click();
	await expect(editor(page)).toBeVisible();
}

/** How wide the page's text is */
async function widthOf(page: Page): Promise<number> {
	return Math.round((await editor(page).boundingBox())?.width ?? 0);
}
