import type { Page } from '@playwright/test';
import { expect, sidebar, test } from './test';

async function openRow(page: Page, title: string, modifiers: 'Meta'[] = []): Promise<void> {
	const row = page.getByRole('row').filter({ hasText: title });
	await row.hover();
	await row.getByRole('button', { name: 'Open', exact: true }).click({ modifiers });
}

test.describe('row peek', () => {
	test('should open a row in a side peek, edit it, move with the arrows and close with Escape', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Reading list' }).click();
		await page.getByRole('columnheader', { name: 'Rating' }).getByRole('button').click();
		await page.getByRole('button', { name: 'Sort descending' }).click();

		// A row opens beside its view, which stays usable, like Notion's default for tables
		await openRow(page, 'Piranesi');
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('Piranesi');
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		await expect(page.getByRole('row').filter({ hasText: 'Piranesi' })).toHaveAttribute(
			'data-peeked',
			''
		);

		// Its text and properties edit like the page's own
		await peek.getByRole('textbox', { name: 'Page text' }).click();
		await page.keyboard.type('Reread the statues.');
		await expect
			.poll(() => workspace.read('Reading list/Piranesi.md'))
			.toContain('Reread the statues.');

		// ↓ and ↑ move through the view's rows in its order once the keys are out of the text
		await peek.getByRole('button', { name: 'Next page' }).click();
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('The Dispossessed');
		await page.keyboard.press('ArrowDown');
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue(
			'Four Thousand Weeks'
		);
		await page.keyboard.press('ArrowUp');
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('The Dispossessed');

		await page.keyboard.press('Escape');
		await expect(peek).toBeHidden();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
	});

	test('should switch to a center peek for the view and open a full page with ⌘', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Reading list' }).click();

		await openRow(page, 'Piranesi');
		await page.getByRole('button', { name: 'Switch peek mode' }).click();
		await page.getByRole('menuitemradio', { name: 'Center peek' }).click();
		const center = page.getByRole('dialog', { name: 'Center peek' });
		await expect(center.getByRole('textbox', { name: 'Page title' })).toHaveValue('Piranesi');
		await expect
			.poll(() => workspace.read('Reading list/database.yaml'))
			.toMatch(/- name: All books\n\s+open: center_peek/);
		await page.keyboard.press('Escape');
		await expect(center).toBeHidden();

		// The view now opens its rows in the center
		await openRow(page, 'The Dispossessed');
		await expect(center.getByRole('textbox', { name: 'Page title' })).toHaveValue(
			'The Dispossessed'
		);
		await page.keyboard.press('Escape');

		// ⌘-click opens the full page in a tab of its own, as links do
		await openRow(page, 'Piranesi', ['Meta']);
		await expect(page.getByRole('tab', { name: 'Piranesi' })).toBeVisible();
		await expect(center).toBeHidden();
	});
});
