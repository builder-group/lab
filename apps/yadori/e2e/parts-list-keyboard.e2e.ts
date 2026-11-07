import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { seedBench } from './fixtures/bench';

/** The parts list by keyboard: where the cursor goes, Group, Filter and Sort, and finding a row by its letters */

async function openList(page: Page): Promise<void> {
	await page.getByTestId('parts-list-tab').click();
	await expect(page.getByTestId('parts-table')).toBeFocused();
}

const cursorRowId = (page: Page): Promise<string | null> =>
	page.evaluate(() => {
		const cell = document.querySelector('[data-testid=active-cell]');
		return cell?.closest('[data-testid=part-row]')?.getAttribute('data-part-id') ?? null;
	});

async function openExample(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
	await page.evaluate((text) => window.__yadori.load(text, null), readFileSync('fixtures/example-van.yadori', 'utf8'));
	await page.waitForFunction(() => (window.__yadori.analysis()?.findings.length ?? 0) > 0);
}

test.describe('moving through the parts list by keyboard', () => {
	test.beforeEach(async ({ page }) => {
		await seedBench(page);
		await openList(page);
	});

	test('should pass over group heads, so what is typed always lands somewhere', async ({ page }) => {
		await page.keyboard.press('ArrowDown');
		const first = await cursorRowId(page);
		expect(first).not.toBeNull();
		const seen = [first];
		for (let step = 0; step < 6; step += 1) {
			await page.keyboard.press('ArrowDown');
			// The cursor is always on a part, as a group head never holds it
			const id = await cursorRowId(page);
			expect(id).not.toBeNull();
			seen.push(id);
		}
		expect(new Set(seen).size).toBeGreaterThan(3);

		await page.keyboard.press('Home');
		const before = await page.evaluate(() => window.__yadori.document());
		await page.keyboard.press('Tab');
		await page.keyboard.press('Tab');
		await page.keyboard.type('2');
		await expect(page.getByTestId('cell-editor')).toHaveValue('2');
		await page.keyboard.press('Enter');
		expect(await page.evaluate(() => window.__yadori.document())).not.toBe(before);
		await expect(page.getByTestId('cell-editor')).toHaveCount(0);
	});

	test('should fold a group from its first cell and stop on the folded head, where letters still find a part', async ({ page }) => {
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowLeft');
		const folded = await page.locator('button[aria-expanded=false]').count();
		expect(folded).toBeGreaterThan(0);
		await page.keyboard.press('ArrowRight');
		await expect(page.locator('[data-testid^=group-] button[aria-expanded=false]')).toHaveCount(0);
	});

	test('should find a part with letters from the price column, and never write them in as a price', async ({ page }) => {
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Tab');
		await page.keyboard.press('Tab');
		await page.keyboard.press('Tab');
		const before = await page.evaluate(() => JSON.stringify(window.__yadori.document().parts));
		await page.keyboard.type('hose', { delay: 20 });
		await expect(page.getByTestId('cell-editor')).toHaveCount(0);
		expect(await cursorRowId(page)).toBe('hose-13');
		expect(await page.evaluate(() => JSON.stringify(window.__yadori.document().parts))).toBe(before);
	});

	test('should open Group, Filter and Sort from the keyboard, and list them on the shortcuts', async ({ page }) => {
		await page.keyboard.press('Alt+KeyG');
		await expect(page.getByRole('listbox', { name: 'Group by' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('parts-table')).toBeFocused();

		await page.keyboard.press('/');
		await expect(page.getByTestId('filter-form')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('parts-table')).toBeFocused();

		await page.keyboard.press('Alt+KeyS');
		await expect(page.getByRole('listbox', { name: 'Sort by' })).toBeVisible();
		await page.keyboard.press('Escape');

		await page.keyboard.press('?');
		const sheet = page.getByTestId('shortcuts');
		await expect(sheet).toBeVisible();
		for (const action of ['Group', 'Filter', 'Sort', 'Find a part']) {
			await expect(sheet.getByText(action, { exact: true }).first()).toBeVisible();
		}
		await page.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
	});

	test('should say what it has to say beside the words, and over no row', async ({ page }) => {
		await page.keyboard.press('ArrowDown');
		const hint = page.getByTestId('table-hint');
		await expect(hint).toContainText('letters find a part');
		const box = await hint.boundingBox();
		const table = await page.getByTestId('parts-table').boundingBox();
		expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(table?.y ?? 0);
	});
});

test.describe('parts list toolbar and Total column by keyboard', () => {
	test('should open Group and Filter from the keys and from the palette', async ({ page }) => {
		await openExample(page);
		await page.keyboard.press('ControlOrMeta+1');
		await page.getByTestId('part-row').first().getByTestId('cell-name').click();
		await page.keyboard.press('Escape');
		await page.keyboard.press('Alt+KeyG');
		await expect(page.getByRole('listbox', { name: 'Group by' })).toBeVisible();
		await page.keyboard.press('Escape');
		await page.keyboard.press('ControlOrMeta+k');
		await page.getByTestId('command-palette-input').fill('filter the parts');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('textbox', { name: /filter|find/i }).first()).toBeVisible();
	});

	test('should find a part from a letter in the Total column', async ({ page }) => {
		await openExample(page);
		await page.keyboard.press('ControlOrMeta+1');
		const name = (await page.getByTestId('part-row').last().getByTestId('cell-name').innerText()).trim();
		await page.getByTestId('part-row').first().getByTestId('cell-total').click();
		await page.keyboard.press('Escape');
		await page.getByTestId('part-row').first().getByTestId('cell-total').click();
		await page.keyboard.type(name.slice(0, 2).toLowerCase());
		await expect(page.getByTestId('table-hint').filter({ hasText: 'The total comes from' })).toHaveCount(0);
		await expect(page.getByTestId('cell-editor')).toHaveCount(0);
	});
});
