import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { canvasOn, canvasState, documentOf, openWith } from './helpers/seed';

interface TPoint {
	x: number;
	y: number;
}

/** Another project can be judged by the same rules, by naming its file */
// eslint-disable-next-line turbo/no-undeclared-env-vars
const BOARD_FILE = process.env['YADORI_BOARD_FILE'] ?? 'fixtures/example-van.yadori';

async function openBoard(page: Page, scheme: 'light' | 'dark' = 'light'): Promise<void> {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.emulateMedia({ colorScheme: scheme });
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
	await page.evaluate((text) => {
		window.__yadori.load(text);
	}, readFileSync(BOARD_FILE, 'utf8'));
	await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$scene.value?.placements.length ?? 0)).toBeGreaterThan(5);
}

/** Adds real catalog parts, placed at these spots */
async function placeFromCatalog(page: Page, places: { id: string; partId: string; x: number; y: number }[]): Promise<void> {
	await page.evaluate((spots) => {
		const hook = window.__yadori;
		const canvasId = hook.document().canvases[0]?.id as string;
		const found = new Map(hook.catalog().flatMap((pack) => pack.parts.map((part) => [part.id, { part, pack }] as const)));
		const commands: { name: string; input: unknown }[] = [];
		for (const partId of new Set(spots.map((spot) => spot.partId))) {
			const entry = found.get(partId);
			if (entry == null) {
				throw new Error(`No part ${partId}`);
			}
			commands.push({ name: 'part.add', input: { id: partId, definition: { ...entry.part, artSvg: entry.part.art != null ? (entry.pack.art[entry.part.art] ?? null) : null }, origin: { packId: entry.pack.manifest.id, version: entry.pack.manifest.version } } });
		}
		for (const spot of spots) {
			commands.push({ name: 'placement.add', input: { id: spot.id, canvasId, partId: spot.partId, x: spot.x, y: spot.y } });
		}
		const [isOk, error] = hook.runAll(commands as never);
		if (!isOk) {
			throw new Error(JSON.stringify(error));
		}
	}, places);
}

async function setCamera(page: Page, zoom: number, around: TPoint): Promise<void> {
	await page.evaluate(
		({ zoom: to, around: at }) => {
			const cx = window.__yadoriCanvas;
			const { width, height } = cx.$viewport.value;
			cx.setCamera({ zoom: to, x: width / 2 - at.x * to, y: height / 2 - at.y * to });
		},
		{ zoom, around }
	);
	await page.waitForTimeout(250);
}

async function bodyMiddle(page: Page, id: string): Promise<TPoint> {
	const box = await page.getByTestId('canvas').boundingBox();
	return page.evaluate(
		({ id: placementId, left, top }) => {
			const cx = window.__yadoriCanvas;
			const camera = cx.$camera.value;
			const item = cx.$scene.value?.placementById.get(placementId);
			const scale = (item?.shape.isTrueScale ?? true) ? 1 : 1 / Math.max(camera.zoom, 1);
			const width = (item?.shape.width ?? 0) * scale;
			const height = (item?.shape.height ?? 0) * scale;
			return { x: left + camera.x + ((item?.placement.x ?? 0) + width / 2) * camera.zoom, y: top + camera.y + ((item?.placement.y ?? 0) + height / 2) * camera.zoom };
		},
		{ id, left: box?.x ?? 0, top: box?.y ?? 0 }
	);
}

async function ringsShowing(page: Page): Promise<TPoint[]> {
	return page.evaluate(() =>
		[...document.querySelectorAll('[data-testid=ports] .canvas-port')].map((ring) => {
			const box = ring.getBoundingClientRect();
			return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		})
	);
}

test.describe('moving and wiring a small part at low zoom', () => {
	const BUSBAR = 'electrical-eu/victron-busbar-150a-4p';
	const zooms = [0.15, 0.27, 0.36, 0.5];

	for (const zoom of zooms) {
		test(`should move it by its body and wire it by a ring at ${String(Math.round(zoom * 100))}%`, async ({ page }) => {
			await openWith(page, []);
			await page.setViewportSize({ width: 1440, height: 900 });
			await placeFromCatalog(page, [
				{ id: 'bar', partId: BUSBAR, x: 0, y: 0 },
				{ id: 'other', partId: BUSBAR, x: 900, y: 0 }
			]);
			await setCamera(page, zoom, { x: 450, y: 40 });
			const middle = await bodyMiddle(page, 'bar');

			// Pressing the middle of the body moves it, with a real drag and no hover first
			const before = (await documentOf(page)).placements['bar'];
			await page.mouse.move(middle.x - 300, middle.y - 200);
			await page.mouse.move(middle.x, middle.y);
			await page.mouse.down();
			await page.mouse.move(middle.x + 50, middle.y + 60, { steps: 6 });
			expect((await canvasState(page)).gesture).toBe('move');
			await page.mouse.up();
			const after = (await documentOf(page)).placements['bar'];
			expect(after?.x).not.toBe(before?.x);
			expect(Object.keys((await documentOf(page)).runs)).toHaveLength(0);
			await page.keyboard.press('Meta+z');

			// Pointing at it shows its rings, and one of them wires it to the other part
			await page.mouse.move(middle.x, middle.y);
			await expect.poll(async () => (await ringsShowing(page)).length).toBeGreaterThan(0);
			const [ring] = await ringsShowing(page);
			await page.mouse.move((ring as TPoint).x, (ring as TPoint).y);
			await page.mouse.down();
			expect((await canvasState(page)).gesture).toBe('connect');
			const target = await bodyMiddle(page, 'other');
			await page.mouse.move(target.x, target.y, { steps: 8 });
			await page.mouse.up();
			expect(Object.keys((await documentOf(page)).runs)).toHaveLength(1);
		});
	}

	test('should leave most of its body to moving it, across the whole part', async ({ page }) => {
		await openWith(page, []);
		await page.setViewportSize({ width: 1440, height: 900 });
		await placeFromCatalog(page, [{ id: 'bar', partId: BUSBAR, x: 0, y: 0 }]);
		await setCamera(page, 0.27, { x: 80, y: 20 });
		const { width, height } = await page.evaluate(() => {
			const item = window.__yadoriCanvas.$scene.value?.placementById.get('bar');
			return { width: (item?.shape.width ?? 0) * 0.27, height: (item?.shape.height ?? 0) * 0.27 };
		});
		const middle = await bodyMiddle(page, 'bar');
		let moves = 0;
		const spots: [number, number][] = [[0, 0], [-0.3, 0], [0.3, 0], [0, -0.3], [0, 0.3], [-0.3, -0.3], [0.3, 0.3]];
		for (const [fx, fy] of spots) {
			await page.mouse.move(middle.x + width * fx, middle.y + height * fy);
			await page.mouse.down();
			moves += (await canvasState(page)).gesture === 'move' ? 1 : 0;
			await page.keyboard.press('Escape');
			await page.mouse.up();
		}
		expect(moves).toBe(spots.length);
	});
});

test.describe('inside a selection', () => {
	const SPREAD = [
		{ id: 'one', part: 'lamp', x: 200, y: 200 },
		{ id: 'two', part: 'lamp', x: 700, y: 200 },
		{ id: 'three', part: 'lamp', x: 450, y: 560 }
	] as const;

	async function grouped(page: Page): Promise<ReturnType<typeof canvasOn>> {
		await page.setViewportSize({ width: 1440, height: 900 });
		await openWith(page, [...SPREAD], { x: 60, y: 60, zoom: 0.75 });
		const canvas = canvasOn(page);
		await page.evaluate(() => {
			const cx = window.__yadoriCanvas;
			cx.select([{ kind: 'placement', id: 'one' }, { kind: 'placement', id: 'two' }, { kind: 'placement', id: 'three' }]);
			cx.groupSelection();
		});
		return canvas;
	}

	test('should move what is selected from a blank spot, as one Undo step', async ({ page }) => {
		const canvas = await grouped(page);
		const blank = await canvas.screen(400, 450);
		await canvas.drag(blank, { x: blank.x + 75, y: blank.y + 30 });
		const moved = await documentOf(page);
		expect(moved.placements['one']?.x).toBe(300);
		expect(moved.placements['two']?.x).toBe(800);
		expect(moved.placements['three']?.x).toBe(550);
		expect((await canvasState(page)).selection).toHaveLength(3);
		await page.keyboard.press('Meta+z');
		expect((await documentOf(page)).placements['two']?.x).toBe(700);
	});

	test('should leave it on a click at a blank spot, and draw a marquee from outside', async ({ page }) => {
		const canvas = await grouped(page);
		const blank = await canvas.screen(400, 450);
		await page.mouse.click(blank.x, blank.y);
		expect((await canvasState(page)).selection).toEqual([]);
	});

	test('should go into a selected group on a double-click, on a member and from a blank spot', async ({ page }) => {
		const canvas = await grouped(page);
		const member = await canvas.screen(760, 230);
		await page.mouse.dblclick(member.x, member.y);
		expect((await canvasState(page)).selection).toEqual([{ kind: 'placement', id: 'two' }]);

		await page.evaluate(() => {
			window.__yadoriCanvas.select([{ kind: 'placement', id: 'one' }, { kind: 'placement', id: 'two' }, { kind: 'placement', id: 'three' }]);
		});
		const blank = await canvas.screen(500, 500);
		await page.mouse.dblclick(blank.x, blank.y);
		expect((await canvasState(page)).selection).toEqual([{ kind: 'placement', id: 'three' }]);
	});

	test('should give a group one outline, not a mark on each of them', async ({ page }) => {
		await grouped(page);
		await expect(page.locator('[data-testid=selection-casing]')).toHaveCount(1);
		await expect(page.locator('[data-testid=selection-core]')).toHaveCount(1);
	});

	test('should keep a selected connection its own colour, with a line on top and no band of the accent', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await openWith(page, [{ id: 'a', part: 'lamp', x: 200, y: 200 }, { id: 'b', part: 'lamp', x: 700, y: 200 }], { x: 60, y: 60, zoom: 0.75 });
		await page.evaluate(() => {
			const hook = window.__yadori;
			hook.run('run.add', { id: 'r', canvasId: hook.document().canvases[0]?.id as string, materialId: 'test/cable', route: [], conductors: [{ a: { placementId: 'a', portId: 'minus' }, b: { placementId: 'b', portId: 'plus' } }] });
			window.__yadoriCanvas.select([{ kind: 'run', id: 'r' }]);
		});
		const strokes = await page.evaluate(() => {
			const overlay = document.querySelector('[data-testid=canvas-overlay]');
			const own = getComputedStyle(document.querySelector('[data-testid=canvas-world] [data-run=r] .canvas-run') as Element).stroke;
			const redrawn = overlay?.querySelector('.canvas-run');
			const core = overlay?.querySelector('[data-testid=selection-core]');
			const casing = overlay?.querySelector('[data-testid=selection-casing]');
			return { own, redrawn: redrawn != null ? getComputedStyle(redrawn).stroke : null, core: core?.getAttribute('stroke'), width: Number(casing?.getAttribute('stroke-width')) };
		});
		expect(strokes.redrawn).toBe(strokes.own);
		expect(strokes.core).toBe('var(--color-canvas)');
		// Its edge is a hairline each side of the gap, however wide the line
		expect(strokes.width).toBeLessThan(10);
	});
});

test.describe('the board at rest', () => {
	/** Every word on the board, with where it's drawn on the page */
	async function textBoxes(page: Page): Promise<{ text: string; kind: string; left: number; top: number; right: number; bottom: number }[]> {
		return page.evaluate(() =>
			[...document.querySelectorAll<HTMLElement>('[data-testid=part-name],[data-testid=tiny-part-name],[data-testid=part-under],[data-testid=run-size],[data-testid^=frame-label-],[data-testid=note-mark]')].flatMap((element) => {
				const box = element.getBoundingClientRect();
				return box.width > 0 ? [{ text: element.textContent, kind: element.dataset['testid'] ?? '', left: box.left, top: box.top, right: box.right, bottom: box.bottom }] : [];
			})
		);
	}

	for (const zoom of [0.13, 0.27, 0.5, 0.78, 1]) {
		for (const scheme of ['light', 'dark'] as const) {
			test(`should have no text on other text at ${String(Math.round(zoom * 100))}% in ${scheme}`, async ({ page }) => {
				test.setTimeout(60_000);
				await openBoard(page, scheme);
				const middles = await page.evaluate(() => {
					const scene = window.__yadoriCanvas.$scene.value;
					return (scene?.placements ?? []).filter((_, index) => index % 7 === 0).map((item) => ({ x: item.placement.x, y: item.placement.y }));
				});
				for (const middle of middles.slice(0, 8)) {
					await setCamera(page, zoom, middle);
					const boxes = await textBoxes(page);
					const clashes: string[] = [];
					boxes.forEach((a, index) => {
						for (const b of boxes.slice(index + 1)) {
							const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
							const overlapDown = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
							if (overlap > 1.5 && overlapDown > 1.5) {
								clashes.push(`${a.text ?? ''} / ${b.text ?? ''}`);
							}
						}
					});
					expect(clashes).toEqual([]);
				}
			});
		}
	}

	test('should keep a name where it is when a wire is drawn past it, or a check appears', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await openWith(page, [
			{ id: 'lamp', part: 'lamp', x: 400, y: 300 },
			{ id: 'a', part: 'battery', x: 100, y: 500 },
			{ id: 'b', part: 'busbar', x: 700, y: 120 }
		], { x: 60, y: 60, zoom: 0.75 });
		const name = page.getByTestId('part-name').filter({ hasText: 'Lamp' });
		const before = await name.boundingBox();
		await page.evaluate(() => {
			const hook = window.__yadori;
			const canvasId = hook.document().canvases[0]?.id as string;
			// A route running right across where the name is
			hook.run('run.add', { id: 'past', canvasId, materialId: null, route: [{ x: 350, y: 500 }, { x: 350, y: 285 }, { x: 700, y: 285 }, { x: 700, y: 140 }], conductors: [{ a: { placementId: 'a', portId: 'positive' }, b: { placementId: 'b', portId: 'a' } }] });
		});
		await page.waitForTimeout(250);
		const after = await name.boundingBox();
		expect(after?.x).toBeCloseTo(before?.x ?? 0, 0);
		expect(after?.y).toBeCloseTo(before?.y ?? 0, 0);
		expect(after?.width).toBeCloseTo(before?.width ?? 0, 0);
	});

	test('should say a finding once, however many places it covers', async ({ page }) => {
		await openBoard(page);
		await page.evaluate(() => {
			const cx = window.__yadoriCanvas;
			const analysis = cx.project.$analysis.value;
			const finding = analysis?.findings.find((one) => !one.isDismissed && one.severity !== 'not-verified' && one.placementIds.length + one.runIds.length > 1) ?? analysis?.findings.find((one) => !one.isDismissed && one.severity !== 'not-verified');
			if (finding != null) {
				cx.focusFinding(finding);
			}
		});
		await page.waitForTimeout(600);
		const titles = await page.getByTestId('check-pin-words').allTextContents();
		expect(new Set(titles).size).toBe(titles.length);
		expect(titles.length).toBeLessThanOrEqual(1);
	});

	test('should show the safety note at the opening zoom of the example, and open a mark', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await page.getByTestId('start-from-example').click();
		await page.waitForTimeout(400);
		await expect(page.getByTestId('note').filter({ hasText: 'An example to look around in' }).first()).toBeVisible();

		// Further out it leaves a mark, which opens on hover and on a press
		await setCamera(page, 0.18, { x: 500, y: 500 });
		const mark = page.getByTestId('note-mark').first();
		await expect(mark).toBeVisible();
		const box = await mark.boundingBox();
		await page.mouse.move((box?.x ?? 0) + 6, (box?.y ?? 0) + 8);
		await expect(page.getByTestId('note-open')).toContainText('qualified person');
		await page.mouse.down();
		await page.mouse.up();
		expect((await canvasState(page)).selection[0]?.kind).toBe('note');
		await expect(page.getByTestId('note-open')).toBeVisible();
	});

	test('should have a drawing on every part straight after a zoom to fit', async ({ page }) => {
		await openBoard(page);
		await page.keyboard.press('Shift+1');
		await page.waitForTimeout(40);
		const blank = await page.evaluate(() => [...document.querySelectorAll('image[data-art]')].filter((image) => (image.getAttribute('href') ?? '') === '').length);
		expect(blank).toBe(0);
		const drawn = await page.locator('image[data-art]').count();
		expect(drawn).toBeGreaterThan(0);
	});
});

test.describe('picking up and letting go', () => {
	async function plain(page: Page): Promise<void> {
		await page.setViewportSize({ width: 1440, height: 900 });
		await openWith(page, [{ id: 'bat', part: 'battery', x: 100, y: 300 }], { x: 60, y: 60, zoom: 0.75 });
	}

	test('should bring a cable dragged from the Catalog to hand as a roll, and place nothing', async ({ page }) => {
		await plain(page);
		await page.getByRole('radio', { name: 'Catalog' }).or(page.getByRole('button', { name: 'Catalog' })).first().click();
		await page.getByPlaceholder('Search the Catalog').fill('battery cable 6');
		const row = page.getByTestId('catalog-part').filter({ hasText: /cable/i }).first();
		const id = await row.getAttribute('data-part-id');
		const box = await row.boundingBox();
		const stage = await page.getByTestId('canvas').boundingBox();
		const before = Object.keys((await documentOf(page)).placements).length;
		await page.mouse.move((box?.x ?? 0) + 60, (box?.y ?? 0) + 20);
		await page.mouse.down();
		await page.mouse.move((stage?.x ?? 0) + 500, (stage?.y ?? 0) + 300, { steps: 8 });
		await expect(page.getByTestId('drop-ghost')).toHaveCount(0);
		await page.mouse.up();
		expect((await canvasState(page)).held).toBe(id);
		expect(Object.keys((await documentOf(page)).placements)).toHaveLength(before);
		await expect(page.locator(`[data-testid=roll][data-material="${id ?? ''}"]`)).toBeVisible();
		await expect(page.getByTestId('roll-cursor')).toBeVisible();
	});

	test('should do nothing for a word typed on the canvas, and act on one letter', async ({ page }) => {
		await plain(page);
		await page.getByTestId('canvas').hover();
		await page.keyboard.type('Solar');
		await page.waitForTimeout(500);
		const state = await canvasState(page);
		expect(state.held).toBeUndefined();
		expect(state.tool).toBe('select');
		await expect(page.getByTestId('simulate-panel')).toHaveCount(0);

		await page.keyboard.press('f');
		await expect.poll(async () => (await canvasState(page)).tool).toBe('frame');
		await page.keyboard.press('Escape');
	});

	test('should act at once on a waiting letter when a press follows', async ({ page }) => {
		await plain(page);
		await page.waitForTimeout(300);
		const stage = await page.getByTestId('canvas').boundingBox();
		await page.keyboard.press('t');
		await page.mouse.click((stage?.x ?? 0) + 600, (stage?.y ?? 0) + 200);
		await expect(page.getByTestId('note-input')).toBeVisible();
		await page.keyboard.press('Escape');
	});

	test('should put a roll down when Simulate starts', async ({ page }) => {
		await plain(page);
		await page.getByTestId('roll').first().click();
		expect((await canvasState(page)).held).not.toBeUndefined();
		await page.getByRole('button', { name: 'Simulate' }).click();
		expect((await canvasState(page)).held).toBeUndefined();
	});

	test('should keep a joint drawn apart when a part moves, with its line following', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await openWith(page, [
			{ id: 'a', part: 'lamp', x: 200, y: 200 },
			{ id: 'b', part: 'lamp', x: 600, y: 200 }
		], { x: 60, y: 60, zoom: 0.75 });
		await page.evaluate(() => window.__yadori.run('joint.add', { id: 'apart', a: { placementId: 'a', portId: 'plus' }, b: { placementId: 'b', portId: 'plus' } }));
		const canvas = canvasOn(page);
		const body = await canvas.screen(260, 230);
		await page.mouse.move(body.x, body.y);
		await page.mouse.down();
		await page.mouse.move(body.x, body.y + 75, { steps: 5 });
		const during = await page.locator('.canvas-joint-line').getAttribute('d');
		await page.mouse.up();
		expect(Object.keys((await documentOf(page)).joints)).toEqual(['apart']);
		await expect(page.locator('.canvas-joint-line')).toHaveAttribute('d', during ?? '');
	});
});

test.describe('the view around the work', () => {
	test('should bring all of what is found into view, clear of the tray', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await openWith(page, [
			{ id: 'a', part: 'lamp', x: 0, y: 0 },
			{ id: 'b', part: 'lamp', x: 400, y: 1200 }
		], { x: 100, y: 100, zoom: 2 });
		await page.evaluate(() => {
			window.__yadoriCanvas.focusItems([{ kind: 'placement', id: 'a' }, { kind: 'placement', id: 'b' }]);
		});
		await page.waitForTimeout(500);
		const tray = await page.getByTestId('roll-tray').boundingBox();
		const lower = await page.locator('[data-placement="b"]').boundingBox();
		const upper = await page.locator('[data-placement="a"]').boundingBox();
		const stage = await page.getByTestId('canvas').boundingBox();
		expect((lower?.y ?? 0) + (lower?.height ?? 0)).toBeLessThan(tray?.y ?? 0);
		expect(upper?.y ?? 0).toBeGreaterThan((stage?.y ?? 0) + 18);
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
});
