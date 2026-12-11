import type { Locator, Page } from '@playwright/test';
import { expect, openDatabase, shownPane, test } from '../test';

const FILE = 'reading-list/database.yaml';

function yamlText(page: Page): Locator {
	return page.getByRole('textbox', { name: 'YAML text' });
}

function notSaved(page: Page): Locator {
	return page.getByRole('toolbar', { name: 'Not saved' });
}

/** Switches the open database to its YAML from its ⋯ menu */
async function editAsYaml(page: Page): Promise<void> {
	await page.getByRole('button', { name: 'Page actions' }).click();
	await page.getByRole('menuitem', { name: 'Edit as YAML' }).click();
	await expect(yamlText(page)).toBeFocused();
}

/** Replaces all of the text, as pasting a whole file does */
async function fill(page: Page, yaml: string): Promise<void> {
	await yamlText(page).fill(yaml);
}

function viewNamed(page: Page, name: string): Locator {
	return shownPane(page).getByRole('button', { name, exact: true });
}

test.describe('edit as YAML', () => {
	test("should edit a database's file as text from its menu and ⇧⌘\\, and show the edit in the database @smoke", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await editAsYaml(page);
		await expect(yamlText(page)).toContainText('name: All books');
		await expect(shownPane(page).getByRole('table')).toHaveCount(0);

		const before = await workspace.read(FILE);
		await fill(page, before.replace('name: Finished', 'name: Read'));
		await expect.poll(() => workspace.read(FILE)).toContain('name: Read\n');

		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(yamlText(page)).toHaveCount(0);
		await expect(viewNamed(page, 'Read')).toBeVisible();
		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(yamlText(page)).toContainText('name: Read');
	});

	test("should say what's wrong with YAML that doesn't read, leave the file as it was and keep the typing", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await editAsYaml(page);
		const before = await workspace.read(FILE);
		const broken = before.replace('options: [To read', 'options: ["To read');
		await fill(page, broken);
		await expect(notSaved(page)).toContainText("doesn't read as YAML");
		expect(await workspace.read(FILE)).toBe(before);

		// Left as it is, it is kept, and the toast goes back to it
		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(yamlText(page)).toHaveCount(0);
		await page.getByRole('button', { name: 'Edit as YAML' }).click();
		await expect(yamlText(page)).toContainText('options: ["To read');
		await expect(notSaved(page)).toBeVisible();
		expect(await workspace.read(FILE)).toBe(before);

		await fill(page, broken.replace('["To read', '["To read"'));
		await expect(notSaved(page)).toHaveCount(0);
		await expect.poll(() => workspace.read(FILE)).toContain('options: ["To read", Reading, Done]');
	});

	test('should take an outside edit made meanwhile into the text and the file', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await editAsYaml(page);
		const before = await workspace.read(FILE);
		await workspace.write(FILE, before.replace('name: Rating', 'name: Stars'));
		await expect(yamlText(page)).toContainText('name: Stars');
		await fill(
			page,
			before.replace('name: Rating', 'name: Stars').replace('name: Finished', 'name: Read')
		);
		await expect.poll(() => workspace.read(FILE)).toContain('name: Read\n');
		expect(await workspace.read(FILE)).toContain('name: Stars\n');
	});

	test('should rename the database to a title typed there once the mode is left', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await editAsYaml(page);
		const before = await workspace.read(FILE);
		await fill(page, before.replace('title: Reading list', 'title: Library'));
		await expect.poll(() => workspace.read(FILE)).toContain('title: Library\n');
		await page.keyboard.press('Meta+Shift+Backslash');
		await expect.poll(() => workspace.exists('library/database.yaml')).toBe(true);
		await expect(shownPane(page).getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
	});
});
