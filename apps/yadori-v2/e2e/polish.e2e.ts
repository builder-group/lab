import { expect, test, type Page } from '@playwright/test';
import { openManyFindings } from './helpers/many-findings';

/** What keeps a drawing with a lot wrong readable, and the small things someone used to Figma expects. */

async function atZoom(page: Page, zoom: number): Promise<void> {
	await page.evaluate((value) => {
		window.__yadoriCanvas.setCamera({ x: 30, y: 30, zoom: value });
	}, zoom);
	await page.waitForTimeout(250);
}

test.describe('marks of checks on the canvas', () => {
	test('should stay small at rest and keep off the drawings, at every zoom', async ({ page }) => {
		await openManyFindings(page);
		for (const zoom of [0.25, 0.5, 1]) {
			await atZoom(page, zoom);
			await expect(page.getByTestId('check-pin-words')).toHaveCount(0);
			const overlaps = await page.evaluate(() => {
				const stage = document.querySelector('[data-testid=canvas]')?.getBoundingClientRect();
				const camera = window.__yadoriCanvas.$camera.value;
				const scene = window.__yadoriCanvas.$scene.value;
				const parts = (scene?.placements ?? []).map((item) => ({
					left: (stage?.x ?? 0) + camera.x + item.placement.x * camera.zoom,
					top: (stage?.y ?? 0) + camera.y + item.placement.y * camera.zoom,
					right: (stage?.x ?? 0) + camera.x + (item.placement.x + item.shape.width) * camera.zoom,
					bottom: (stage?.y ?? 0) + camera.y + (item.placement.y + item.shape.height) * camera.zoom
				}));
				return [...document.querySelectorAll('[data-testid=check-pin] > span > span')].filter((mark) => {
					const box = mark.getBoundingClientRect();
					return parts.some((part) => box.left < part.right && box.right > part.left && box.top < part.bottom && box.bottom > part.top);
				}).length;
			});
			expect(overlaps).toBe(0);
		}
	});

	test('should show a problem at rest and keep a question for when the checks are open', async ({ page }) => {
		await openManyFindings(page);
		await atZoom(page, 0.5);
		await expect(page.locator('[data-testid=check-pin][data-severity=error]').first()).toBeVisible();
		await expect(page.locator('[data-testid=check-pin][data-severity=not-verified]')).toHaveCount(0);

		await page.getByTestId('checks-button').click();
		await expect(page.locator('[data-testid=check-pin][data-severity=not-verified]').first()).toBeVisible();
	});

	test('should say its words on hover, and open the check on a press', async ({ page }) => {
		await openManyFindings(page);
		await atZoom(page, 0.5);
		const pin = page.locator('[data-testid=check-pin][data-severity=error]').first();
		await pin.hover();
		await expect(page.getByTestId('check-pin-words')).toHaveCount(1);
		await pin.click();
		await expect(page.getByTestId('checks-panel')).toBeVisible();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value.length)).toBe(1);
	});

	test('should collapse as the view zooms out, and a press on a collapsed mark zooms in', async ({ page }) => {
		await openManyFindings(page);
		await atZoom(page, 0.5);
		const marksAtHalf = await page.getByTestId('check-pin').count();
		await atZoom(page, 0.1);
		const cluster = page.getByTestId('check-pin-cluster').first();
		await expect(cluster).toBeVisible();
		expect(await page.getByTestId('check-pin').count()).toBeLessThan(marksAtHalf);
		await cluster.click();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$camera.value.zoom)).toBeGreaterThan(0.1);
	});
});
