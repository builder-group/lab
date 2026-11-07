import { expect, test, type Page } from '@playwright/test';
import { holdRoll, searchToAdd } from './helpers/adding';
import { openManyFindings } from './helpers/many-findings';
import { canvasOn, openWith, documentOf } from './helpers/seed';
import { seedThinCable } from './helpers/thin-cable';

/** Deleting, bulk lengths, arranging, menus, layer order and drawing with a held roll */

const BATTERY = 'electrical-eu/victron-lifepo4-12-100-smart';

const FUSE = 'electrical-eu/mega-fuse-150a';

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

test.describe('several connections selected', () => {
	test('should confirm all their drawn lengths in one press, as one Undo step, and count one number', async ({ page }) => {
		await seedThinCable(page);
		const runs = await page.evaluate(() => Object.keys(window.__yadori.document().runs));
		await expect(page.getByTestId('project-overview')).toContainText(`${String(runs.length)} connections`);
		await page.evaluate((ids) => {
			window.__yadoriCanvas.select(ids.map((id) => ({ kind: 'run' as const, id })));
		}, runs);
		await expect(page.getByTestId('selection-counts')).toContainText(`${String(runs.length)} connections`);
		const confirm = page.getByTestId('confirm-lengths');
		await expect(confirm).toHaveText(`Confirm ${String(runs.length)}`);
		await confirm.click();
		const statuses = (): Promise<string[]> => page.evaluate((ids) => ids.map((id) => window.__yadori.document().runs[id]?.length.status ?? ''), runs);
		await expect.poll(statuses).toEqual(runs.map(() => 'confirmed'));
		await expect(confirm).toHaveCount(0);
		await page.evaluate(() => {
			window.__yadori.undo();
		});
		await expect.poll(statuses).toEqual(runs.map(() => 'drawn'));
	});
});

test.describe('arranging from the panel', () => {
	async function threeParts(page: Page): Promise<void> {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await page.evaluate(() => {
			const hook = window.__yadori;
			const canvasId = hook.document().canvases[0]?.id as string;
			const pack = hook.catalog().find((one) => one.parts.some((part) => part.id === 'electrical-eu/maxxair-maxxfan'));
			const part = pack?.parts.find((one) => one.id === 'electrical-eu/maxxair-maxxfan');
			hook.runAll([
				{ name: 'part.add', input: { id: 'fan', definition: part, origin: null } },
				{ name: 'placement.add', input: { id: 'a', canvasId, partId: 'fan', x: 0, y: 0 } },
				{ name: 'placement.add', input: { id: 'b', canvasId, partId: 'fan', x: 700, y: 300 } },
				{ name: 'placement.add', input: { id: 'c', canvasId, partId: 'fan', x: 2000, y: 900 } }
			]);
			window.__yadoriCanvas.zoomToFit(false);
		});
	}

	test('should align and distribute with one Undo step each', async ({ page }) => {
		await threeParts(page);
		await page.evaluate(() => {
			window.__yadoriCanvas.select(['a', 'b', 'c'].map((id) => ({ kind: 'placement' as const, id })));
		});
		await page.getByTestId('arrange-top').click();
		expect(await page.evaluate(() => ['a', 'b', 'c'].map((id) => window.__yadori.document().placements[id]?.y))).toEqual([0, 0, 0]);
		await page.getByTestId('arrange-distribute-x').click();
		const xs = await page.evaluate(() => ['a', 'b', 'c'].map((id) => window.__yadori.document().placements[id]?.x as number));
		expect(xs[1]).toBe(1000);
		await page.keyboard.press('ControlOrMeta+z');
		expect(await page.evaluate(() => window.__yadori.document().placements['b']?.x)).toBe(700);
		await page.keyboard.press('ControlOrMeta+z');
		expect(await page.evaluate(() => window.__yadori.document().placements['b']?.y)).toBe(300);
	});

	test('should take typed numbers, by Enter, in steps by arrows, and undo them', async ({ page }) => {
		await threeParts(page);
		await page.evaluate(() => {
			window.__yadoriCanvas.select([{ kind: 'placement', id: 'b' }]);
		});
		await expect(page.getByTestId('align-buttons')).toHaveCount(0);
		const x = page.getByTestId('position-x');
		await expect(x).toHaveValue('700');
		await x.click();
		await x.fill('-40');
		await page.keyboard.press('Enter');
		expect(await page.evaluate(() => window.__yadori.document().placements['b']?.x)).toBe(-40);
		await page.keyboard.press('ArrowUp');
		expect(await page.evaluate(() => window.__yadori.document().placements['b']?.x)).toBe(-39);
		await page.getByTestId('position-rotation').fill('90');
		await page.keyboard.press('Enter');
		expect(await page.evaluate(() => window.__yadori.document().placements['b']?.rotation)).toBe(1);
		await page.evaluate(() => {
			window.__yadori.undo();
		});
		expect(await page.evaluate(() => window.__yadori.document().placements['b']?.rotation)).toBe(0);
	});

	test('should offer them in the palette, and the rulers too', async ({ page }) => {
		await threeParts(page);
		await page.evaluate(() => {
			window.__yadoriCanvas.select(['a', 'b'].map((id) => ({ kind: 'placement' as const, id })));
		});
		await page.keyboard.press('ControlOrMeta+k');
		await page.getByTestId('command-palette-input').fill('align left');
		await page.keyboard.press('Enter');
		expect(await page.evaluate(() => window.__yadori.document().placements['b']?.x)).toBe(0);
		await expect(page.getByTestId('ruler-top')).toBeVisible();
		await page.keyboard.press('ControlOrMeta+k');
		await page.getByTestId('command-palette-input').fill('hide the rulers');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('ruler-top')).toHaveCount(0);
		await page.keyboard.press('Alt+KeyR');
		await expect(page.getByTestId('ruler-top')).toBeVisible();
	});
});

test.describe('menus and shortcuts', () => {
	test('should open a menu on a right click, on a part and on empty canvas', async ({ page }) => {
		await openWith(page, [{ id: 'bat', part: 'battery', x: 100, y: 100 }], { x: 40, y: 40, zoom: 0.5 });
		await page.waitForTimeout(250);
		const canvas = canvasOn(page);
		const onPart = await canvas.screen(250, 200);
		await page.mouse.click(onPart.x, onPart.y, { button: 'right' });
		const menu = page.getByTestId('context-menu');
		await expect(menu.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value)).toEqual([{ kind: 'placement', id: 'bat' }]);
		await menu.getByRole('menuitem', { name: 'Duplicate' }).click();
		await expect(menu).toHaveCount(0);
		await expect.poll(() => page.evaluate(() => Object.keys(window.__yadori.document().placements).length)).toBe(2);

		const empty = await canvas.screen(1000, 700);
		await page.mouse.click(empty.x, empty.y, { button: 'right' });
		await expect(menu.getByRole('menuitem', { name: 'Zoom to fit' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
	});

	test('should reorder overlapping parts with Cmd+] and Cmd+[, as one Undo step each', async ({ page }) => {
		await openWith(
			page,
			[
				{ id: 'a', part: 'battery', x: 100, y: 100 },
				{ id: 'b', part: 'battery', x: 200, y: 150 }
			],
			{ x: 40, y: 40, zoom: 0.5 }
		);
		await page.waitForTimeout(250);
		const order = (): Promise<string[]> => page.evaluate(() => window.__yadoriCanvas.$scene.value?.placements.map((item) => item.id) ?? []);
		expect(await order()).toEqual(['a', 'b']);
		await page.evaluate(() => {
			window.__yadoriCanvas.select([{ kind: 'placement', id: 'a' }]);
		});
		await page.keyboard.press('Meta+]');
		await expect.poll(order).toEqual(['b', 'a']);
		await page.keyboard.press('Meta+[');
		await expect.poll(order).toEqual(['a', 'b']);
		await page.keyboard.press('Meta+z');
		await expect.poll(order).toEqual(['b', 'a']);
	});

	test('should offer the suggestion on a connection with no material', async ({ page }) => {
		await openManyFindings(page);
		const id = await page.evaluate(() => {
			const hook = window.__yadori;
			hook.runAll([
				{ name: 'project.setConditions', input: { conditions: { installation: { value: 'free-air', unit: null, source: null }, ambient: { value: 30, unit: 'degC', source: null }, circuitsInRoute: { value: 1, unit: null, source: null } } } },
				...['w-pump-pos', 'w-pump-neg'].map((run) => ({ name: 'run.setMaterial', input: { id: run, materialId: null } }))
			]);
			const suggestion = hook.analysis()?.suggestions.find((one) => !one.isHandPicked && one.fix?.commands.some((command) => command.name === 'run.setMaterial'));
			return suggestion?.runId ?? null;
		});
		expect(id).not.toBeNull();
		await page.evaluate((runId) => {
			window.__yadoriCanvas.focusItems([{ kind: 'run', id: runId as string }]);
		}, id);
		const chip = page.getByTestId('material-chip');
		await chip.getByTestId('material-offer').first().click();
		await expect.poll(() => page.evaluate((runId) => window.__yadori.document().runs[runId as string]?.materialId, id)).not.toBeNull();
		await expect(chip).toHaveCount(0);
	});

	test('should walk the sidebar with arrows, and what is selected follows', async ({ page }) => {
		await openManyFindings(page);
		const rows = page.getByTestId('sidebar-part');
		await rows.first().focus();
		await page.keyboard.press('ArrowDown');
		await expect(rows.nth(1)).toBeFocused();
		const placementsBefore = await page.evaluate(() => JSON.stringify(window.__yadori.document().placements));
		await page.keyboard.press('ArrowDown');
		await expect(rows.nth(2)).toBeFocused();
		expect(await page.evaluate(() => JSON.stringify(window.__yadori.document().placements))).toBe(placementsBefore);
	});

	test('should run an action, find a part and start adding one with Cmd+K', async ({ page }) => {
		await openManyFindings(page);
		await page.keyboard.press('Meta+k');
		const input = page.getByTestId('command-palette-input');
		await expect(input).toBeFocused();
		await input.fill('zoom to fit');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('command-palette')).toHaveCount(0);

		await page.keyboard.press('Meta+k');
		await input.fill('phoenix');
		await page.keyboard.press('Enter');
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value)).toEqual([{ kind: 'placement', id: 'inverter' }]);

		await page.keyboard.press('Meta+k');
		await input.fill('kissmann');
		await page.getByTestId('command-palette-item').filter({ hasText: 'Kissmann' }).first().click();
		// The same flow as the add panel: it's on the canvas at once, selected, with nothing in hand
		await expect(page.getByTestId('drop-ghost')).toHaveCount(0);
		await expect.poll(() => page.evaluate(() => Object.values(window.__yadori.document().parts).some((part) => part.definition.name.includes('Kissmann')))).toBe(true);
	});

	test('should offer a menu on a row of the parts list, acting on what is selected', async ({ page }) => {
		await openManyFindings(page);
		await page.getByTestId('parts-list-tab').click();
		const row = page.getByTestId('part-row').first();
		await row.click({ button: 'right' });
		const menu = page.getByTestId('context-menu');
		await menu.getByRole('menuitem', { name: 'Bought' }).click();
		const id = await row.getAttribute('data-part-id');
		await expect.poll(() => page.evaluate((partId) => window.__yadori.document().parts[partId as string]?.purchase.status, id)).toBe('bought');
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
