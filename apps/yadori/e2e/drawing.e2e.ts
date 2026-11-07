import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { searchToAdd } from './helpers/adding';
import { openManyFindings } from './helpers/many-findings';
import { canvasOn, openWith, documentOf } from './helpers/seed';

/** Tiny parts at true size, routes around parts, and port names */

async function atZoom(page: Page, zoom: number): Promise<void> {
	await page.evaluate((value) => {
		window.__yadoriCanvas.setCamera({ x: 30, y: 30, zoom: value });
	}, zoom);
	await page.waitForTimeout(250);
}

const BATTERY = 'electrical-eu/victron-lifepo4-12-100-smart';

const FUSE = 'electrical-eu/mega-fuse-150a';

const SWITCH = 'electrical-eu/master-switch-300a';

async function start(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
}

async function pick(page: Page, query: string): Promise<void> {
	await searchToAdd(page, query);
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('add-panel')).toHaveCount(0);
}

async function portOn(page: Page, partId: string, portId: string): Promise<{ x: number; y: number }> {
	return page.evaluate(
		({ part, port }) => {
			const project = window.__yadori.document();
			const placement = Object.values(project.placements).find((one) => one.partId === part);
			const spot = project.parts[part]?.definition.ports?.find((one) => one.id === port);
			if (placement == null || spot == null) {
				throw new Error(`No port ${part} ${port}`);
			}
			const camera = window.__yadoriCanvas.$camera.value;
			const box = (document.querySelector('[data-testid=canvas]') as HTMLElement).getBoundingClientRect();
			return { x: box.x + camera.x + (placement.x + spot.x) * camera.zoom, y: box.y + camera.y + (placement.y + spot.y) * camera.zoom };
		},
		{ part: partId, port: portId }
	);
}

async function batteryAndFuseWired(page: Page): Promise<void> {
	await start(page);
	await pick(page, 'lifepo4 12.8v/100ah');
	await pick(page, 'mega fuse 150');
	await page.waitForTimeout(200);
	await canvasOn(page).drag(await portOn(page, BATTERY, 'b-pos'), await portOn(page, FUSE, 'a'));
	await expect.poll(async () => Object.keys((await documentOf(page)).runs)).toHaveLength(1);
}

test.describe('tiny parts at true size', () => {
	test('should take a press near a tiny part, name it on hover, and mark it when selected', async ({ page }) => {
		await openManyFindings(page);
		await atZoom(page, 0.5);
		const canvas = await page.getByTestId('canvas').boundingBox();
		const spot = await page.evaluate(() => {
			const item = window.__yadoriCanvas.$scene.value?.placementById.get('fuse-0');
			const camera = window.__yadoriCanvas.$camera.value;
			return { x: camera.x + ((item?.placement.x ?? 0) + (item?.shape.width ?? 0) / 2) * camera.zoom, y: camera.y + ((item?.placement.y ?? 0) + (item?.shape.height ?? 0) / 2) * camera.zoom, width: (item?.shape.width ?? 0) * camera.zoom };
		});
		// Its drawing is under 10 pixels wide here, and a press just off it still takes it
		expect(spot.width).toBeLessThan(10);
		await page.mouse.move((canvas?.x ?? 0) + spot.x + 7, (canvas?.y ?? 0) + spot.y - 6);
		await expect(page.getByTestId('hover-tip')).toContainText('ATO blade fuse');
		await page.mouse.down();
		await page.mouse.up();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value)).toEqual([{ kind: 'placement', id: 'fuse-0' }]);
	});

	test('should keep their real size, with a ring and a name when there is room', async ({ page }) => {
		await openManyFindings(page);
		await atZoom(page, 0.5);
		await expect(page.getByTestId('tiny-locators').locator('circle').first()).toBeAttached();
		await expect(page.getByTestId('tiny-part-name').filter({ hasText: 'ATO blade fuse' }).first()).toBeVisible();
		// A name doesn't repeat right beside itself
		expect(await page.getByTestId('tiny-part-name').filter({ hasText: 'ATO blade fuse' }).count()).toBeLessThan(6);
		const width = await page.evaluate(() => document.querySelector('[data-placement="fuse-0"]')?.getBoundingClientRect().width ?? 0);
		expect(Math.abs(width - 19.05 * 0.5)).toBeLessThan(3);
	});
});

test.describe('routes around parts', () => {
	test('should draw a new connection around a part in its way, and keep the person\'s bends when another part moves', async ({ page }) => {
		await openWith(
			page,
			[
				{ id: 'bat', part: 'battery', x: 0, y: 400 },
				{ id: 'wall', part: 'pump', x: 500, y: 380 },
				{ id: 'lamp', part: 'lamp', x: 900, y: 400 }
			],
			{ x: 60, y: 60, zoom: 0.8 }
		);
		await page.waitForTimeout(250);
		const canvas = canvasOn(page);
		// Into the lamp's left port from the far side of the part between them
		await page.evaluate(() => {
			window.__yadori.runAll([
				{ name: 'placement.move', input: { id: 'bat', x: 0, y: 408 } },
				{ name: 'placement.move', input: { id: 'lamp', x: 900, y: 408 } }
			]);
		});
		await canvas.drag(await canvas.screen(250, 408), await canvas.screen(900, 438), { steps: 16 });
		await expect.poll(() => page.evaluate(() => Object.keys(window.__yadori.document().runs).length)).toBe(1);

		const route = await page.evaluate(() => Object.values(window.__yadori.document().runs)[0]?.route ?? []);
		const crossesWall = route.some((point, index) => {
			const next = route[index + 1];
			return next != null && Math.max(point.x, next.x) > 500 && Math.min(point.x, next.x) < 660 && Math.max(point.y, next.y) > 380 && Math.min(point.y, next.y) < 480;
		});
		expect(crossesWall).toBe(false);

		// Moving something else leaves it as it is
		await page.evaluate(() => {
			window.__yadori.run('placement.move', { id: 'wall', x: 500, y: 700 });
		});
		expect(await page.evaluate(() => Object.values(window.__yadori.document().runs)[0]?.route ?? [])).toEqual(route);
	});

	test('should route a connection that has no route of its own around the drawings', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await page.evaluate((text) => {
			window.__yadori.load(text);
		}, readFileSync('fixtures/example-van.yadori', 'utf8'));
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$scene.value?.runs.length ?? 0)).toBeGreaterThan(5);
		const crossings = await page.evaluate(() => {
			const scene = window.__yadoriCanvas.$scene.value;
			if (scene == null) {
				return -1;
			}
			let count = 0;
			for (const run of scene.runs) {
				const conductor = run.run.conductors[0];
				for (const item of scene.placements) {
					if (conductor?.a.placementId === item.id || conductor?.b.placementId === item.id || !item.shape.isTrueScale) {
						continue;
					}
					const { x, y } = item.placement;
					const { width, height } = item.shape;
					count += run.route.some((point, index) => {
						const next = run.route[index + 1];
						return next != null && Math.max(point.x, next.x) > x && Math.min(point.x, next.x) < x + width && Math.max(point.y, next.y) > y && Math.min(point.y, next.y) < y + height;
					})
						? 1
						: 0;
				}
			}
			return count;
		});
		expect(crossings).toBe(0);
	});
});

test.describe('ports', () => {
	test('should say their names on what is selected, without a hover', async ({ page }) => {
		await start(page);
		await pick(page, 'master switch');
		await expect(page.getByTestId('port-name')).toHaveText(['A', 'B']);
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('port-name')).toHaveCount(0);
	});

	test('should say a port takes several, when landing on one in use and when pointing at it', async ({ page }) => {
		await batteryAndFuseWired(page);
		await pick(page, 'master switch');
		await page.waitForTimeout(200);
		await page.keyboard.press('Escape');
		const from = await portOn(page, SWITCH, 'a');
		const to = await portOn(page, FUSE, 'a');
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(to.x - 6, to.y + 20, { steps: 4 });
		await page.mouse.move(to.x, to.y, { steps: 3 });
		await expect(page.getByTestId('port-joins')).toHaveText('joins the one on this port');
		await page.mouse.up();
		await expect.poll(async () => Object.keys((await documentOf(page)).runs)).toHaveLength(2);
		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');
		await page.mouse.move(to.x + 40, to.y + 80);
		await page.mouse.move(to.x, to.y, { steps: 3 });
		await expect(page.getByTestId('port-tip-count')).toContainText('2 connections, takes more');
	});
});
