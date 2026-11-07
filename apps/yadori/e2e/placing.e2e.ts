import { expect, test, type Page } from '@playwright/test';
import { searchToAdd } from './helpers/adding';

/** Where a part goes when a person picks it and doesn't say where, and what Enter is willing to take, with the bundled packs */

interface TBox {
	x: number;
	y: number;
	right: number;
	bottom: number;
	centre: { x: number; y: number };
}

async function start(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
}

async function pick(page: Page, query: string): Promise<void> {
	await searchToAdd(page, query);
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('add-panel')).toHaveCount(0);
}

async function boxOfPart(page: Page, name: string): Promise<TBox> {
	return page.evaluate((wanted) => {
		const project = window.__yadori.document();
		const found = Object.entries(project.placements).find(([, placement]) => project.parts[placement.partId]?.definition.name.includes(wanted));
		if (found == null) {
			throw new Error(`No part ${wanted}`);
		}
		const box = document.querySelector(`[data-placement="${found[0]}"]`)?.getBoundingClientRect();
		if (box == null) {
			throw new Error(`Not drawn: ${wanted}`);
		}
		return { x: box.x, y: box.y, right: box.right, bottom: box.bottom, centre: { x: box.x + box.width / 2, y: box.y + box.height / 2 } };
	}, name);
}

const names = (page: Page): Promise<string[]> =>
	page.evaluate(() => {
		const project = window.__yadori.document();
		return Object.values(project.placements).map((placement) => project.parts[placement.partId]?.definition.name ?? '');
	});

test.describe('a part given a spot', () => {
	test('should read along the way the system runs, however it was picked', async ({ page }) => {
		await start(page);
		await pick(page, 'lifepo4 12.8v/100ah');
		await pick(page, 'mega fuse 150');
		await pick(page, 'master switch');
		await page.waitForTimeout(200);
		const battery = await boxOfPart(page, 'LiFePO4');
		const fuse = await boxOfPart(page, 'MEGA fuse');
		const master = await boxOfPart(page, 'Master switch');
		expect(fuse.x).toBeGreaterThan(battery.right);
		expect(master.x).toBeGreaterThan(fuse.right);
		expect(Math.abs(fuse.centre.y - battery.centre.y)).toBeLessThan(12);
		expect(Math.abs(master.centre.y - battery.centre.y)).toBeLessThan(12);
	});

	test('should land before what it feeds, whatever order it comes in', async ({ page }) => {
		await start(page);
		await pick(page, 'master switch');
		await pick(page, 'lifepo4 12.8v/100ah');
		await page.waitForTimeout(200);
		const battery = await boxOfPart(page, 'LiFePO4');
		const master = await boxOfPart(page, 'Master switch');
		expect(battery.right).toBeLessThan(master.x);
	});

	test('should go beside what is selected, and never move what is there', async ({ page }) => {
		await start(page);
		await pick(page, 'lifepo4 12.8v/100ah');
		await pick(page, 'mega fuse 150');
		await pick(page, 'master switch');
		const placedBefore = await page.evaluate(() => JSON.stringify(Object.values(window.__yadori.document().placements).map((one) => [one.x, one.y])));
		await page.waitForTimeout(200);
		const battery = await boxOfPart(page, 'LiFePO4');
		await page.mouse.click(battery.centre.x, battery.centre.y);
		await pick(page, 'mega fuse 200');
		await page.waitForTimeout(200);
		const other = await boxOfPart(page, 'MEGA fuse 200');
		const master = await boxOfPart(page, 'Master switch');
		// Beside the battery rather than past the end of the row
		expect(other.x).toBeLessThan(master.x);
		expect(other.x).toBeGreaterThan(battery.right);
		expect(await page.evaluate(() => JSON.stringify(Object.values(window.__yadori.document().placements).slice(0, 3).map((one) => [one.x, one.y])))).toBe(placedBefore);
	});

	test('should stay whole on the canvas, off what is there, at the size of a small window', async ({ page }) => {
		await page.setViewportSize({ width: 1100, height: 700 });
		await start(page);
		for (const name of ['lifepo4 12.8v/100ah', 'mega fuse 150', 'master switch', 'phoenix', 'kissmann', 'led ceiling']) {
			await pick(page, name);
		}
		await page.waitForTimeout(500);
		const canvas = await page.getByTestId('canvas').boundingBox();
		const boxes = await page.locator('[data-placement]').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON() as DOMRect));
		expect(boxes).toHaveLength(6);
		boxes.forEach((box, index) => {
			expect(box.x).toBeGreaterThanOrEqual(canvas?.x ?? 0);
			expect(box.right).toBeLessThanOrEqual((canvas?.x ?? 0) + (canvas?.width ?? 0));
			expect(box.bottom).toBeLessThanOrEqual((canvas?.y ?? 0) + (canvas?.height ?? 0));
			for (const other of boxes.slice(index + 1)) {
				expect(box.right < other.x || other.right < box.x || box.bottom < other.y || other.bottom < box.y).toBe(true);
			}
		});
	});

	test('should land clear of the panel while going on with Shift', async ({ page }) => {
		await start(page);
		await searchToAdd(page, 'lifepo4 12.8v/100ah');
		await page.keyboard.press('Shift+Enter');
		await expect(page.getByTestId('add-panel')).toBeVisible();
		await page.waitForTimeout(200);
		const panel = await page.getByTestId('add-panel').boundingBox();
		const battery = await boxOfPart(page, 'LiFePO4');
		expect(battery.x).toBeGreaterThan((panel?.x ?? 0) + (panel?.width ?? 0));
	});

	test('should keep what is drawn where it is, and the rail too, as the first part brings everything else', async ({ page }) => {
		await start(page);
		const rail = await page.getByTestId('add-button').boundingBox();
		const canvas = await page.getByTestId('canvas').boundingBox();
		await pick(page, 'lifepo4 12.8v/100ah');
		await page.waitForTimeout(300);
		expect(await page.getByTestId('add-button').boundingBox()).toEqual(rail);
		expect(await page.getByTestId('canvas').boundingBox()).toEqual(canvas);
	});
});

test.describe('from an empty project', () => {
	test('should get to a connected system with cables chosen, with only keys, words and drags', async ({ page }) => {
		await start(page);
		await pick(page, 'lifepo4 12.8v/100ah');
		await pick(page, 'mega fuse 150');
		await pick(page, 'master switch');
		await page.waitForTimeout(200);
		const parts = [
			['victron-lifepo4-12-100-smart', 'b-pos'],
			['mega-fuse-150a', 'a'],
			['mega-fuse-150a', 'b'],
			['master-switch-300a', 'a']
		] as const;
		const portAt = (part: string, port: string): Promise<{ x: number; y: number }> =>
			page.evaluate(
				({ id, portId }) => {
					const project = window.__yadori.document();
					const partId = `electrical-eu/${id}`;
					const placement = Object.values(project.placements).find((one) => one.partId === partId);
					const spot = project.parts[partId]?.definition.ports?.find((one) => one.id === portId);
					const camera = window.__yadoriCanvas.$camera.value;
					const box = (document.querySelector('[data-testid=canvas]') as HTMLElement).getBoundingClientRect();
					return { x: box.x + camera.x + ((placement?.x ?? 0) + (spot?.x ?? 0)) * camera.zoom, y: box.y + camera.y + ((placement?.y ?? 0) + (spot?.y ?? 0)) * camera.zoom };
				},
				{ id: part, portId: port }
			);
		for (const [from, to] of [[parts[0], parts[1]], [parts[2], parts[3]]] as const) {
			const a = await portAt(from[0], from[1]);
			const b = await portAt(to[0], to[1]);
			await page.mouse.move(a.x, a.y);
			await page.mouse.down();
			await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
			await page.mouse.move(b.x, b.y, { steps: 4 });
			await page.mouse.up();
			await expect(page.getByTestId('material-chip')).toBeVisible();
			await page.keyboard.press('m');
			await expect(page.getByTestId('material-menu')).toBeVisible();
			await page.keyboard.type('10 awg');
			await page.keyboard.press('Enter');
			await expect(page.getByTestId('material-menu')).toHaveCount(0);
			await page.keyboard.press('Escape');
		}
		const runs = await page.evaluate(() => Object.values(window.__yadori.document().runs).map((run) => run.materialId));
		expect(runs).toEqual(['electrical-eu/battery-cable-10-awg', 'electrical-eu/battery-cable-10-awg']);
		expect(await names(page)).toHaveLength(3);
	});
});

test.describe('Enter in the add panel', () => {
	test('should take what the search names, first', async ({ page }) => {
		await start(page);
		await pick(page, 'lifepo4');
		expect((await names(page))[0]).toContain('LiFePO4');
		await pick(page, 'master switch');
		expect((await names(page))[1]).toContain('Master switch');
	});

	test('should only point at a match that merely holds the letters, until it is pressed again', async ({ page }) => {
		await start(page);
		await searchToAdd(page, 'vert');
		await expect(page.getByTestId('add-result').first()).toBeVisible();
		await expect(page.locator('[data-testid=add-result][data-active=true]')).toHaveCount(0);
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('add-panel')).toBeVisible();
		await expect(page.locator('[data-testid=add-result][data-active=true]')).toHaveCount(1);
		expect(await names(page)).toEqual([]);
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('add-panel')).toHaveCount(0);
		expect(await names(page)).toHaveLength(1);
	});

	test('should do nothing on what has not been searched for', async ({ page }) => {
		await start(page);
		await page.keyboard.press('a');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('add-panel')).toBeVisible();
		await expect(page.getByTestId('add-here')).toHaveCount(0);
		expect(await names(page)).toEqual([]);
	});
});
