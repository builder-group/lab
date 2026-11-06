import { expect, test, type Page } from '@playwright/test';
import { addPart } from './helpers/adding';

/** Nothing a person made goes away without their saying so. */

async function start(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
}

const placedCount = (page: Page): Promise<number> => page.evaluate(() => Object.keys(window.__yadori.document().placements).length);

test.describe('an example', () => {
	test('should be offered on a blank project and open there', async ({ page }) => {
		await start(page);
		await page.getByTestId('start-from-example').click();
		await expect.poll(() => placedCount(page)).toBeGreaterThan(8);
	});

	test('should not be offered on an empty canvas of a project with work in it', async ({ page }) => {
		await start(page);
		await addPart(page, 'battery', [300, 300]);
		await addPart(page, 'fuse', [500, 300]);
		const before = await placedCount(page);
		await page.getByTestId('canvas-add').click();
		await expect(page.getByTestId('empty-add')).toBeVisible();
		await expect(page.getByTestId('start-from-example')).toHaveCount(0);
		expect(await placedCount(page)).toBe(before);
		await expect(page.getByTestId('document-name')).toContainText('Edited');
	});

	test('should not come back when everything has been deleted, as Undo can still bring it all back', async ({ page }) => {
		await start(page);
		await addPart(page, 'battery', [300, 300]);
		await page.getByTestId('canvas').click({ position: { x: 700, y: 500 } });
		await page.keyboard.press('Meta+a');
		await page.keyboard.press('Backspace');
		await expect.poll(() => placedCount(page)).toBe(0);
		await expect(page.getByTestId('empty-add')).toBeVisible();
		await expect(page.getByTestId('start-from-example')).toHaveCount(0);
		await page.keyboard.press('Meta+z');
		await expect.poll(() => placedCount(page)).toBe(1);
	});
});

test.describe('the web view', () => {
	test('should not offer its own menu, with its Reload, anywhere but in a field', async ({ page }) => {
		await start(page);
		const isWebMenuKept = (selector: string): Promise<boolean> =>
			page.evaluate((target) => {
				const element = document.querySelector(target);
				return element?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) ?? false;
			}, selector);
		expect(await isWebMenuKept('[data-testid=sidebar]')).toBe(false);
		expect(await isWebMenuKept('[data-testid=title-bar]')).toBe(false);
		expect(await isWebMenuKept('[data-testid=right-slot]')).toBe(false);

		await page.keyboard.press('a');
		await expect(page.getByTestId('add-search')).toBeFocused();
		expect(await isWebMenuKept('[data-testid=add-search]')).toBe(true);
	});
});
