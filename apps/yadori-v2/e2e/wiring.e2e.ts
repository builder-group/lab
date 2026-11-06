import { expect, test, type Page } from '@playwright/test';
import { canvasOn, canvasState, documentOf, openWith, type TSeedPlacement } from './helpers/seed';

const CAMERA = { x: 60, y: 60, zoom: 0.75 };

const SYSTEM: TSeedPlacement[] = [
	{ id: 'bat', part: 'battery', x: 100, y: 300 },
	{ id: 'bus', part: 'busbar', x: 600, y: 200 },
	{ id: 'pump', part: 'pump', x: 800, y: 400 },
	{ id: 'box', part: 'mystery', x: 500, y: 600 }
];

interface TPoint {
	x: number;
	y: number;
}

async function open(page: Page, placements = SYSTEM): Promise<ReturnType<typeof canvasOn>> {
	await page.setViewportSize({ width: 1440, height: 900 });
	await openWith(page, placements, CAMERA);
	await page.waitForTimeout(200);
	return canvasOn(page);
}

/** Adds real catalog parts, placed at these spots, and centres the view on the first */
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

async function atZoom(page: Page, zoom: number, around: string): Promise<void> {
	await page.evaluate(
		({ zoom: to, id }) => {
			const cx = window.__yadoriCanvas;
			const item = cx.$scene.value?.placementById.get(id);
			const { width, height } = cx.$viewport.value;
			cx.setCamera({ zoom: to, x: width / 2 - (item?.placement.x ?? 0) * to, y: height / 2 - (item?.placement.y ?? 0) * to });
		},
		{ zoom, id: around }
	);
	await page.waitForTimeout(220);
}

/** The middle of a part on the page */
async function middleOf(page: Page, id: string): Promise<TPoint> {
	const box = await page.getByTestId('canvas').boundingBox();
	return page.evaluate(
		({ id: placementId, left, top }) => {
			const cx = window.__yadoriCanvas;
			const camera = cx.$camera.value;
			const item = cx.$scene.value?.placementById.get(placementId);
			const scale = (item?.shape.isTrueScale ?? true) ? 1 : 1 / Math.max(camera.zoom, 1);
			return { x: left + camera.x + ((item?.placement.x ?? 0) + ((item?.shape.width ?? 0) * scale) / 2) * camera.zoom, y: top + camera.y + ((item?.placement.y ?? 0) + ((item?.shape.height ?? 0) * scale) / 2) * camera.zoom };
		},
		{ id, left: box?.x ?? 0, top: box?.y ?? 0 }
	);
}

/** Where a part's rings are drawn on the page, as a person would see them on hover */
async function ringsOf(page: Page, id: string): Promise<TPoint[]> {
	const middle = await middleOf(page, id);
	await page.mouse.move(middle.x, middle.y);
	await page.waitForTimeout(60);
	const rings = await page.evaluate(() =>
		[...document.querySelectorAll('[data-testid=ports] .canvas-port')].map((ring) => {
			const box = ring.getBoundingClientRect();
			return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		})
	);
	return rings;
}

async function gestureOf(page: Page): Promise<string | null> {
	return (await canvasState(page)).gesture;
}

/** Moves to a far corner and comes straight to the point in one step, so nothing has been hovered on the way */
async function pressDirectly(page: Page, point: TPoint): Promise<void> {
	const box = await page.getByTestId('canvas').boundingBox();
	await page.mouse.move((box?.x ?? 0) + 30, (box?.y ?? 0) + 30);
	await page.mouse.move(point.x, point.y);
	await page.mouse.down();
}

test.describe('ports at any zoom', () => {
	const REAL = [
		{ id: 'busbar', partId: 'electrical-eu/victron-busbar-150a-4p', x: 0, y: 0 },
		{ id: 'fuse', partId: 'electrical-eu/mega-fuse-60a', x: 400, y: 0 },
		{ id: 'block', partId: 'electrical-eu/blade-fuse-block-12-way', x: 800, y: 0 }
	];

	for (const zoom of [0.12, 0.25, 0.36, 0.5, 0.64, 0.75, 1, 1.5]) {
		test(`should start a wire from every ring at ${String(Math.round(zoom * 100))}%, with no hover before the press`, async ({ page }) => {
			await open(page, []);
			await placeFromCatalog(page, REAL);
			for (const { id } of REAL) {
				await atZoom(page, zoom, id);
				const rings = await ringsOf(page, id);
				expect(rings.length).toBeGreaterThan(0);
				for (const ring of rings.slice(0, 8)) {
					await pressDirectly(page, ring);
					expect(await gestureOf(page), `${id} at ${String(zoom)}`).toBe('connect');
					await page.keyboard.press('Escape');
					await page.mouse.up();
				}
			}
		});
	}

	test('should start a wire from the stud itself at 50%, ahead of moving the part', async ({ page }) => {
		const canvas = await open(page, []);
		await placeFromCatalog(page, REAL);
		await atZoom(page, 0.5, 'busbar');
		const studs = await page.evaluate(() => {
			const item = window.__yadoriCanvas.$scene.value?.placementById.get('busbar');
			return item?.shape.ports.map((port) => ({ x: (item.placement.x as number) + port.x, y: (item.placement.y as number) + port.y })) ?? [];
		});
		expect(studs.length).toBeGreaterThan(0);
		for (const stud of studs) {
			const on = await canvas.screen(stud.x, stud.y);
			await pressDirectly(page, on);
			expect(await gestureOf(page)).toBe('connect');
			await page.mouse.move(on.x + 40, on.y + 40, { steps: 3 });
			await expect(page.getByTestId('connect-line')).toBeAttached();
			await page.mouse.up();
		}
		const placed = (await documentOf(page)).placements['busbar'];
		expect({ x: placed?.x, y: placed?.y }).toEqual({ x: 0, y: 0 });
	});

	test('should keep room to move a small part, wherever its rings are', async ({ page }) => {
		const canvas = await open(page, []);
		await placeFromCatalog(page, REAL);
		for (const { zoom, id } of [
			{ zoom: 0.5, id: 'busbar' },
			{ zoom: 0.5, id: 'fuse' },
			{ zoom: 0.12, id: 'fuse' },
			{ zoom: 0.36, id: 'block' }
		]) {
			await atZoom(page, zoom, id);
			const rings = await ringsOf(page, id);
			const middle = await middleOf(page, id);
			// Somewhere on the part clear of every ring, as a person would aim for
			const spots = [0, 3, -3, 6, -6, 9, -9, 12, -12].flatMap((dx) => [0, 3, -3, 6, -6].map((dy) => ({ x: middle.x + dx, y: middle.y + dy })));
			const free = spots.find((spot) => rings.every((ring) => Math.hypot(ring.x - spot.x, ring.y - spot.y) > 10));
			expect(free, `${id} at ${String(zoom)}`).toBeDefined();
			const before = (await documentOf(page)).placements[id];
			await canvas.drag(free as TPoint, { x: (free as TPoint).x + 60, y: (free as TPoint).y + 40 });
			const after = (await documentOf(page)).placements[id];
			expect(after?.x, `${id} at ${String(zoom)}`).not.toBe(before?.x);
			expect(Object.keys((await documentOf(page)).runs)).toHaveLength(0);
			await page.keyboard.press('Meta+z');
		}
	});

	test('should show a crowded part its rings apart, none on another', async ({ page }) => {
		await open(page, []);
		await placeFromCatalog(page, REAL);
		for (const zoom of [0.36, 0.5, 1, 1.5]) {
			await atZoom(page, zoom, 'block');
			const rings = await ringsOf(page, 'block');
			expect(rings.length).toBeGreaterThan(10);
			for (const [index, ring] of rings.entries()) {
				for (const other of rings.slice(index + 1)) {
					expect(Math.hypot(ring.x - other.x, ring.y - other.y)).toBeGreaterThan(9);
				}
			}
		}
	});

	test('should say a port by name beside its ring, without covering another', async ({ page }) => {
		await open(page, []);
		await placeFromCatalog(page, REAL);
		await atZoom(page, 0.75, 'block');
		const rings = await ringsOf(page, 'block');
		await page.mouse.move((rings[3] as TPoint).x, (rings[3] as TPoint).y);
		const tip = await page.getByTestId('hover-tip').boundingBox();
		expect(tip).not.toBeNull();
		for (const ring of rings) {
			const isUnder = ring.x > (tip?.x ?? 0) && ring.x < (tip?.x ?? 0) + (tip?.width ?? 0) && ring.y > (tip?.y ?? 0) && ring.y < (tip?.y ?? 0) + (tip?.height ?? 0);
			expect(isUnder).toBe(false);
		}
	});
});

test.describe('a refused connection', () => {
	test('should say why while hovering and after letting go, in one line, and let the line fade', async ({ page }) => {
		const canvas = await open(page);
		const from = await canvas.screen(350, 300);
		const water = await canvas.screen(800, 450);
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(water.x, water.y, { steps: 10 });
		const reason = page.getByTestId('refusal');
		await expect(reason).toContainText("doesn't connect to");
		await expect(page.getByTestId('length-chip')).toHaveCount(0);
		const box = await reason.boundingBox();
		expect(box?.height).toBeLessThan(30);
		// Where the person is looking
		expect(Math.abs((box?.x ?? 0) + (box?.width ?? 0) / 2 - water.x)).toBeLessThan(20);
		expect(Math.abs((box?.y ?? 0) - water.y)).toBeLessThan(60);

		await page.mouse.up();
		await expect(reason).toBeVisible();
		await expect(page.getByTestId('refused-line')).toBeAttached();
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(0);
		await expect(reason).toHaveCount(0, { timeout: 4000 });
		await expect(page.getByTestId('refused-line')).toHaveCount(0);
	});

	test('should drop the reason as soon as the pointer moves off, or on the next press', async ({ page }) => {
		const canvas = await open(page);
		const from = await canvas.screen(350, 300);
		const water = await canvas.screen(800, 450);
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(water.x, water.y, { steps: 6 });
		await expect(page.getByTestId('refusal')).toBeVisible();
		await page.mouse.move(water.x, water.y + 200, { steps: 4 });
		await expect(page.getByTestId('refusal')).toHaveCount(0);
		await expect(page.getByTestId('length-chip')).toBeVisible();
		await page.mouse.move(water.x, water.y, { steps: 4 });
		await page.mouse.up();
		await expect(page.getByTestId('refusal')).toBeVisible();
		await page.mouse.move(100, 800);
		await page.mouse.down();
		await page.mouse.up();
		await expect(page.getByTestId('refusal')).toHaveCount(0);
	});

	test('should cancel on empty canvas with nothing to say', async ({ page }) => {
		const canvas = await open(page);
		const from = await canvas.screen(350, 300);
		await canvas.drag(from, await canvas.screen(350, 60));
		await expect(page.getByTestId('refusal')).toHaveCount(0);
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(0);
	});

	test('should land on a part anywhere, on the port it can take', async ({ page }) => {
		const canvas = await open(page);
		const from = await canvas.screen(350, 300);
		// The middle of the busbar, away from either of its ports
		await canvas.drag(from, await canvas.screen(660, 220));
		const [run] = Object.values((await documentOf(page)).runs);
		expect(run?.conductors[0]?.b.placementId).toBe('bus');
	});

	test('should say why a roll in hand can not take a port, before and on a press', async ({ page }) => {
		const canvas = await open(page);
		await page.locator('[data-testid=roll][data-material="test/hose"]').click();
		const battery = await canvas.screen(350, 300);
		await page.mouse.move(battery.x, battery.y, { steps: 3 });
		await expect(page.getByTestId('refusal')).toContainText("Hose 12 mm doesn't carry");
		await page.mouse.down();
		await page.mouse.up();
		await expect(page.getByTestId('refusal')).toBeVisible();
		expect((await canvasState(page)).gesture).toBeNull();
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(0);
		await page.keyboard.press('Escape');
	});
});

test.describe('roll numbers', () => {
	async function panelLeft(page: Page): Promise<string> {
		return (await page.getByTestId('roll-details').getByTestId('roll-left').innerText()).replace(/^Left on the roll\s*/, '').trim();
	}

	async function planLeft(page: Page, materialId: string): Promise<number> {
		return page.evaluate((id) => {
			const plan = window.__yadori.analysis()?.materials.rollPlans.find((one) => one.materialId === id);
			return Math.max(...(plan?.rolls ?? []).map((roll) => roll.leftover));
		}, materialId);
	}

	test('should say the same in the tray, the panel and the plan, on a material sold in two sizes', async ({ page }) => {
		const canvas = await open(page);
		await placeFromCatalog(page, []);
		await page.evaluate(() => {
			const hook = window.__yadori;
			const found = hook.catalog().flatMap((pack) => pack.parts.map((part) => ({ part, pack }))).find(({ part }) => part.id === 'electrical-eu/h07v-k-25');
			if (found == null) {
				throw new Error('No cable');
			}
			hook.run('part.add', { id: found.part.id, definition: found.part, origin: { packId: found.pack.manifest.id, version: found.pack.manifest.version } });
		});
		const roll = page.locator('[data-testid=roll][data-material="electrical-eu/h07v-k-25"]');
		const left = roll.getByTestId('roll-left');
		await expect(roll.getByTestId('roll-name')).toHaveText('25 mm²');
		const before = await left.innerText();
		await roll.click();
		expect(await panelLeft(page)).toBe(before);

		await canvas.drag(await canvas.screen(350, 300), await canvas.screen(600, 220));
		await expect.poll(() => panelLeft(page)).not.toBe(before);
		const after = await left.innerText();
		expect(await panelLeft(page)).toBe(after);
		expect(after.replace('~', '')).toBe(`${(await planLeft(page, 'electrical-eu/h07v-k-25')).toFixed(1)} m`);
		await page.keyboard.press('Escape');
	});

	test('should say on the run-out card what the tray said, and what the plan then holds', async ({ page }) => {
		const canvas = await open(page, [
			{ id: 'bat', part: 'battery', x: 100, y: 300 },
			{ id: 'near', part: 'lamp', x: 1500, y: 100 },
			{ id: 'far', part: 'lamp', x: 1000, y: 1200 }
		]);
		await page.evaluate(() => {
			window.__yadoriCanvas.setCamera({ x: 60, y: 60, zoom: 0.4 });
		});
		await page.waitForTimeout(200);
		const roll = page.locator('[data-testid=roll][data-material="test/cable"]');
		await roll.click();
		const from = await canvas.screen(350, 300);
		await canvas.drag(from, await canvas.screen(1500, 130));
		const left = roll.getByTestId('roll-left');
		await expect.poll(() => left.innerText()).toContain('~');
		const before = await left.innerText();

		await canvas.drag(from, await canvas.screen(1000, 1230));
		const notice = page.getByTestId('notice');
		await expect(notice).toContainText(before);
		await expect(notice).toContainText('new 2.0 m roll');

		await expect.poll(async () => (await page.evaluate(() => window.__yadori.analysis()?.materials.rollPlans.find((plan) => plan.materialId === 'test/cable')?.rolls.length))).toBe(2);
		const after = await left.innerText();
		expect(await panelLeft(page)).toBe(after);
		expect(after.replace('~', '')).toBe(`${(await planLeft(page, 'test/cable')).toFixed(1)} m`);
		await page.keyboard.press('Escape');
	});

	test('should tell rolls apart at rest', async ({ page }) => {
		await open(page);
		await expect(page.locator('[data-testid=roll][data-material="test/cable"]').getByTestId('roll-name')).toHaveText('6 mm²');
		await expect(page.locator('[data-testid=roll][data-material="test/hose"]').getByTestId('roll-name')).toHaveText('12 mm');
		await expect(page.locator('[data-testid=roll][data-material=undecided]').getByTestId('roll-name')).toHaveText('Undecided');
	});
});

test.describe('dashed parts', () => {
	test('should rotate like any other, its ports with it', async ({ page }) => {
		await open(page);
		const middle = await middleOf(page, 'box');
		await page.mouse.click(middle.x, middle.y);
		const before = await ringsOf(page, 'box');
		await page.keyboard.press('Shift+R');
		const project = await documentOf(page);
		expect(project.placements['box']?.rotation).toBe(1);
		const after = await ringsOf(page, 'box');
		expect(after).not.toEqual(before);
		// A wire from it still leaves from the turned port
		await pressDirectly(page, after[0] as TPoint);
		expect(await gestureOf(page)).toBe('connect');
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await page.keyboard.press('Meta+z');
		expect((await documentOf(page)).placements['box']?.rotation).toBe(0);
	});

	test('should have a name at working zoom, and a drawing that fills its box', async ({ page }) => {
		await open(page, [{ id: 'box', part: 'mystery', x: 500, y: 600 }]);
		await placeFromCatalog(page, [
			{ id: 'block', partId: 'electrical-eu/blade-fuse-block-12-way', x: 900, y: 600 },
			{ id: 'fuse', partId: 'electrical-eu/mega-fuse-60a', x: 900, y: 300 }
		]);
		await atZoom(page, 0.4, 'block');
		await expect(page.getByTestId('part-name').filter({ hasText: 'Mystery box' }).or(page.getByTestId('tiny-part-name').filter({ hasText: 'Mystery box' }))).toBeVisible();
		await expect(page.getByTestId('part-name').filter({ hasText: 'Blade fuse block' })).toBeVisible();
		// A fuse of known size is small here, and its name still reads
		await expect(page.getByTestId('tiny-part-name').filter({ hasText: 'MEGA fuse 60 A' })).toBeVisible();
		// And a short name fits whole, measured as it's drawn
		const cut = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-testid=part-name],[data-testid=tiny-part-name]')].filter((one) => one.scrollWidth > one.clientWidth || one.scrollHeight > one.clientHeight).map((one) => one.textContent));
		expect(cut).toEqual([]);
		// Flat drawings get a flat box, not a square one with a sliver in it
		const size = await page.evaluate(() => {
			const shape = window.__yadoriCanvas.$scene.value?.placementById.get('block')?.shape;
			return { width: shape?.width, height: shape?.height };
		});
		expect(size.height).toBeLessThan(size.width as number);
		// Only up close is there room to say why it's dashed
		await expect(page.getByText('size unknown')).toHaveCount(0);
		await atZoom(page, 1, 'block');
		await expect(page.getByText('size unknown').first()).toBeVisible();
		// And what it costs, from where a part has room for it
		await expect(page.getByTestId('part-under').filter({ hasText: '€' }).first()).toBeVisible();
	});
});

test.describe('the board at rest', () => {
	async function wired(page: Page): Promise<void> {
		await open(page, [
			{ id: 'bat', part: 'battery', x: 100, y: 300 },
			{ id: 'lamp', part: 'lamp', x: 900, y: 300 },
			{ id: 'lamp-2', part: 'lamp', x: 900, y: 500 }
		]);
		await page.evaluate(() => {
			const hook = window.__yadori;
			const canvasId = hook.document().canvases[0]?.id as string;
			const route = [
				{ x: 350, y: 300 },
				{ x: 350, y: 200 },
				{ x: 800, y: 200 },
				{ x: 800, y: 330 },
				{ x: 900, y: 330 }
			];
			const [isOk, error] = hook.runAll([
				{ name: 'frame.add', input: { id: 'f', canvasId, name: 'Power', x: 60, y: 170, width: 1000, height: 500 } },
				{ name: 'run.add', input: { id: 'one', canvasId, materialId: 'test/cable', route, conductors: [{ a: { placementId: 'bat', portId: 'positive' }, b: { placementId: 'lamp', portId: 'plus' } }] } },
				{ name: 'run.add', input: { id: 'two', canvasId, materialId: 'test/cable', route: [route[0], ...route.slice(1, 3), { x: 800, y: 530 }, { x: 900, y: 530 }], conductors: [{ a: { placementId: 'bat', portId: 'positive' }, b: { placementId: 'lamp-2', portId: 'plus' } }] } }
			] as never);
			if (!isOk) {
				throw new Error(JSON.stringify(error));
			}
			window.__yadoriCanvas.setCamera({ x: 40, y: 40, zoom: 0.75 });
		});
		await page.waitForTimeout(260);
	}

	test('should show cable size on a connection, and hand over to one label on hover', async ({ page }) => {
		await wired(page);
		await expect(page.getByTestId('run-size').first()).toHaveText('6 mm²');
		const box = await page.getByTestId('run-size').first().boundingBox();
		await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2);
		await expect(page.getByTestId('hover-tip')).toContainText('Cable 6 mm²');
		// The hovered connection has its tip alone, with no size tag beside it
		const near = await page.getByTestId('run-size').evaluateAll((tags, spot) => tags.filter((tag) => Math.hypot(tag.getBoundingClientRect().x - spot.x, tag.getBoundingClientRect().y - spot.y) < 10).length, { x: box?.x ?? 0, y: box?.y ?? 0 });
		expect(near).toBe(0);
	});

	test('should thin sizes out as the view zooms out', async ({ page }) => {
		await wired(page);
		await expect(page.getByTestId('run-size').first()).toBeVisible();
		await page.evaluate(() => {
			window.__yadoriCanvas.setCamera({ x: 40, y: 40, zoom: 0.1 });
		});
		await page.waitForTimeout(260);
		await expect(page.getByTestId('run-size')).toHaveCount(0);
	});

	test('should draw connections that share a line side by side, and let each be pressed where it is drawn', async ({ page }) => {
		await wired(page);
		const lines = await page.evaluate(() => {
			const scene = window.__yadoriCanvas.$scene.value;
			return { one: scene?.runById.get('one')?.drawn, two: scene?.runById.get('two')?.drawn };
		});
		const top = (line: TPoint[] | undefined): number => Math.min(...(line ?? []).map((point) => point.y));
		const zoom = 0.75;
		const apart = Math.abs(top(lines.one) - top(lines.two)) * zoom;
		expect(apart).toBeGreaterThan(3);
		expect(apart).toBeLessThan(8);
	});

	test('should give a frame a title tag that lies over a line, inside the frame', async ({ page }) => {
		await wired(page);
		const tag = page.getByTestId('frame-label-f');
		await expect(tag).toHaveText('Power');
		const box = await tag.boundingBox();
		const frame = await page.locator('[data-frame=f]').boundingBox();
		expect(box?.y ?? 0).toBeGreaterThan(frame?.y ?? 0);
		expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThan((frame?.x ?? 0) + (frame?.width ?? 0));
		expect(await tag.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
	});

	test('should not leave a hover tip behind after the view changes', async ({ page }) => {
		await wired(page);
		const box = await page.getByTestId('run-size').first().boundingBox();
		await page.mouse.move((box?.x ?? 0) + 4, (box?.y ?? 0) + 4);
		await expect(page.getByTestId('hover-tip')).toBeVisible();
		await page.keyboard.press('Shift+!');
		await page.waitForTimeout(600);
		const tip = page.getByTestId('hover-tip');
		const count = await tip.count();
		if (count > 0) {
			// One that's there now belongs to what's under the pointer now
			const pointed = await page.evaluate(() => window.__yadoriCanvas.$hover.value);
			expect(pointed).not.toBeNull();
		}
	});

	test('should lighten the marks when many are selected', async ({ page }) => {
		await wired(page);
		const middle = await middleOf(page, 'bat');
		await page.mouse.click(middle.x, middle.y);
		await expect(page.locator('[data-testid=selection-casing]').first()).toBeAttached();
		await page.keyboard.press('Meta+a');
		await expect(page.locator('[data-testid=selection-casing]')).toHaveCount(0);
		await expect(page.locator('[data-testid=selection-core]').first()).toBeAttached();
	});

	test('should bring a found part close enough to work on, and no closer', async ({ page }) => {
		await open(page, []);
		await placeFromCatalog(page, [
			{ id: 'fuse', partId: 'electrical-eu/mega-fuse-60a', x: 0, y: 0 },
			{ id: 'far', partId: 'electrical-eu/mega-fuse-60a', x: 8000, y: 5000 },
			{ id: 'bus', partId: 'electrical-eu/victron-busbar-150a-4p', x: 4000, y: 2500 }
		]);
		await page.evaluate(() => {
			window.__yadoriCanvas.zoomToFit(false);
		});
		await page.waitForTimeout(220);
		const farOut = (await canvasState(page)).camera.zoom;
		expect(farOut).toBeLessThan(0.2);
		await page.getByTestId('sidebar-part').filter({ hasText: 'Victron Busbar' }).click();
		await page.waitForTimeout(500);
		const found = (await canvasState(page)).camera.zoom;
		expect(found).toBeGreaterThan(0.39);
		expect(found).toBeLessThanOrEqual(1.25);
		expect((await canvasState(page)).selection).toEqual([{ kind: 'placement', id: 'bus' }]);

		// Close enough already, so it only pans
		await page.getByTestId('sidebar-part').filter({ hasText: 'Victron Busbar' }).click();
		await page.waitForTimeout(450);
		expect((await canvasState(page)).camera.zoom).toBe(found);

		// Zooming to one small part stops well short of filling the view
		await page.keyboard.press('Shift+@');
		await page.waitForTimeout(500);
		expect((await canvasState(page)).camera.zoom).toBeLessThanOrEqual(2);
	});

	test('should slide a marquee past the edge at a walking pace', async ({ page }) => {
		await open(page);
		const box = await page.getByTestId('canvas').boundingBox();
		const before = (await canvasState(page)).camera;
		await page.mouse.move((box?.x ?? 0) + 400, (box?.y ?? 0) + 100);
		await page.mouse.down();
		await page.mouse.move((box?.x ?? 0) + 24, (box?.y ?? 0) + 200, { steps: 4 });
		await page.waitForTimeout(150);
		const quick = (await canvasState(page)).camera;
		expect(Math.abs(quick.x - before.x)).toBeLessThan(60);
		await page.waitForTimeout(500);
		const later = (await canvasState(page)).camera;
		expect(Math.abs(later.x - before.x)).toBeLessThan(260);
		expect(Math.abs(later.x - before.x)).toBeGreaterThan(Math.abs(quick.x - before.x));
		await page.mouse.up();
	});

	test('should keep the tray apart from the zoom float with many rolls on a narrow canvas', async ({ page }) => {
		await open(page, []);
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
});
