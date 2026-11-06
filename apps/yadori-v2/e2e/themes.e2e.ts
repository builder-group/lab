import { expect, test, type Page } from '@playwright/test';
import { canvasOn, canvasState, openWith } from './helpers/seed';

const CANVAS: Record<string, Record<string, string>> = {
	native: { light: 'rgb(255, 255, 255)', dark: 'rgb(28, 28, 30)' },
	grounded: { light: 'rgb(247, 247, 241)', dark: 'rgb(24, 28, 23)' },
	neutral: { light: 'rgb(255, 255, 255)', dark: 'rgb(23, 23, 23)' }
};

async function selectBatteryWithThePointer(page: Page): Promise<void> {
	const canvas = canvasOn(page);
	const point = await canvas.screen(150, 100);
	await page.mouse.click(point.x, point.y);
	await expect.poll(async () => (await canvasState(page)).selection).toEqual([{ kind: 'placement', id: 'one' }]);
}

const painted = (page: Page, testId: string): Promise<string> =>
	page.getByTestId(testId).first().evaluate((element) => getComputedStyle(element).stroke);

test.describe('themes', () => {
	test('should start on Native Mac and offer the others behind a marked switch', async ({ page }) => {
		await openWith(page, []);
		const box = page.getByTestId('theme-switch');
		await expect(box).toContainText('Dev');
		await expect(page.getByLabel('Theme')).toHaveValue('native');
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'native');
	});

	for (const theme of Object.keys(CANVAS)) {
		for (const scheme of ['light', 'dark']) {
			test(`should repaint the canvas and the selection in ${theme} ${scheme}`, async ({ page }) => {
				await openWith(page, [{ id: 'one', part: 'battery', x: 0, y: 0 }]);
				await page.getByLabel('Theme').selectOption(theme);
				await page.getByLabel('Light or dark').selectOption(scheme);
				await selectBatteryWithThePointer(page);

				await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
				await expect(page.locator('html')).toHaveAttribute('data-scheme', scheme);
				const canvasBackground = await page.locator('main > div').first().evaluate((element) => getComputedStyle(element).backgroundColor);
				expect(canvasBackground).toBe(CANVAS[theme]?.[scheme]);
				expect(await painted(page, 'selection-core')).not.toBe(await painted(page, 'selection-casing'));
			});
		}
	}

	test('should keep the chosen theme across a reload', async ({ page }) => {
		await openWith(page, []);
		await page.getByLabel('Theme').selectOption('grounded');
		await page.getByLabel('Light or dark').selectOption('dark');
		await page.reload();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'grounded');
		await expect(page.locator('html')).toHaveAttribute('data-scheme', 'dark');
		await expect(page.getByLabel('Theme')).toHaveValue('grounded');
	});
});
