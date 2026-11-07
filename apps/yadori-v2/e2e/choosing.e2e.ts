import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { searchToAdd } from './helpers/adding';
import { documentOf } from './helpers/seed';

/** Search in Cmd+K, the add panel and the material chooser */

async function start(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
}

async function openExample(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
	await page.evaluate((text) => window.__yadori.load(text, null), readFileSync('fixtures/example-van.yadori', 'utf8'));
	await page.waitForFunction(() => (window.__yadori.analysis()?.findings.length ?? 0) > 0);
}

/** Selects the first connection on DC power, with what it's made of */
async function selectCable(page: Page): Promise<string> {
	return page.evaluate(() => {
		const hook = window.__yadori;
		const document = hook.document();
		const [id] = Object.entries(document.runs).find(([, run]) => run.materialId != null && document.parts[run.materialId]?.definition.material?.kind === 'cable') ?? [];
		window.__yadoriCanvas.select([{ kind: 'run', id: id as string }]);
		return id as string;
	});
}

async function pick(page: Page, query: string): Promise<void> {
	await searchToAdd(page, query);
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('add-panel')).toHaveCount(0);
}

test.describe('search in Cmd+K', () => {
	test('should find a part on the project by what it is in Cmd+K', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await page.evaluate((text) => window.__yadori.load(text, null), readFileSync('fixtures/example-van.yadori', 'utf8'));
		await page.keyboard.press('Meta+k');
		await page.keyboard.type('pump');
		await expect(page.getByTestId('command-palette-item').filter({ hasText: 'SHURflo' }).first()).toBeVisible();
	});

	test('should not take the first of many on Enter, when the word does not say which', async ({ page }) => {
		await start(page);
		await page.keyboard.press('a');
		await page.getByTestId('add-search').fill('hose');
		await expect(page.getByTestId('add-result').first()).toBeVisible();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('add-panel')).toBeVisible();
		expect(await page.evaluate(() => Object.keys(window.__yadori.document().parts).length)).toBe(0);
		await page.keyboard.press('Enter');
		await expect.poll(() => page.evaluate(() => Object.keys(window.__yadori.document().parts).length)).toBe(1);
	});
});

test.describe('search ranking', () => {
	test('should put what the search says it is first', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0);
		await page.keyboard.press('a');
		const field = page.getByTestId('add-search');
		await field.fill('solar');
		await expect(page.getByTestId('add-panel').getByText(/Solar panel/).first()).toBeVisible();
		const texts = await page.getByTestId('add-panel').innerText();
		expect(texts.indexOf('Solar panel')).toBeLessThan(texts.indexOf('Solar cable'));
		await field.fill('pump');
		const pumps = await page.getByTestId('add-panel').innerText();
		expect(pumps.search(/water pump/i)).toBeLessThan(pumps.search(/diesel dosing/i));
	});
});

test.describe('the add panel', () => {
	test('should read cables and hoses as a list, many to a screen', async ({ page }) => {
		await start(page);
		await pick(page, 'master switch');
		await page.getByTestId('add-roll').click();
		const rows = page.getByTestId('add-result');
		await expect(rows.first()).toBeVisible();
		const panel = await page.getByTestId('add-panel').boundingBox();
		const fit = await rows.evaluateAll((elements, bottom) => elements.filter((element) => element.getBoundingClientRect().bottom <= bottom).length, (panel?.y ?? 0) + (panel?.height ?? 0));
		expect(fit).toBeGreaterThanOrEqual(14);
		expect((await rows.first().boundingBox())?.height).toBeLessThanOrEqual(32);
		await expect(page.getByTestId('add-foot')).toHaveText('Press one to draw with it.');
	});

	test('should say a small action only lists a part, and it does', async ({ page }) => {
		await start(page);
		await searchToAdd(page, 'master switch');
		const tile = page.getByTestId('add-result').first();
		await tile.hover();
		const button = tile.getByTestId('add-to-list');
		await expect(button).toHaveText('List only');
		await button.click();
		const project = await documentOf(page);
		expect(Object.keys(project.parts)).toHaveLength(1);
		expect(Object.keys(project.placements)).toHaveLength(0);
	});

	test('should say what to go by wherever a fuse is being chosen', async ({ page }) => {
		await start(page);
		await searchToAdd(page, 'mega fuse');
		await expect(page.getByTestId('add-note')).toContainText('Go by the cable it protects');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('selection-panel').getByTestId('part-note')).toContainText('Go by the cable it protects');
	});
});

test.describe('the material chooser', () => {
	test('should not turn a cable into a hose, and say why when asked for one by name', async ({ page }) => {
		await openExample(page);
		const runId = await selectCable(page);
		const before = await page.evaluate((id) => window.__yadori.document().runs[id]?.materialId, runId);
		await page.getByTestId('material-button').click();
		const menu = page.getByTestId('material-menu');
		await expect(menu.getByRole('option').first()).toBeVisible();
		await expect(menu.getByRole('option', { name: /hose/i })).toHaveCount(0);
		await expect(menu.getByTestId('material-refused')).toContainText("aren't listed");

		await menu.getByRole('textbox').fill('hose');
		await expect(menu.getByTestId('material-refused').first()).toContainText("Doesn't carry");
		await expect(menu.getByRole('option')).toHaveCount(0);
		await page.keyboard.press('Enter');
		expect(await page.evaluate((id) => window.__yadori.document().runs[id]?.materialId, runId)).toBe(before);
	});

	test('should take the first result on Down then Enter', async ({ page }) => {
		await openExample(page);
		const runId = await selectCable(page);
		await page.getByTestId('material-button').click();
		const menu = page.getByTestId('material-menu');
		await menu.getByRole('textbox').fill('1.5');
		const first = await menu.getByRole('option').first().locator('span').first().textContent();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Enter');
		await expect(menu).toHaveCount(0);
		const name = await page.evaluate((id) => {
			const document = window.__yadori.document();
			return document.parts[document.runs[id]?.materialId ?? '']?.definition.name;
		}, runId);
		expect(name).toBe(first);
	});

	test('should refuse an agent the same way', async ({ page }) => {
		await openExample(page);
		const runId = await selectCable(page);
		const refusal = await page.evaluate((id) => {
			const hook = window.__yadori;
			const pack = hook.catalog().find((one) => one.parts.some((part) => part.material?.kind === 'hose'));
			const hose = pack?.parts.find((part) => part.material?.kind === 'hose');
			const [isOk, error] = hook.runAll([
				{ name: 'part.add', input: { id: 'a-hose', definition: hose, origin: null } },
				{ name: 'run.setMaterial', input: { id, materialId: 'a-hose' } }
			]);
			return { isOk, message: isOk ? '' : (error as { message: string }).message };
		}, runId);
		expect(refusal.isOk).toBe(false);
		expect(refusal.message).toContain("doesn't carry");
	});
});
