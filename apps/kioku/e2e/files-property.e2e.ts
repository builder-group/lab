import type { Page } from '@playwright/test';
import { expect, settled, sidebar, test } from './test';

async function openDatabase(page: Page, name: string): Promise<void> {
	await sidebar(page).getByRole('treeitem', { name, exact: true }).click();
	await expect(page.getByRole('heading', { name })).toBeVisible();
}

test.describe('Files & media', () => {
	test('should add a Files & media property, upload a file beside the row and link a web address', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		await page.getByRole('button', { name: 'Add a property' }).click();
		await page.getByRole('textbox', { name: 'New property name' }).fill('Files');
		await page.getByRole('button', { name: 'Files & media' }).click();
		await expect
			.poll(() => playground.read('People/database.yaml'))
			.toContain('  - name: Files\n    type: files\n');
		await page.keyboard.press('Escape');
		await expect(page.getByRole('columnheader', { name: 'Files' })).toBeVisible();
		const headers = (await page.getByRole('columnheader').allInnerTexts()).map((t) => t.trim());
		const cell = page
			.getByRole('row')
			.filter({ hasText: 'Ada Example' })
			.locator('td')
			.nth(headers.indexOf('Files'));
		await cell.click();
		await expect(page.getByRole('button', { name: 'Add a file or image' })).toBeVisible();
		await page.getByLabel('Upload a file').setInputFiles({
			name: 'ticket.pdf',
			mimeType: 'application/pdf',
			buffer: Buffer.from('%PDF-1.4\n')
		});
		// Copied beside the row, as a pasted image is, and named by its path from the row's folder
		await expect.poll(() => playground.exists('People/Ada Example/ticket.pdf')).toBe(true);
		await expect
			.poll(() => playground.read('People/Ada Example.md'))
			.toContain('Files: [Ada Example/ticket.pdf]');

		await page.getByRole('textbox', { name: 'Paste a link' }).fill('https://example.com/plan.png');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => playground.read('People/Ada Example.md'))
			.toContain('Files: [Ada Example/ticket.pdf, https://example.com/plan.png]');
		await page.keyboard.press('Escape');
		await expect(cell.getByRole('button', { name: 'Open ticket.pdf' })).toBeVisible();
		await expect(cell.getByRole('button', { name: 'Open plan.png' })).toBeVisible();

		// Opened from the keyboard, the editor's focus is on the link field, so Enter removes nothing
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('textbox', { name: 'Paste a link' })).toBeFocused();
		await page.keyboard.press('Enter');
		await page.keyboard.press('Escape');
		await settled(page);
		expect(await playground.read('People/Ada Example.md')).toContain(
			'Files: [Ada Example/ticket.pdf, https://example.com/plan.png]'
		);
	});
});
