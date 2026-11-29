import { expect, test } from './test';

test.describe('command palette', () => {
	test('should find a page by its title and by text inside it', async ({ page, workspace }) => {
		await workspace.open(page);
		const title = page.getByRole('textbox', { name: 'Page title' });
		const palette = page.getByRole('dialog', { name: 'Search' });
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

	test('should rank a title prefix above a word prefix and a substring', async ({
		page,
		workspace
	}) => {
		for (const name of ['Spill notes', 'Rapid pilot', 'Pillow fort']) {
			await workspace.write(`${name}.md`, 'Notes.\n');
		}
		workspace.commit();
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });

		await page.keyboard.press('Meta+k');
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('pil');
		const pages = palette.getByRole('group', { name: 'Pages' }).getByRole('button');
		await expect(pages).toHaveCount(3);
		await expect(pages.nth(0)).toHaveAccessibleName(/^Pillow fort/);
		await expect(pages.nth(1)).toHaveAccessibleName(/^Rapid pilot/);
		await expect(pages.nth(2)).toHaveAccessibleName(/^Spill notes/);
	});

	test('should list a page once and leave out pages only their parent matches', async ({
		page,
		lifeos
	}) => {
		await lifeos.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });

		await page.keyboard.press('Meta+k');
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('pillars');
		await expect(
			palette.getByRole('group', { name: 'Pages' }).getByRole('button', { name: /^Pillars/ })
		).toBeVisible();
		await expect(palette.getByRole('button', { name: /^Pillars/ })).toHaveCount(1);
		// The rows of Pillars, such as Health, don't match "pillars" themselves
		await expect(palette.getByRole('group', { name: 'In Pillars' })).toBeHidden();
		await expect(palette.getByRole('button', { name: /^Health/ })).toBeHidden();
	});

	test('should rank Pillars first for "pil" and leave out scattered letters', async ({
		page,
		lifeos
	}) => {
		await lifeos.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });

		await page.keyboard.press('Meta+k');
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('pil');
		const results = palette.getByRole('button');
		await expect(results.first()).toHaveAccessibleName(/^Pillars/);
		// "In page text" arrives last, from the index
		await expect(palette.getByRole('group', { name: 'In page text' })).toBeVisible();
		const top = await results.evaluateAll((buttons) =>
			buttons.slice(0, 3).map((b) => b.textContent ?? '')
		);
		expect(top.join('\n')).not.toContain('Progressive overload');
		await expect(palette.getByRole('button', { name: /^Progressive overload/ })).toBeHidden();
	});

	test('should find Source control by what it shows, such as "chang"', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });

		await page.keyboard.press('Meta+k');
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('chang');
		await palette
			.getByRole('group', { name: 'Commands' })
			.getByRole('button', { name: /^Source control/ })
			.click();
		await expect(palette).toBeHidden();
		await expect(page.getByRole('region', { name: 'Changes', exact: true })).toBeVisible();
	});
});
