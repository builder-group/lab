import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { holdRoll, searchToAdd } from './helpers/adding';
import { canvasOn, documentOf } from './helpers/seed';

const BATTERY = 'electrical-eu/victron-lifepo4-12-100-smart';
const FUSE = 'electrical-eu/mega-fuse-150a';
const SWITCH = 'electrical-eu/master-switch-300a';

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

const selection = (page: Page): Promise<{ kind: string; id: string }[]> => page.evaluate(() => window.__yadoriCanvas.$selection.value);

test.describe('Delete', () => {
	test('should take only the connection, with a connection selected', async ({ page }) => {
		await batteryAndFuseWired(page);
		await expect.poll(() => selection(page).then((one) => one[0]?.kind)).toBe('run');
		await page.keyboard.press('Delete');
		const project = await documentOf(page);
		expect(Object.keys(project.runs)).toHaveLength(0);
		expect(Object.keys(project.placements)).toHaveLength(2);
	});

	test('should take the connection under the words of an open check, not the part the check is about', async ({ page }) => {
		await batteryAndFuseWired(page);
		// With something for the battery to feed, its problem speaks for itself on the canvas
		await pick(page, 'compressor fridge');
		await page.waitForTimeout(200);
		const fridge = await page.evaluate(() => {
			const project = window.__yadori.document();
			const part = Object.values(project.placements).find((one) => project.parts[one.partId]?.definition.name.includes('fridge'))?.partId ?? '';
			return { part, port: project.parts[part]?.definition.ports?.find((one) => one.facts?.['polarity']?.value === 'positive' || one.name.includes('+'))?.id ?? '' };
		});
		await canvasOn(page).drag(await portOn(page, FUSE, 'b'), await portOn(page, fridge.part, fridge.port));
		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');
		await page.keyboard.press('c');
		await page.getByTestId('checks-panel').getByRole('button', { name: /needs a BMS/ }).first().click();
		await expect.poll(() => selection(page)).toEqual([expect.objectContaining({ kind: 'placement' })]);
		const words = await page.getByTestId('check-pin-words').first().boundingBox();
		if (words == null) {
			throw new Error('No words');
		}
		// A spot on the connection, under the words
		const spot = await page.evaluate((box) => {
			const camera = window.__yadoriCanvas.$camera.value;
			const stage = (document.querySelector('[data-testid=canvas]') as HTMLElement).getBoundingClientRect();
			const route = Object.values(window.__yadori.document().runs)[0]?.route ?? [];
			for (let index = 0; index < route.length - 1; index++) {
				const [a, b] = [route[index], route[index + 1]];
				for (let along = 0; along <= 1; along += 0.02) {
					const x = stage.x + camera.x + ((a?.x ?? 0) + ((b?.x ?? 0) - (a?.x ?? 0)) * along) * camera.zoom;
					const y = stage.y + camera.y + ((a?.y ?? 0) + ((b?.y ?? 0) - (a?.y ?? 0)) * along) * camera.zoom;
					if (x > box.x + 28 && x < box.x + box.width && y > box.y && y < box.y + box.height) {
						return { x, y };
					}
				}
			}
			return null;
		}, words);
		if (spot == null) {
			throw new Error('The words lie clear of the connection, so this says nothing');
		}
		await page.mouse.move(spot.x, spot.y);
		await page.mouse.down();
		await page.mouse.up();
		await expect.poll(() => selection(page).then((one) => one[0]?.kind)).toBe('run');
		await page.keyboard.press('Delete');
		const project = await documentOf(page);
		expect(Object.keys(project.runs)).toHaveLength(1);
		expect(Object.keys(project.placements)).toHaveLength(3);
	});

	test('should not leave a connection lit while the pointer is on a mark', async ({ page }) => {
		await batteryAndFuseWired(page);
		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');
		await page.keyboard.press('c');
		await page.evaluate(() => {
			window.__yadoriCanvas.$hover.set({ kind: 'run', id: Object.keys(window.__yadori.document().runs)[0] ?? '', segment: 0, point: { x: 0, y: 0 } });
		});
		await page.getByTestId('check-pin').first().hover();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$hover.value)).toBeNull();
	});

	test('should say what went with a part, with Undo beside it', async ({ page }) => {
		await batteryAndFuseWired(page);
		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');
		const fuse = await portOn(page, FUSE, 'a');
		await page.evaluate(() => {
			const [id] = Object.entries(window.__yadori.document().placements).find(([, placement]) => placement.partId.includes('lifepo4')) ?? [];
			window.__yadoriCanvas.select([{ kind: 'placement', id: id ?? '' }]);
		});
		expect(fuse.x).toBeGreaterThan(0);
		await page.keyboard.press('Delete');
		const notice = page.getByTestId('notice');
		await expect(notice).toContainText('Victron LiFePO4');
		await expect(notice).toContainText('And the connection on it.');
		await notice.getByRole('button', { name: 'Undo' }).click();
		const project = await documentOf(page);
		expect(Object.keys(project.runs)).toHaveLength(1);
		expect(Object.keys(project.placements)).toHaveLength(2);
	});
});

test.describe('pressing a check', () => {
	test('should go to the thing at the zoom a person is working at', async ({ page }) => {
		await openExample(page);
		await page.evaluate(() => {
			const { x, y } = window.__yadoriCanvas.$camera.value;
			window.__yadoriCanvas.setCamera({ x, y, zoom: 0.5 });
		});
		await page.keyboard.press('c');
		await page.getByTestId('question-row').first().click();
		await page.getByTestId('question-place').first().click();
		await page.waitForTimeout(450);
		expect(await page.evaluate(() => window.__yadoriCanvas.$camera.value.zoom)).toBeLessThanOrEqual(0.5);
		expect((await selection(page)).length).toBeGreaterThan(0);
	});

	test('should open what is needed to choose a cable, and count one fewer once it is chosen', async ({ page }) => {
		await start(page);
		await pick(page, 'lifepo4 12.8v/100ah');
		await pick(page, 'mega fuse 150');
		await pick(page, 'master switch');
		await page.waitForTimeout(200);
		await canvasOn(page).drag(await portOn(page, BATTERY, 'b-pos'), await portOn(page, FUSE, 'a'));
		await page.keyboard.press('Escape');
		await canvasOn(page).drag(await portOn(page, FUSE, 'b'), await portOn(page, SWITCH, 'a'));
		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');
		await page.keyboard.press('c');
		const question = page.locator('[data-question=material]');
		await expect(question.getByTestId('question-count')).toHaveText('2');
		await question.getByTestId('question-row').click();
		await question.getByTestId('question-place').first().click();
		const menu = page.getByTestId('material-menu');
		await expect(menu).toBeVisible();
		await page.keyboard.type('10 awg');
		await page.keyboard.press('Enter');
		await expect(question.getByTestId('question-count')).toHaveText('1');
	});
});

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

test.describe('holding a roll', () => {
	test('should still draw with what is held from a row with nothing drawn yet', async ({ page }) => {
		await start(page);
		await pick(page, 'master switch');
		await page.getByTestId('add-roll').click();
		await page.getByTestId('add-search').fill('10 awg');
		await page.keyboard.press('Enter');
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$heldMaterial.value)).toBe('electrical-eu/battery-cable-10-awg');
		await page.keyboard.press('Escape');
		await holdRoll(page, 'electrical-eu/battery-cable-10-awg');
		expect(await page.evaluate(() => window.__yadoriCanvas.$heldMaterial.value)).toBe('electrical-eu/battery-cable-10-awg');
		await page.keyboard.press('Escape');
	});
});
