import type { Page } from '@playwright/test';
import { editor, expect, sidebar, test, type TWorkspace } from './test';

/** Opens a page written with `text`, as the person's own */
async function openPage(page: Page, workspace: TWorkspace, text: string): Promise<void> {
	await workspace.write('Content.md', text);
	workspace.commit();
	await workspace.open(page);
	await sidebar(page).getByRole('button', { name: 'Content' }).click();
	await expect(editor(page)).toBeVisible();
}

test.describe('page content', () => {
	test('should colour a block from the block menu and keep its colour on Turn into', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Plain line\n\nOther line\n');
		await editor(page).getByText('Plain line').hover();
		await page.getByRole('button', { name: 'Drag to move, click for block actions' }).click();
		await page.getByRole('option', { name: 'Color' }).hover();
		const colors = page.getByRole('listbox', { name: 'Color' });
		await colors.getByRole('option', { name: 'Blue background' }).click();
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('Plain line {background=blue}\n\nOther line\n');
		await expect(editor(page).locator('[data-background="blue"]')).toHaveText('Plain line');

		// Turn into keeps the colour, and the menu's search finds colours
		await page.keyboard.press('Escape');
		await editor(page).getByText('Plain line').hover();
		await page.getByRole('button', { name: 'Drag to move, click for block actions' }).click();
		await page.keyboard.type('heading 2');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('## Plain line {background=blue}\n\nOther line\n');
		await editor(page).getByText('Other line').hover();
		await page.getByRole('button', { name: 'Drag to move, click for block actions' }).click();
		await page.keyboard.type('red text');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('## Plain line {background=blue}\n\nOther line {color=red}\n');
	});

	test('should format and colour selected text from the selection toolbar', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Water the tomatoes early.\n');
		const toolbar = page.getByRole('toolbar', { name: 'Format text' });
		await editor(page)
			.getByText('Water the tomatoes')
			.dblclick({ position: { x: 90, y: 10 } });
		await expect(toolbar).toBeVisible();
		await expect(toolbar.getByRole('button', { name: 'Turn into' })).toHaveText('Text');

		await toolbar.getByRole('button', { name: 'Color' }).click();
		await page
			.getByRole('listbox', { name: 'Color' })
			.getByRole('option', { name: 'Red text' })
			.click();
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('Water the [tomatoes]{color=red} early.\n');
		await expect(editor(page).locator('span[data-color="red"]')).toHaveText('tomatoes');

		// The selection stays, so bold applies to the same word; a background replaces the text colour
		await toolbar.getByRole('button', { name: 'Bold' }).click();
		await toolbar.getByRole('button', { name: 'Color' }).click();
		await page
			.getByRole('listbox', { name: 'Color' })
			.getByRole('option', { name: 'Yellow background' })
			.click();
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('Water the [**tomatoes**]{background=yellow} early.\n');

		// Clicking elsewhere hides it
		await editor(page).getByText('early.').click();
		await expect(toolbar).toBeHidden();
	});

	test('should change a callout’s emoji from the emoji picker', async ({ page, workspace }) => {
		await openPage(page, workspace, '> [!note] Water early\n> Before the sun is up.\n');
		const callout = editor(page).locator('.kioku-callout');
		await expect(callout.getByRole('button', { name: 'Change callout icon' })).toHaveText('💡');
		await callout.getByRole('button', { name: 'Change callout icon' }).click();
		await page.getByRole('searchbox', { name: 'Filter emoji' }).fill('seedling');
		await page.locator('button', { hasText: '🌱' }).first().click();
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('> [!note] Water early {icon=🌱}\n> Before the sun is up.\n');
		await expect(callout.getByRole('button', { name: 'Change callout icon' })).toHaveText('🌱');
	});

	test('should open a link row from anywhere on it with one click, without selecting it', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Intro\n\n[[Garden plan]]\n\nSee [[Welcome]] inline.\n');
		const row = editor(page).locator('.kioku-link-row');
		await expect(row).toHaveCount(1);
		await expect(row).toContainText('Garden plan');
		// The whole row highlights on hover
		const background = (): Promise<string> =>
			row.evaluate((element) => getComputedStyle(element).backgroundColor);
		const resting = await background();
		await row.hover();
		await expect.poll(background).not.toBe(resting);
		// Far right of the row, away from the link's text
		const box = await row.boundingBox();
		if (box == null) {
			throw new Error('No link row');
		}
		await page.mouse.click(box.x + box.width - 20, box.y + box.height / 2);
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Garden plan');
	});

	test('should separate a row page’s properties from its text with a rule', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Reading list' }).click();
		await page.locator('[data-row-title]', { hasText: 'Piranesi' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Piranesi');
		const add = page
			.getByRole('complementary', { name: 'Side peek' })
			.getByRole('button', { name: 'Add a property' });
		await expect(add).toBeVisible();
		const ruleBox = await page.locator('.kioku-properties > [role="separator"]').boundingBox();
		const addBox = await add.boundingBox();
		const textBox = await editor(page).boundingBox();
		if (ruleBox == null || addBox == null || textBox == null) {
			throw new Error('No properties');
		}
		// About 16px from Add a property to the rule, and from the rule to the page's text
		expect(Math.round(ruleBox.y - (addBox.y + addBox.height))).toBeGreaterThanOrEqual(14);
		expect(Math.round(textBox.y - ruleBox.y)).toBeGreaterThanOrEqual(14);
		expect(Math.round(textBox.y - ruleBox.y)).toBeLessThanOrEqual(24);

		// Add a property names it, then picks its type, written to database.yaml
		await add.click();
		await page.getByRole('textbox', { name: 'New property name' }).fill('Shelf');
		await page.getByRole('button', { name: 'Text' }).click();
		await expect.poll(() => workspace.read('Reading list/database.yaml')).toContain('Shelf');
	});
});
