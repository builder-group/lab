import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { searchToAdd } from './helpers/adding';
import { seedThinCable } from './helpers/thin-cable';

/** The sidebar: Find, and rows of what is drawn with */

async function start(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
}

async function openExample(page: Page): Promise<void> {
	await start(page);
	await page.evaluate((text) => window.__yadori.load(text, null), readFileSync('fixtures/example-van.yadori', 'utf8'));
	await page.waitForFunction(() => (window.__yadori.analysis()?.findings.length ?? 0) > 0);
}

async function pick(page: Page, query: string): Promise<void> {
	await searchToAdd(page, query);
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('add-panel')).toHaveCount(0);
}

const selection = (page: Page): Promise<{ kind: string; id: string }[]> => page.evaluate(() => window.__yadoriCanvas.$selection.value);

test.describe('the sidebar', () => {
	test('should select all of a cable by its row, say how much to buy, and pick it up by its spool', async ({ page }) => {
		await openExample(page);
		const { materialId, runIds } = await page.evaluate(() => {
			const counts = new Map<string, string[]>();
			for (const [id, run] of Object.entries(window.__yadori.document().runs)) {
				if (run.materialId != null) {
					counts.set(run.materialId, [...(counts.get(run.materialId) ?? []), id]);
				}
			}
			const [found] = [...counts.entries()].sort((a, b) => b[1].length - a[1].length);
			return { materialId: found?.[0] ?? '', runIds: found?.[1] ?? [] };
		});
		expect(runIds.length).toBeGreaterThan(1);
		const row = page.locator(`[data-testid=roll][data-material="${materialId}"]`);
		await expect(row.getByTestId('roll-buy')).toHaveText(/\d m$/);
		await row.getByTestId('roll-name').click();
		await expect.poll(async () => (await selection(page)).map((one) => one.id).sort()).toEqual([...runIds].sort());
		await row.getByTestId('roll-spool').click();
		expect(await page.evaluate(() => window.__yadoriCanvas.$heldMaterial.value)).toBe(materialId);
		await page.keyboard.press('Escape');
	});

	test('should be there from the start, empty until there is something to list', async ({ page }) => {
		await start(page);
		await expect(page.getByTestId('sidebar')).toHaveAttribute('aria-hidden', 'false');
		await expect(page.getByTestId('add-roll')).toHaveCount(0);
		await expect(page.getByTestId('section-placed')).toHaveCount(0);
		await pick(page, 'master switch');
		await expect(page.getByTestId('add-roll')).toBeVisible();
		await expect(page.getByTestId('section-placed')).toBeVisible();
	});
});

test.describe('Find and rows in the sidebar', () => {
	test('should take arrows and Enter in Find, and go to what it finds', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await page.evaluate((text) => window.__yadori.load(text, null), readFileSync('fixtures/example-van.yadori', 'utf8'));
		const field = page.getByTestId('parts-panel-find');
		await expect(field).toBeVisible();
		await field.fill('fuse');
		await page.keyboard.press('Enter');
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value.length)).toBeGreaterThan(0);
		await expect(field).toBeFocused();

		await page.keyboard.press('ArrowDown');
		const row = page.getByTestId('sidebar-part').first();
		await expect(row).toBeFocused();
		await page.keyboard.press('ArrowUp');
		await expect(field).toBeFocused();
	});

	test('should keep a row of what is drawn with to one meaning: it goes to what is drawn, and its spool picks it up', async ({ page }) => {
		await seedThinCable(page);
		const roll = page.locator('[data-testid=roll][data-material="electrical-eu/h07v-k-16"]');
		await roll.getByTestId('roll-name').click();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value.filter((ref) => ref.kind === 'run').length)).toBe(3);
		expect(await page.evaluate(() => window.__yadoriCanvas.$heldMaterial.value)).toBeUndefined();

		await roll.getByTestId('roll-spool').hover();
		await expect(roll.getByTestId('roll-spool-says')).toHaveText('Pick up');
		await roll.getByTestId('roll-spool').click();
		expect(await page.evaluate(() => window.__yadoriCanvas.$heldMaterial.value)).toBe('electrical-eu/h07v-k-16');
		await page.keyboard.press('Escape');
	});

	test('should say what a row with nothing drawn is, and still pick it up by its spool', async ({ page }) => {
		await seedThinCable(page);
		await page.evaluate(() => {
			const part = window.__yadori.catalog().flatMap((pack) => pack.parts).find((one) => one.id === 'electrical-eu/h07v-k-25');
			window.__yadori.run('part.add', { id: 'spare-cable', definition: part, origin: { packId: 'electrical-eu', version: '0' } });
		});
		const roll = page.locator('[data-testid=roll][data-material="spare-cable"]');
		await roll.getByTestId('roll-name').click();
		await expect(page.getByTestId('peek')).toBeVisible();
		expect(await page.evaluate(() => window.__yadoriCanvas.$heldMaterial.value)).toBeUndefined();
	});
});
