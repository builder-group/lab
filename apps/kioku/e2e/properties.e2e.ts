import type { Page } from '@playwright/test';
import { expect, sidebar, test } from './test';

const SCHEMA = 'Reading list/database.yaml';

function header(page: Page, name: string): ReturnType<Page['getByRole']> {
	return page.getByRole('columnheader', { name, exact: true }).getByRole('button');
}

test.describe('property menu', () => {
	test("should colour and reorder options in Edit property, like Notion's", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Reading list' }).click();
		await header(page, 'Status').click();
		await page.getByRole('button', { name: 'Edit property' }).click();

		await page.getByRole('button', { name: 'Edit Reading' }).click();
		await page.getByRole('button', { name: 'Blue' }).click();
		await expect.poll(() => workspace.read(SCHEMA)).toContain('{ name: Reading, color: blue }');
		await page.getByRole('button', { name: 'Back from Status' }).click();

		// Done dragged by its handle above To read
		const handle = page.getByLabel('Move Done');
		const box = await handle.boundingBox();
		if (box == null) {
			throw new Error('The handle is not on screen');
		}
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width / 2, box.y - 60, { steps: 6 });
		await page.mouse.up();
		await expect
			.poll(async () => {
				const text = await workspace.read(SCHEMA);
				return text.indexOf('Done') < text.indexOf('To read');
			})
			.toBe(true);
	});

	test('should wrap, insert, duplicate, hide and delete from a column header', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Reading list' }).click();
		const yaml = (): Promise<string> => workspace.read(SCHEMA);

		await header(page, 'Author').click();
		await page.getByRole('button', { name: 'Wrap content' }).click();
		await expect.poll(yaml).toMatch(/- name: All books\n[\s\S]*wrap:\n\s+- Author/);

		await header(page, 'Author').click();
		await page.getByRole('button', { name: 'Insert left' }).click();
		await expect.poll(yaml).toContain('- name: Property\n    type: text');
		await expect
			.poll(yaml)
			.toMatch(/columns:\n\s+- Status\n\s+- Property\n\s+- Author\n\s+- Rating/);
		await expect(page.getByRole('columnheader', { name: 'Property', exact: true })).toBeVisible();

		await header(page, 'Rating').click();
		await page.getByRole('button', { name: 'Duplicate property' }).click();
		await expect.poll(yaml).toContain('- name: Rating 2\n    type: number');
		await expect(page.getByRole('columnheader', { name: 'Rating 2' })).toBeVisible();

		await header(page, 'Rating 2').click();
		await page.getByRole('button', { name: 'Delete property' }).click();
		await expect.poll(yaml).not.toContain('Rating 2');

		await header(page, 'Author').click();
		await page.getByRole('button', { name: 'Hide', exact: true }).click();
		await expect(page.getByRole('columnheader', { name: 'Author' })).toBeHidden();
		await expect.poll(yaml).toMatch(/columns:\n\s+- Status\n\s+- Property\n\s+- Rating\n/);
	});

	test('should add a property from the type grid, Enter taking the type typed', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Reading list' }).click();
		await page.getByRole('button', { name: 'Add a property' }).click();
		await page.getByRole('textbox', { name: 'New property name' }).fill('Date');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read(SCHEMA)).toContain('- name: Date\n    type: date');
	});
});
