import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { seedBench } from './fixtures/bench';
import { useTray } from './helpers/adding';
import { canvasOn, documentOf, openWith, type TSeedPlacement } from './helpers/seed';

/**
 * The tray and the Catalog tab, on the far side of the development switch. A smaller set than the add panel's, to keep this way
 * of adding honest for as long as it's being compared.
 */

const SEEDED: TSeedPlacement[] = [
	{ id: 'bat', part: 'battery', x: 100, y: 300 },
	{ id: 'lamp', part: 'lamp', x: 700, y: 300 }
];

const open = (page: Parameters<typeof openWith>[0], placements: TSeedPlacement[] = SEEDED): Promise<void> => openWith(page, placements, { x: 60, y: 60, zoom: 0.75 });

test.describe('the tray', () => {
	test.beforeEach(async ({ page }) => {
		await useTray(page);
	});

	test('should compare the tray and the rail', async ({ page }) => {
		await open(page);
				await page.getByTestId('roll-place-switch').selectOption('rail');
		await page.waitForTimeout(100);
				await expect(page.getByTestId('rail-rolls')).toBeVisible();
		await page.getByTestId('roll-place-switch').selectOption('tray');
	});

	test('should show there are more rolls on a narrow canvas, and move to them', async ({ page }) => {
		await page.setViewportSize({ width: 1024, height: 700 });
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await page.evaluate((text) => {
			window.__yadori.load(text);
		}, readFileSync('fixtures/example-van.yadori', 'utf8'));
		await page.evaluate(() => {
			const hook = window.__yadori;
			const cables = hook.catalog().flatMap((pack) => pack.parts.filter((part) => part.material != null).slice(0, 8).map((part) => ({ part, pack })));
			hook.runAll(cables.map(({ part, pack }) => ({ name: 'part.add', input: { id: part.id, definition: part, origin: { packId: pack.manifest.id, version: pack.manifest.version } } })) as never);
		});
		const more = page.getByTestId('roll-tray-more').last();
		await expect(more).toBeVisible();
		const before = await page.getByTestId('roll-tray-rolls').evaluate((element) => element.scrollLeft);
		await more.click();
		await expect.poll(() => page.getByTestId('roll-tray-rolls').evaluate((element) => element.scrollLeft)).toBeGreaterThan(before);
	});

	test('should keep the tray apart from the zoom float with many rolls on a narrow canvas', async ({ page }) => {
		await open(page, [{ id: 'bat', part: 'battery', x: 100, y: 300 }]);
		await page.setViewportSize({ width: 900, height: 700 });
		await page.evaluate(() => {
			const hook = window.__yadori;
			const cables = hook.catalog().flatMap((pack) => pack.parts.filter((part) => part.material != null).map((part) => ({ part, pack }))).slice(0, 14);
			hook.runAll(cables.map(({ part, pack }) => ({ name: 'part.add', input: { id: part.id, definition: part, origin: { packId: pack.manifest.id, version: pack.manifest.version } } })) as never);
		});
		await page.waitForTimeout(200);
		const tray = await page.getByTestId('roll-tray').boundingBox();
		const zoom = await page.getByTestId('zoom-float').boundingBox();
		const help = await page.getByTestId('help-button').boundingBox();
		expect(tray).not.toBeNull();
		expect((zoom?.x ?? 0) + (zoom?.width ?? 0)).toBeLessThanOrEqual(tray?.x ?? 0);
		expect((tray?.x ?? 0) + (tray?.width ?? 0)).toBeLessThanOrEqual(help?.x ?? 0);
	});

	test('should show everything from the start, with no unfolding', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await expect(page.getByRole('tab', { name: 'Catalog' })).toBeVisible();
		await expect(page.getByTestId('roll-tray')).toBeVisible();
		await expect(page.getByTestId('checks-button')).toBeVisible();
		await expect(page.getByTestId('ruler-top')).toBeVisible();
		await expect(page.getByTestId('add-button')).toHaveCount(0);
		await page.keyboard.press('a');
		await page.waitForTimeout(300);
		await expect(page.getByTestId('add-panel')).toHaveCount(0);
	});

	test('should cancel a connection let go of on empty canvas, and dot an undecided one', async ({ page }) => {
		await open(page);
		const canvas = canvasOn(page);
		const battery = await canvas.screen(350, 300);
		await canvas.drag(battery, { x: battery.x + 200, y: battery.y - 120 });
		await expect(page.getByTestId('add-panel')).toHaveCount(0);
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(0);
		await canvas.drag(await canvas.screen(350, 300), await canvas.screen(700, 330));
		const [id] = Object.keys((await documentOf(page)).runs);
		const dash = await page.locator(`[data-run="${id as string}"] .canvas-run`).evaluate((element) => getComputedStyle(element).strokeDasharray);
		expect(dash).not.toBe('none');
	});

	test('should bring a cable from the Catalog to hand, and draw with it from the tray until it runs out', async ({ page }) => {
		await open(page);
		const canvas = canvasOn(page);
		await page.locator('[data-testid=roll][data-material="test/cable"]').click();
		const over = await canvas.screen(500, 100);
		await page.mouse.move(over.x, over.y);
		await expect(page.getByTestId('roll-cursor')).toBeVisible();
		await canvas.drag(await canvas.screen(350, 300), await canvas.screen(700, 330));
		expect(Object.values((await documentOf(page)).runs)[0]?.materialId).toBe('test/cable');
		await expect(page.locator('[data-testid=roll][data-material="test/cable"]').getByTestId('roll-left')).toContainText('m');
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('roll-cursor')).toHaveCount(0);
	});

	test('should switch to the add panel and back in the development switch, live', async ({ page }) => {
		await open(page);
		await page.getByTestId('adding-switch').selectOption('panel');
		await expect(page.getByTestId('roll-tray')).toHaveCount(0);
		await expect(page.getByRole('tab', { name: 'Catalog' })).toHaveCount(0);
		await expect(page.getByTestId('cables-and-hoses')).toBeVisible();
		await page.getByTestId('adding-switch').selectOption('tray');
		await expect(page.getByTestId('roll-tray')).toBeVisible();
	});

	test('should stay clear of the zoom float on a small window', async ({ page }) => {
		await page.setViewportSize({ width: 1100, height: 700 });
		await open(page);
		const tray = await page.getByTestId('roll-tray').boundingBox();
		const zoom = await page.getByTestId('zoom-float').boundingBox();
		expect(tray).not.toBeNull();
		expect((zoom?.x ?? 0) + (zoom?.width ?? 0)).toBeLessThanOrEqual(tray?.x ?? 0);
	});
});

test.describe('catalog tab', () => {
	test.beforeEach(async ({ page }) => {
		await useTray(page);
		await seedBench(page);
		await page.getByRole('tab', { name: 'Catalog' }).click();
	});

	test('should search and show the key spec, including parts that are not electrical', async ({ page }) => {
		await page.getByTestId('catalog-search').fill('insulation mat');
		const rows = page.getByTestId('catalog-part');
		await expect(rows).toHaveCount(1);
		await expect(rows.first()).toContainText('by the m²');
	});

	test('should add to the list only with the add button, and ask for one more the second time', async ({ page }) => {
		await page.evaluate(() => {
			window.__yadori.run('part.remove', { id: 'monitor' });
		});
		await page.getByTestId('catalog-search').fill('monitor');
		const row = page.getByTestId('catalog-part').first();
		await row.hover();
		await row.getByTestId('catalog-add').click();
		const first = await page.evaluate(() => {
			const document = window.__yadori.document();
			return { extra: document.parts['bench/monitor']?.extraQuantity ?? document.parts['monitor']?.extraQuantity, placed: Object.values(document.placements).filter((placement) => placement.partId === 'monitor').length };
		});
		expect(first).toEqual({ extra: 1, placed: 0 });
		await row.getByTestId('catalog-add').click();
		expect(await page.evaluate(() => window.__yadori.document().parts['monitor']?.extraQuantity)).toBe(2);
	});

	test('should add the first result with Enter from the search field', async ({ page }) => {
		await page.evaluate(() => {
			window.__yadori.run('part.remove', { id: 'monitor' });
		});
		await page.getByTestId('catalog-search').fill('monitor');
		await page.getByTestId('catalog-search').press('Enter');
		expect(await page.evaluate(() => window.__yadori.document().parts['monitor'] != null)).toBe(true);
	});

	test('should show how to ask an agent for an empty result, or add a plain box', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await page.getByTestId('catalog-search').fill('Whale Gulper 220');
		await expect(page.getByTestId('catalog-empty')).toContainText('Not in the Catalog yet');
		const prompt = await page.getByTestId('catalog-prompt').textContent();
		expect(prompt).toContain('Whale Gulper 220');
		await page.getByTestId('catalog-empty').getByRole('button', { name: 'Copy', exact: true }).click();
		await expect(page.getByTestId('catalog-empty').getByRole('button', { name: 'Copied' })).toBeVisible();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(prompt);

		await page.getByTestId('catalog-add-by-hand').click();
		expect(await page.evaluate(() => window.__yadori.document().parts['whale-gulper-220']?.definition.name)).toBe('Whale Gulper 220');
	});

	test('should reach the search from anywhere with Cmd+K', async ({ page }) => {
		await page.getByRole('tab', { name: 'Parts', exact: true }).click();
		await page.keyboard.press('Meta+k');
		await page.getByTestId('command-palette-input').fill('search the catalog');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('catalog-search')).toBeFocused();
	});

	test('should stay light with hundreds of parts', async ({ page }) => {
		await page.evaluate(() => {
			const hook = window.__yadori;
			const pack = hook.catalog().find((one) => one.manifest.id === 'bench');
			if (pack == null) {
				throw new Error('No pack');
			}
			const template = pack.parts[0];
			if (template == null) {
				throw new Error('No part');
			}
			const parts = Array.from({ length: 800 }, (_, index) => ({ ...template, id: `extra-${String(index)}`, name: `Extra part ${String(index)}`, category: `shelf-${String(index % 20)}` }));
			hook.setPacks([{ ...pack, parts }]);
		});
		// Past a size, categories start folded so the list reads as shelves
		await expect(page.getByTestId('catalog-section')).toHaveCount(20);
		await page.getByTestId('catalog-search').fill('extra part 79');
		await expect(page.getByTestId('catalog-part').first()).toBeVisible();
		expect(await page.getByTestId('catalog-part').count()).toBeLessThan(40);
	});
});
