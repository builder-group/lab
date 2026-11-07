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

test.describe('a copy of unsaved work', () => {
	const openFresh = async (page: Page): Promise<void> => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
	};

	test('should be offered after the page is gone, and come back as unsaved work', async ({ context }) => {
		const first = await context.newPage();
		await openFresh(first);
		await addPart(first, 'battery', [300, 300]);
		const placed = await placedCount(first);
		// One copy is on its way within this time
		await first.waitForTimeout(5600);
		await first.close();

		const next = await context.newPage();
		await openFresh(next);
		await expect(next.getByTestId('recovery-notice')).toBeVisible();
		expect(await placedCount(next)).toBe(0);
		await next.getByTestId('recovery-restore').click();
		await expect.poll(() => placedCount(next)).toBe(placed);
		await expect(next.getByTestId('document-name')).toContainText('Edited');
		await expect(next.getByTestId('recovery-notice')).toHaveCount(0);

		// Saving is the end of it, so the next launch offers nothing
		await next.keyboard.press('Meta+s');
		await expect(next.getByTestId('document-name')).not.toContainText('Edited');
		const last = await context.newPage();
		await next.close();
		await openFresh(last);
		await last.waitForTimeout(300);
		await expect(last.getByTestId('recovery-notice')).toHaveCount(0);
	});

	test('should not be offered while another window is still working on it, and go once discarded', async ({ context }) => {
		const first = await context.newPage();
		await openFresh(first);
		await addPart(first, 'battery', [300, 300]);
		await first.waitForTimeout(5600);

		const second = await context.newPage();
		await openFresh(second);
		await second.waitForTimeout(300);
		await expect(second.getByTestId('recovery-notice')).toHaveCount(0);

		await first.close();
		await second.reload();
		await expect(second.getByTestId('recovery-notice')).toBeVisible();
		await second.getByTestId('recovery-discard').click();
		await expect(second.getByTestId('recovery-notice')).toHaveCount(0);
		await second.reload();
		await second.waitForTimeout(300);
		await expect(second.getByTestId('recovery-notice')).toHaveCount(0);
	});
});
