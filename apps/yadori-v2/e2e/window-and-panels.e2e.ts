import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { addToList, searchToAdd } from './helpers/adding';
import { openManyFindings } from './helpers/many-findings';
import { seedThinCable } from './helpers/thin-cable';

/** The window, the right column, rulers, focus rings and panels on a small window */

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

test.describe('the window', () => {
	test('should keep the name where it is, whatever the title bar holds', async ({ page }) => {
		await seedThinCable(page);
		const centre = async (): Promise<number> => {
			const box = await page.getByTestId('document-name').boundingBox();
			return (box?.x ?? 0) + (box?.width ?? 0) / 2;
		};
		const before = await centre();
		await page.getByTestId('canvas-add').click();
		await page.getByTestId('canvas-add').click();
		expect(Math.abs((await centre()) - before)).toBeLessThan(1);
	});

	test('should open as one surface, with the first part moving nothing', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await start(page);
		const add = await page.getByTestId('empty-add').boundingBox();
		const name = await page.getByTestId('document-name').boundingBox();
		expect(Math.abs((add?.x ?? 0) + (add?.width ?? 0) / 2 - ((name?.x ?? 0) + (name?.width ?? 0) / 2))).toBeLessThan(2);
		await expect(page.getByTestId('roll-shelf')).toHaveCount(0);
		const stage = await page.getByTestId('canvas').boundingBox();
		await addToList(page, 'master switch');
		await expect(page.getByTestId('roll-shelf')).toBeVisible();
		expect(await page.getByTestId('canvas').boundingBox()).toEqual(stage);
	});
});

test.describe('status lines and names', () => {
	test('should not keep a line about the last project on the next one', async ({ page }) => {
		await openExample(page);
		await page.keyboard.press('ControlOrMeta+1');
		await page.getByTestId('part-row').first().getByTestId('cell-name').click();
		await page.keyboard.press('Escape');
		await page.keyboard.type('zzz');
		await expect(page.getByTestId('table-hint')).toBeVisible();
		await page.evaluate((text) => window.__yadori.load(text, '/another/project.yadori'), readFileSync('fixtures/example-van.yadori', 'utf8'));
		await expect(page.getByTestId('table-hint').filter({ hasText: 'No part starts' })).toHaveCount(0);
	});

	test('should say a cut-off name in full soon after the pointer rests on it', async ({ page }) => {
		await openExample(page);
		const cut = await page.evaluate(() => {
			const element = [...window.document.querySelectorAll('[data-testid="parts-panel"] .truncate')].find((one) => one.scrollWidth > one.clientWidth);
			const box = element?.getBoundingClientRect();
			return box != null ? { x: box.x + box.width / 2, y: box.y + box.height / 2, text: element?.textContent } : null;
		});
		expect(cut).not.toBeNull();
		await page.mouse.move(cut?.x ?? 0, cut?.y ?? 0);
		await expect(page.getByTestId('name-tip')).toHaveText(cut?.text ?? '', { timeout: 800 });
	});
});

test.describe('the right column with Checks open', () => {
	test('should keep what is selected a press away while Checks is open', async ({ page }) => {
		await openExample(page);
		await selectCable(page);
		await page.keyboard.press('c');
		await expect(page.getByTestId('checks-panel')).toBeVisible();
		const dock = page.getByTestId('selection-dock');
		await expect(dock).toBeVisible();
		await dock.getByTestId('selection-dock-toggle').click();
		await expect(dock.getByTestId('selection-dock-detail').getByTestId('material-button')).toBeVisible();
		await expect(page.getByTestId('checks-panel')).toBeVisible();
	});
});

test.describe('focus rings', () => {
	test('should show no ring from a press followed by a shortcut, and one from Tab', async ({ page }) => {
		await openExample(page);
		const tab = page.getByText('Parts list', { exact: true }).first();
		await tab.click();
		await page.keyboard.press('Shift');
		const outline = await tab.evaluate((element) => getComputedStyle(element).outlineStyle);
		expect(outline).toBe('none');
		// Tab moves through the parts on a canvas, so this asks for what Tab would do in a form: focus while the keyboard is in use
		const focused = await tab.evaluate((element) => {
			(element as HTMLElement).focus();
			return getComputedStyle(element).outlineStyle;
		});
		expect(focused).toBe('solid');
	});
});

test.describe('rulers', () => {
	test('should come with the first part, and stay hidden once hidden', async ({ page }) => {
		await start(page);
		await expect(page.getByTestId('ruler-top')).toHaveCount(0);
		await pick(page, 'master switch');
		await expect(page.getByTestId('ruler-top')).toBeVisible();
		await page.keyboard.press('Alt+KeyR');
		await expect(page.getByTestId('ruler-top')).toHaveCount(0);
		await page.reload();
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await pick(page, 'master switch');
		await expect(page.getByTestId('ruler-top')).toHaveCount(0);
	});
});

test.describe('panels on a small window', () => {
	for (const [width, height] of [
		[1280, 800],
		[1100, 700]
	] as const) {
		test(`should fit their text at ${String(width)} by ${String(height)}`, async ({ page }) => {
			await page.setViewportSize({ width, height });
			await openManyFindings(page);
			await page.evaluate(() => {
				const hook = window.__yadori;
				hook.runAll([
					{ name: 'run.setMaterial', input: { id: 'w-pump-pos', materialId: 'electrical-eu/h07v-k-25' } },
					{ name: 'run.confirmLength', input: { id: 'w-pump-pos', metres: 300 } },
					{ name: 'project.setConditions', input: { conditions: { installation: { value: 'on-surface', unit: null, source: null }, ambient: { value: 30, unit: 'degC', source: null }, circuitsInRoute: { value: 1, unit: null, source: null } } } }
				]);
				const finding = hook.analysis()?.findings.find((one) => one.runIds.includes('w-pump-pos') && one.guideId === 'voltage-drop' && one.severity === 'warning');
				if (finding != null) {
					window.__yadoriCanvas.focusFinding(finding);
				}
			});
			await page.getByTestId('show-working').first().click();
			await page.getByTestId('working-guide-link').first().click();
			await expect(page.getByTestId('guide-numbers-note')).toBeVisible();
			await page.waitForTimeout(350);

			const fits = await page.evaluate(() => {
				const slot = document.querySelector('[data-testid=right-slot]')?.getBoundingClientRect();
				const held = [...document.querySelectorAll('[data-testid=guide-article] p, [data-testid=guide-article] pre, [data-testid=guide-article] li, [data-testid=guide-article] td, [data-testid=guide-article] h2')];
				return {
					isInWindow: slot != null && slot.right <= window.innerWidth + 0.5,
					cut: held.filter((element) => (element.tagName === 'PRE' && element.scrollWidth > element.clientWidth + 1) || element.getBoundingClientRect().right > (slot?.right ?? 0)).map((element) => element.textContent?.slice(0, 40))
				};
			});
			expect(fits).toEqual({ isInWindow: true, cut: [] });
		});
	}
});
