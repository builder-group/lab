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

/**
 * Fails when doing `act` moves or resizes any of `targets`: their boxes are read before, then again once the window's
 * animations have finished, and each edge must match within `tolerance` px. The failure names the target and the edge
 * that moved, and by how much. A hover in `act` moves the pointer in steps, as a person's does.
 */
export async function expectStill(
	page: Page,
	targets: Record<string, Locator>,
	act: () => Promise<void>,
	options?: { tolerance?: number }
): Promise<void> {
	await expectStillWhile(page, targets, [act], options);
}

/** `expectStill` over a sequence, such as hovers over several rows: one first reading, compared after each step */
export async function expectStillWhile(
	page: Page,
	targets: Record<string, Locator>,
	steps: (() => Promise<void>)[],
	options?: { tolerance?: number }
): Promise<void> {
	const tolerance = options?.tolerance ?? 0.5;
	await motionSettled(page);
	const before = await boxes(targets);
	for (const [index, step] of steps.entries()) {
		await step();
		await motionSettled(page);
		const after = await boxes(targets);
		const moved: string[] = [];
		for (const [name, was] of Object.entries(before)) {
			const now = after[name];
			if (now == null || was == null) {
				continue;
			}
			for (const edge of ['top', 'right', 'bottom', 'left'] as const) {
				const by = edgeOf(now, edge) - edgeOf(was, edge);
				if (Math.abs(by) > tolerance) {
					moved.push(`${name}'s ${edge} by ${by.toFixed(1)}px`);
				}
			}
		}
		if (moved.length > 0) {
			throw new Error(`After step ${String(index + 1)}, moved: ${moved.join(', ')}`);
		}
	}
}

async function boxes(targets: Record<string, Locator>): Promise<Record<string, TBox>> {
	const read: Record<string, TBox> = {};
	for (const [name, locator] of Object.entries(targets)) {
		read[name] = await box(locator);
	}
	return read;
}

function edgeOf(at: TBox, edge: 'top' | 'right' | 'bottom' | 'left'): number {
	return edge === 'top'
		? at.y
		: edge === 'left'
			? at.x
			: edge === 'bottom'
				? at.y + at.height
				: at.x + at.width;
}

/**
 * Once every animation in the window that ends has finished, and two frames after, such as a menu's as it opens, so
 * what is measured or pointed at next is where it rests: Playwright scrolls a row it points at into view by where it
 * is drawn, which a surface sliding in hasn't reached yet
 */
export async function motionSettled(page: Page): Promise<void> {
	await page.evaluate(async () => {
		// A spinner's runs forever and a toast's ring its whole time, and neither holds anything in place
		const ending = document
			.getAnimations()
			.filter(
				(animation) =>
					animation.effect?.getComputedTiming().endTime !== Infinity &&
					(animation as CSSAnimation).animationName !== 'run-down'
			);
		await Promise.all(ending.map((animation) => animation.finished.catch(() => null)));
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
	});
}

export function overlaps(a: TBox, b: TBox): boolean {
	return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * A page's normal column, `--w-page-column`: the width a docked side surface leaves the page beside it at the least.
 * Read from the window, so a check compares with the column rather than with a number of pixels.
 */
export async function pageColumn(page: Page): Promise<number> {
	// The token is a calc of the body size, so its width is read off a probe rather than parsed
	return page.evaluate(() => {
		const probe = document.createElement('div');
		probe.style.cssText = 'position:absolute;visibility:hidden;width:var(--w-page-column)';
		document.body.append(probe);
		const width = probe.getBoundingClientRect().width;
		probe.remove();
		return width;
	});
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

/**
 * `recordAfterRelease` for what `selector` finds on each frame, for a part drawn again elsewhere as it lands, such as a
 * board's card dropped into another column: `null` on a frame that shows none
 */
export async function recordFoundAfterRelease(
	page: Page,
	selector: string
): Promise<() => Promise<(TBox | null)[]>> {
	const frames = await page.evaluateHandle((found) => {
		const boxes: ({ x: number; y: number; width: number; height: number } | null)[] = [];
		const state = { boxes, isDone: false };
		const tick = (): void => {
			if (state.isDone) {
				return;
			}
			const element = document.querySelector(found);
			if (element == null) {
				boxes.push(null);
			} else {
				const { x, y, width, height } = element.getBoundingClientRect();
				boxes.push({ x, y, width, height });
			}
			requestAnimationFrame(tick);
		};
		window.addEventListener('pointerup', () => requestAnimationFrame(tick), {
			capture: true,
			once: true
		});
		return state;
	}, selector);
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

/**
 * Records `attribute` of the first element matching `selector` each time it changes from now on, `null` while it is
 * absent, and returns a reader of the values seen. For something shown a moment, such as a row highlighted where ⌘K
 * landed, which a check made once could miss on a slow run.
 */
export async function recordAttribute(
	page: Page,
	selector: string,
	attribute: string
): Promise<() => Promise<(string | null)[]>> {
	const id = await page.evaluate(
		([watched, name]) => {
			const records = ((
				window as unknown as { __kiokuRecords?: (string | null)[][] }
			).__kiokuRecords ??= []);
			const seen: (string | null)[] = [];
			records.push(seen);
			const read = (): void => {
				const value = document.querySelector(watched)?.getAttribute(name) ?? null;
				if (seen.length === 0 || seen.at(-1) !== value) {
					seen.push(value);
				}
			};
			read();
			new MutationObserver(read).observe(document.body, {
				subtree: true,
				childList: true,
				attributes: true,
				attributeFilter: [name]
			});
			return records.length - 1;
		},
		[selector, attribute] as const
	);
	return () =>
		page.evaluate(
			(index) =>
				(window as unknown as { __kiokuRecords: (string | null)[][] }).__kiokuRecords[index] ?? [],
			id
		);
}

/**
 * Records the fewest elements matching `selector` the window shows from now on, read on every change of the DOM, and
 * returns a reader of it: for a part that must never blank, such as a view's rows while a drop lands or ⌘K opens,
 * which a check made once could miss
 */
export async function recordFewest(page: Page, selector: string): Promise<() => Promise<number>> {
	const id = await page.evaluate((watched) => {
		const records = ((window as unknown as { __kiokuFewest?: number[] }).__kiokuFewest ??= []);
		const index = records.length;
		const read = (): void => {
			records[index] = Math.min(
				records[index] ?? Infinity,
				document.querySelectorAll(watched).length
			);
		};
		read();
		new MutationObserver(read).observe(document.body, { subtree: true, childList: true });
		return index;
	}, selector);
	return () =>
		page.evaluate(
			(index) => (window as unknown as { __kiokuFewest: number[] }).__kiokuFewest[index] ?? 0,
			id
		);
}
