import type { Locator, Page } from '@playwright/test';

export interface TBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

/**
 * Where an element is on screen, failing when it isn't shown. A check of where things are reads it inside
 * `expect.poll`, so a layout still settling after a resize, an open or a scroll passes once it settles.
 */
export async function box(locator: Locator): Promise<TBox> {
	const found = await locator.boundingBox();
	if (found == null) {
		throw new Error('Not on screen');
	}
	return found;
}

export function overlaps(a: TBox, b: TBox): boolean {
	return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * A page's normal column, `--w-page-column`: the width a docked side surface leaves the page beside it at the least.
 * Read from the window, so a check compares with the column rather than with a number of pixels.
 */
export async function pageColumn(page: Page): Promise<number> {
	return page.evaluate(() =>
		Number.parseFloat(
			getComputedStyle(document.documentElement).getPropertyValue('--w-page-column')
		)
	);
}
