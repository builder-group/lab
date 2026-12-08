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

/**
 * Whether every list that scrolls inside `popup` shows only whole rows: each row it shows is whole, and nothing of the
 * next one shows in the list's bottom inset, which the list keeps empty. Measured unscaled, since a popup scales in as
 * it opens.
 */
export function showsWholeRows(popup: Locator): Promise<boolean> {
	return popup.evaluate((surface) => {
		const boxes = [surface, ...surface.querySelectorAll('*')].filter((element) => {
			const { overflowY } = getComputedStyle(element);
			return (
				(overflowY === 'auto' || overflowY === 'scroll') &&
				element.scrollHeight > element.clientHeight + 1
			);
		});
		return boxes.every((list) => {
			const box = list.getBoundingClientRect();
			// The bottom inset a list clips, `inset(0px 0px 5px)`
			const clip = (getComputedStyle(list).clipPath.match(/[\d.]+/g) ?? []).map(Number);
			const bottom = box.bottom - (clip.length >= 3 ? (clip[2] ?? 0) : 0);
			return [...list.querySelectorAll('.list-row, [role="option"]')].every((row) => {
				const shown = row.getBoundingClientRect();
				const visible = Math.min(shown.bottom, bottom) - Math.max(shown.top, box.top);
				return visible <= 0.5 || visible >= shown.height - 0.5;
			});
		});
	});
}
