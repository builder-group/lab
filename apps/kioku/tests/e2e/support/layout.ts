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
 * Records `locator`'s box on every frame the window draws from the pointer's next release, for a drag that commits on
 * release: what was under the pointer as it was let go stays, with no frame of the old state in between. Call before
 * `mouse.up()`; the returned function stops and answers the boxes, the first the frame right after the release.
 */
export async function recordAfterRelease(locator: Locator): Promise<() => Promise<TBox[]>> {
	const handle = await locator.elementHandle();
	if (handle == null) {
		throw new Error('Not on screen');
	}
	const frames = await handle.evaluateHandle((element) => {
		const boxes: { x: number; y: number; width: number; height: number }[] = [];
		const state = { boxes, isDone: false };
		const tick = (): void => {
			if (state.isDone) {
				return;
			}
			const { x, y, width, height } = element.getBoundingClientRect();
			boxes.push({ x, y, width, height });
			requestAnimationFrame(tick);
		};
		window.addEventListener('pointerup', () => requestAnimationFrame(tick), {
			capture: true,
			once: true
		});
		return state;
	});
	return async () => {
		const boxes = await frames.evaluate((state) => {
			state.isDone = true;
			return state.boxes;
		});
		if (!boxes.length) {
			throw new Error('No frame drawn since the release');
		}
		return boxes;
	};
}
