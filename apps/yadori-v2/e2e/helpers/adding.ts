import { expect, type Page } from '@playwright/test';

/** Opens the add panel with its key and searches */
export async function searchToAdd(page: Page, query: string): Promise<void> {
	await page.locator('[data-testid=canvas]').waitFor();
	await page.keyboard.press('a');
	const field = page.getByTestId('add-search');
	await expect(field).toBeFocused();
	await field.fill(query);
}

/** The best match for a search, dragged out to this spot on the canvas, in pixels from its corner, then nothing selected */
export async function addPart(page: Page, query: string, at: [number, number]): Promise<void> {
	await searchToAdd(page, query);
	const tile = page.getByTestId('add-result').first();
	await expect(tile).toBeVisible();
	const canvas = await page.getByTestId('canvas').boundingBox();
	const box = await tile.boundingBox();
	if (canvas == null || box == null) {
		throw new Error('No canvas');
	}
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 2 });
	await page.mouse.down();
	await page.mouse.move(canvas.x + at[0], canvas.y + at[1], { steps: 4 });
	await page.mouse.up();
	await page.keyboard.press('Escape');
}

/** The best match for a search onto the parts list, not placed */
export async function addToList(page: Page, query: string): Promise<void> {
	await searchToAdd(page, query);
	const tile = page.getByTestId('add-result').first();
	await tile.hover();
	await tile.getByTestId('add-to-list').click();
	await page.keyboard.press('Escape');
}

/** Scrolls the add panel with the wheel until this shelf comes into view, then presses it */
export async function openShelf(page: Page, name: string | RegExp): Promise<void> {
	const shelf = page.getByTestId('add-shelf').filter({ hasText: name });
	const panel = await page.getByTestId('add-panel').boundingBox();
	await page.mouse.move((panel?.x ?? 0) + 100, (panel?.y ?? 0) + 200);
	for (let scrolled = 0; scrolled < 40 && (await shelf.count()) === 0; scrolled += 1) {
		await page.mouse.wheel(0, 300);
		await page.waitForTimeout(40);
	}
	await shelf.scrollIntoViewIfNeeded();
	await shelf.click();
}

/** Holds a roll from the sidebar */
export async function holdRoll(page: Page, materialId: string): Promise<void> {
	await page.locator(`[data-testid=roll][data-material="${materialId}"]`).click();
}

/** The development switch's other side, from the first paint, for what the tray and the Catalog tab have to go on doing */
export async function useTray(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const stored = JSON.parse(window.localStorage.getItem('yadori.appearance') ?? '{}') as Record<string, unknown>;
		window.localStorage.setItem('yadori.appearance', JSON.stringify({ ...stored, adding: 'tray' }));
	});
}
