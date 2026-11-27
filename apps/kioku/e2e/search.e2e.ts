import { expect, test } from './test';

test.describe('command palette', () => {
	test('should find a page by its title and by text inside it', async ({ page, workspace }) => {
		await workspace.open(page);
		const title = page.getByRole('textbox', { name: 'Page title' });
		const palette = page.getByRole('dialog', { name: 'Command palette' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });

		await page.keyboard.press('Meta+k');
		await search.fill('garden');
		await expect(palette.getByRole('button', { name: /^Garden plan/ })).toBeVisible();
		await search.press('Enter');
		await expect(palette).toBeHidden();
		await expect(title).toHaveValue('Garden plan');

		// Only the page's text has this word, so the index finds it by full-text search
		await page.keyboard.press('Meta+k');
		await search.fill('marmalade');
		await palette.getByRole('button', { name: /^Welcome.*marmalade/ }).click();
		await expect(title).toHaveValue('Welcome');
	});
});
