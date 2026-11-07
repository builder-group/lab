import { expect, test, type Page } from '@playwright/test';
import { canvasOn, canvasState, openWith } from './helpers/seed';

const CANVAS: Record<'light' | 'dark', string> = { light: 'rgb(255, 255, 255)', dark: 'rgb(28, 28, 30)' };

async function selectBatteryWithThePointer(page: Page): Promise<void> {
	const canvas = canvasOn(page);
	const point = await canvas.screen(150, 100);
	await page.mouse.click(point.x, point.y);
	await expect.poll(async () => (await canvasState(page)).selection).toEqual([{ kind: 'placement', id: 'one' }]);
}

const painted = (page: Page, testId: string): Promise<string> =>
	page.getByTestId(testId).first().evaluate((element) => getComputedStyle(element).stroke);

test.describe('light and dark', () => {
	for (const scheme of ['light', 'dark'] as const) {
		test(`should paint the canvas and the selection in ${scheme}, following the system`, async ({ page }) => {
			await page.emulateMedia({ colorScheme: scheme });
			await openWith(page, [{ id: 'one', part: 'battery', x: 0, y: 0 }]);
			await selectBatteryWithThePointer(page);

			await expect(page.locator('html')).toHaveAttribute('data-scheme', scheme);
			const canvasBackground = await page.locator('main > div').first().evaluate((element) => getComputedStyle(element).backgroundColor);
			expect(canvasBackground).toBe(CANVAS[scheme]);
			expect(await painted(page, 'selection-core')).not.toBe(await painted(page, 'selection-casing'));
		});
	}

	test('should change with the system, with nothing to set', async ({ page }) => {
		await page.emulateMedia({ colorScheme: 'light' });
		await openWith(page, []);
		await page.emulateMedia({ colorScheme: 'dark' });
		await expect(page.locator('html')).toHaveAttribute('data-scheme', 'dark');
	});
});
