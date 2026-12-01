import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, sidebar, test } from './test';

// A 1×1 PNG
const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
	'base64'
);

test.describe('gallery', () => {
	test('should preview a card’s first image or first lines, and keep Card preview and Card size in the view', async ({
		page,
		playground
	}) => {
		const ada = await playground.read('People/Ada Example.md');
		await playground.write(
			'People/Ada Example.md',
			`${ada}\n![Portrait](Ada%20Example/portrait.png)\n`
		);
		await fs.mkdir(path.join(playground.root, 'People/Ada Example'), { recursive: true });
		await fs.writeFile(path.join(playground.root, 'People/Ada Example/portrait.png'), PNG);
		const bo = await playground.read('People/Bo Sample.md');
		await playground.write('People/Bo Sample.md', `${bo}\n# Notes\n\nMet at the **conference**.\n`);
		playground.commit();
		await playground.open(page);
		await sidebar(page).getByRole('button', { name: 'People', exact: true }).click();
		await page.getByRole('button', { name: 'Add a view' }).click();
		await page.getByRole('menuitem', { name: 'Gallery' }).click();
		await page.getByRole('textbox', { name: 'View name' }).press('Enter');

		// Page content by default, as in Notion: the first image, else the first lines
		const card = (name: string) => page.getByRole('link', { name, exact: true });
		await expect(card('Ada Example').locator('img')).toBeVisible();
		await expect(card('Bo Sample')).toContainText('Met at the conference.');

		await page.getByRole('button', { name: /^Gallery/ }).click();
		await page.getByRole('menuitem', { name: /Card preview/ }).hover();
		await page.getByRole('menuitemradio', { name: 'None' }).click();
		await expect(card('Ada Example').locator('img')).toHaveCount(0);
		await expect.poll(() => playground.read('People/database.yaml')).toContain('preview: none');

		await page.getByRole('button', { name: /^Gallery/ }).click();
		await page.getByRole('menuitem', { name: /Card size/ }).hover();
		await page.getByRole('menuitemradio', { name: 'Large' }).click();
		await expect.poll(() => playground.read('People/database.yaml')).toContain('card_size: large');
	});
});
