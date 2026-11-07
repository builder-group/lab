import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { labelSpots, overlapsAcrossBoard, type TLabelSpots, type TOverlapCounts } from './helpers/board-overlaps';

const LARGE_BOARD = 'fixtures/large-van.yadori';
/** The most lines allowed through labels across the large project, at each zoom. Its stored routes are a person's and don't move. */
const LARGE_LIMITS: [number, number][] = [
	[0.18, 10],
	[0.27, 10],
	[0.5, 10],
	[1, 2]
];

async function openLarge(page: Page): Promise<void> {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
	await page.evaluate((text) => {
		window.__yadori.load(text);
	}, readFileSync(LARGE_BOARD, 'utf8'));
	await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$scene.value?.placements.length ?? 0)).toBeGreaterThan(50);
}

/** A system built as a person does: `a`, a word, Enter, then wired with new routes */
async function buildFresh(page: Page): Promise<void> {
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
	await page.locator('[data-testid=canvas]').waitFor();
	for (const word of ['battery 12.8', 'smartshunt', 'busbar', 'mega fuse', 'mppt', 'solar panel', 'inverter', 'fuse block', 'water pump', 'fresh water tank']) {
		await page.keyboard.press('a');
		const field = page.getByTestId('add-search');
		await expect(field).toBeFocused();
		await field.fill(word);
		await page.waitForTimeout(120);
		await page.keyboard.press('Enter');
		await page.waitForTimeout(120);
		if (await field.isVisible()) {
			await page.keyboard.press('Enter');
			await page.waitForTimeout(120);
		}
		await page.keyboard.press('Escape');
		await page.waitForTimeout(120);
	}
	await page.evaluate(() => {
		const hook = window.__yadori;
		const doc = hook.document();
		const canvasId = doc.canvases[0]?.id as string;
		const items = Object.entries(doc.placements).map(([id, placement]) => ({ id, ports: doc.parts[placement.partId]?.definition.ports ?? [] }));
		const taken = new Set<string>();
		let made = 0;
		items.forEach((item, index) => {
			const next = items[index + 1];
			for (const port of item.ports) {
				const partner = next?.ports.find((other) => other.kind === port.kind && !taken.has(`${next.id}:${other.id}`));
				if (next != null && partner != null && !taken.has(`${item.id}:${port.id}`)) {
					taken.add(`${item.id}:${port.id}`);
					taken.add(`${next.id}:${partner.id}`);
					made += 1;
					hook.run('run.add', { id: `fresh-${String(made)}`, canvasId, materialId: null, route: [], conductors: [{ a: { placementId: item.id, portId: port.id }, b: { placementId: next.id, portId: partner.id } }] });
				}
			}
		});
	});
	await page.keyboard.press('Shift+1');
	await page.waitForTimeout(400);
}

function report(name: string, zoom: number, counts: TOverlapCounts): void {
	// The counts stay in the log, for reading them across changes
	console.log(`${name} at ${String(Math.round(zoom * 100))}%: ${String(counts.labels)} labels, ${String(counts.labelLabel)} on labels, ${String(counts.labelWire)} on wires${counts.examples.length > 0 ? ` | ${counts.examples.slice(0, 6).join(' ; ')}` : ''}`);
}

test.describe('the layout of what the board says', () => {
	test('should count what labels lie on across the large project', async ({ page }) => {
		test.setTimeout(240_000);
		await openLarge(page);
		for (const [zoom, limit] of LARGE_LIMITS) {
			const counts = await overlapsAcrossBoard(page, zoom);
			report('large', zoom, counts);
			expect(counts.labelLabel).toBeLessThanOrEqual(1);
			expect(counts.labelWire).toBeLessThanOrEqual(limit);
		}
	});

	test('should count what labels lie on across a system built with add', async ({ page }) => {
		test.setTimeout(120_000);
		await buildFresh(page);
		for (const zoom of [0.27, 0.5, 1]) {
			const counts = await overlapsAcrossBoard(page, zoom);
			report('fresh', zoom, counts);
			expect(counts.labelLabel).toBe(0);
			expect(counts.labelWire).toBeLessThanOrEqual(1);
		}
	});

	test('should keep the material chip off the ports it is about', async ({ page }) => {
		test.setTimeout(60_000);
		await buildFresh(page);
		const runs = await page.evaluate(() => window.__yadoriCanvas.$scene.value?.runs.map((run) => run.id) ?? []);
		for (const id of runs.slice(0, 5)) {
			await page.evaluate((runId) => {
				window.__yadoriCanvas.select([{ kind: 'run', id: runId }]);
			}, id);
			await page.waitForTimeout(150);
			const clashes = await page.evaluate(() => {
				const chip = document.querySelector('[data-testid=material-chip]')?.getBoundingClientRect();
				const rings = [...document.querySelectorAll('[data-testid=ports] .canvas-port')].map((ring) => ring.getBoundingClientRect());
				return chip == null ? -1 : rings.filter((ring) => ring.left < chip.right && ring.right > chip.left && ring.top < chip.bottom && ring.bottom > chip.top).length;
			});
			expect(clashes).toBeLessThanOrEqual(0);
		}
	});

	test('should leave what is elsewhere where it is when a part moves', async ({ page }) => {
		test.setTimeout(60_000);
		await openLarge(page);
		await page.evaluate(() => {
			const cx = window.__yadoriCanvas;
			const { width, height } = cx.$viewport.value;
			cx.setCamera({ zoom: 0.5, x: width / 2 - 1500 * 0.5, y: height / 2 - 700 * 0.5 });
		});
		await page.waitForTimeout(400);
		const before = await labelSpots(page);
		const moved = await page.evaluate(() => {
			const hook = window.__yadori;
			const scene = window.__yadoriCanvas.$scene.value;
			const item = scene?.placements.find((one) => one.shape.width > 100 && scene.runs.some((run) => run.run.conductors.some((conductor) => conductor.a.placementId === one.id || conductor.b.placementId === one.id)));
			hook.run('placement.move', { id: item?.id as string, x: (item?.placement.x ?? 0) + 40, y: (item?.placement.y ?? 0) + 30 });
			const runs = scene?.runs.filter((run) => run.run.conductors.some((conductor) => conductor.a.placementId === item?.id || conductor.b.placementId === item?.id)).map((run) => run.id) ?? [];
			return [item?.id as string, ...runs];
		});
		await page.waitForTimeout(400);
		const after = await labelSpots(page);
		const shifted = shiftedLabels(before, after, new Set(moved));
		console.log(`moving one part shifted ${String(shifted.length)} of ${String(Object.keys(before).length)} other labels: ${shifted.slice(0, 6).join(' ; ')}`);
		expect(shifted).toEqual([]);
	});

	test('should leave what is elsewhere where it is when a part is duplicated', async ({ page }) => {
		test.setTimeout(60_000);
		await openLarge(page);
		await page.evaluate(() => {
			const cx = window.__yadoriCanvas;
			const { width, height } = cx.$viewport.value;
			cx.setCamera({ zoom: 0.5, x: width / 2 - 1500 * 0.5, y: height / 2 - 700 * 0.5 });
		});
		await page.waitForTimeout(400);
		const before = await labelSpots(page);
		await page.evaluate(() => {
			const cx = window.__yadoriCanvas;
			const item = cx.$scene.value?.placements.find((one) => one.shape.width > 100);
			cx.select([{ kind: 'placement', id: item?.id as string }]);
		});
		await page.keyboard.press('Meta+d');
		await page.waitForTimeout(400);
		const after = await labelSpots(page);
		const shifted = shiftedLabels(before, after, new Set());
		console.log(`duplicating one part shifted ${String(shifted.length)} of ${String(Object.keys(before).length)} labels: ${shifted.slice(0, 6).join(' ; ')}`);
		expect(shifted).toEqual([]);
	});

	test('should paint the lines of a project just opened as they stay', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		const changes = await page.evaluate(async (text) => {
			const drawn = (): string => [...document.querySelectorAll('[data-testid=canvas] [data-run] path.canvas-run')].map((line) => line.getAttribute('d')).join('|');
			window.__yadori.load(text);
			let first = '';
			while (first === '') {
				await new Promise((resolve) => requestAnimationFrame(resolve));
				first = drawn();
			}
			await new Promise((resolve) => setTimeout(resolve, 1500));
			return first === drawn() ? 0 : 1;
		}, readFileSync(LARGE_BOARD, 'utf8'));
		expect(changes).toBe(0);
	});

	test('should keep each label in its one place on its part through zoom steps and undo', async ({ page }) => {
		await openLarge(page);
		const atZoom = async (zoom: number): Promise<Record<string, string>> => {
			await page.evaluate((wanted) => {
				const cx = window.__yadoriCanvas;
				const box = cx.$scene.value?.placements[0]?.placement;
				const { width, height } = cx.$viewport.value;
				cx.setCamera({ zoom: wanted, x: width / 2 - (box?.x ?? 0) * wanted, y: height / 2 - (box?.y ?? 0) * wanted });
			}, zoom);
			await page.waitForTimeout(260);
			return page.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>('[data-label-place]')].map((label) => [label.dataset['labelOf'] as string, label.dataset['labelPlace'] as string])));
		};
		const places = new Map<string, string>();
		const moved: string[] = [];
		let seenAtOnce = 0;
		// Out and back in, as a person does: the whole board first, then a step at a time, then out again
		for (const zoom of [0.18, 0.22, 0.27, 0.33, 0.4, 0.5, 0.75, 1, 0.5, 0.27, 0.18]) {
			const seen = await atZoom(zoom);
			seenAtOnce = Math.max(seenAtOnce, Object.keys(seen).length);
			for (const [label, place] of Object.entries(seen)) {
				const before = places.get(label);
				if (before != null && before !== place) {
					moved.push(`${label} ${before} to ${place} at ${String(zoom)}`);
				}
				places.set(label, place);
			}
		}
		expect(seenAtOnce).toBeGreaterThan(10);
		expect(moved).toEqual([]);

		await atZoom(0.27);
		await page.waitForTimeout(200);
		const before = await labelSpots(page);
		const moving = await page.evaluate(() => {
			const placements = window.__yadoriCanvas.$scene.value?.placements ?? [];
			const biggest = placements[0];
			return { id: biggest?.id as string, x: biggest?.placement.x as number, y: biggest?.placement.y as number };
		});
		for (const step of [1, 2, 3]) {
			await page.evaluate(({ id, x, y, by }) => window.__yadori.run('placement.move', { id, x: x + by, y: y + by }), { ...moving, by: step * 60 });
			await page.waitForTimeout(60);
		}
		await page.waitForTimeout(200);
		for (const _ of [1, 2, 3]) {
			await page.keyboard.press('ControlOrMeta+z');
			await page.waitForTimeout(60);
		}
		await page.waitForTimeout(300);
		expect(await labelSpots(page)).toEqual(before);
	});

	test('should keep every frame title at its frame\'s top-left corner', async ({ page }) => {
		await openLarge(page);
		await page.keyboard.press('Shift+1');
		await page.waitForTimeout(500);
		const offsets = await page.evaluate(() => {
			const cx = window.__yadoriCanvas;
			const { x: cameraX, zoom } = cx.$camera.value;
			const canvas = document.querySelector('[data-testid=canvas]')?.getBoundingClientRect();
			return (cx.$scene.value?.frames ?? []).map(({ id, frame }) => (document.querySelector(`[data-frame-label="${id}"]`)?.getBoundingClientRect().left ?? 0) - (canvas?.left ?? 0) - cameraX - frame.x * zoom);
		});
		for (const offset of offsets) {
			expect(Math.abs(offset)).toBeLessThanOrEqual(6);
		}
	});

	test('should open nothing and say nothing more when many things are selected', async ({ page }) => {
		const errors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') {
				errors.push(message.text());
			}
		});
		await openLarge(page);
		await page.evaluate(() => {
			const cx = window.__yadoriCanvas;
			const { width, height } = cx.$viewport.value;
			cx.setCamera({ zoom: 0.8, x: width / 2 - 1500 * 0.8, y: height / 2 - 700 * 0.8 });
		});
		await page.waitForTimeout(300);
		await page.evaluate(() => {
			window.__yadoriCanvas.selectAll();
		});
		await page.waitForTimeout(200);
		await expect(page.getByTestId('note-open')).toHaveCount(0);
		await expect(page.getByTestId('port-name')).toHaveCount(0);
		await expect(page.getByTestId('check-pin-words')).toHaveCount(0);
		await expect(page.getByTestId('part-under').filter({ hasText: '€' })).toHaveCount(0);
		// One thing asked for twice is one thing selected, and the page has no complaint about it
		const selected = await page.evaluate(() => {
			const cx = window.__yadoriCanvas;
			const item = cx.$scene.value?.placements[0];
			cx.select([{ kind: 'placement', id: item?.id as string }, { kind: 'placement', id: item?.id as string }]);
			return cx.$selection.value.length;
		});
		expect(selected).toBe(1);
		await page.waitForTimeout(100);
		expect(errors.filter((text) => text.includes('same key'))).toEqual([]);
	});

	test('should keep a selected part\'s name clear of its ports\' names, and tie far ones to their rings', async ({ page }) => {
		await openLarge(page);
		const middle = await page.evaluate(() => {
			const cx = window.__yadoriCanvas;
			const item = [...(cx.$scene.value?.placements ?? [])].sort((a, b) => b.shape.ports.length - a.shape.ports.length)[0];
			cx.select([{ kind: 'placement', id: item?.id as string }]);
			return { x: (item?.placement.x ?? 0) + (item?.shape.width ?? 0) / 2, y: (item?.placement.y ?? 0) + (item?.shape.height ?? 0) / 2, id: item?.id as string };
		});
		await page.evaluate((at) => {
			const cx = window.__yadoriCanvas;
			const { width, height } = cx.$viewport.value;
			cx.setCamera({ zoom: 1, x: width / 2 - at.x, y: height / 2 - at.y });
		}, middle);
		await page.waitForTimeout(300);
		await expect(page.getByTestId('port-name-leader').first()).toBeAttached();
		const clashes = await page.evaluate((id) => {
			const name = document.querySelector(`[data-label-of="part:${id}"]`)?.getBoundingClientRect();
			return [...document.querySelectorAll('[data-testid=port-name]')].filter((element) => {
				const box = element.getBoundingClientRect();
				return name != null && box.left < name.right && box.right > name.left && box.top < name.bottom && box.bottom > name.top;
			}).length;
		}, middle.id);
		expect(clashes).toBe(0);
	});

	test('should say a shortened name in its place on hover, not just off it', async ({ page }) => {
		await openLarge(page);
		await page.evaluate(() => {
			const cx = window.__yadoriCanvas;
			const { width, height } = cx.$viewport.value;
			cx.setCamera({ zoom: 0.5, x: width / 2 - 1500 * 0.5, y: height / 2 - 2900 * 0.5 });
		});
		await page.waitForTimeout(400);
		const spot = await page.evaluate(() => {
			const cx = window.__yadoriCanvas;
			const scene = cx.$scene.value;
			const { x: cameraX, y: cameraY, zoom } = cx.$camera.value;
			const canvas = document.querySelector('[data-testid=canvas]')?.getBoundingClientRect();
			const { width, height } = cx.$viewport.value;
			const item = scene?.placements.find((one) => {
				const name = document.querySelector<HTMLElement>(`[data-label-of="part:${one.id}"]`);
				const x = cameraX + (one.placement.x + one.shape.width / 2) * zoom;
				const y = cameraY + (one.placement.y + one.shape.height / 2) * zoom;
				return name != null && name.textContent !== (one.placement.label ?? one.definition.name) && one.shape.width * zoom > 30 && x > 60 && x < width - 60 && y > 60 && y < height - 60;
			});
			return { id: item?.id as string, x: (canvas?.left ?? 0) + cameraX + ((item?.placement.x ?? 0) + (item?.shape.width ?? 0) / 2) * zoom, y: (canvas?.top ?? 0) + cameraY + ((item?.placement.y ?? 0) + (item?.shape.height ?? 0) / 2) * zoom };
		});
		await page.mouse.move(spot.x, spot.y);
		const tip = page.getByTestId('hover-tip');
		await expect(tip).toBeVisible();
		const tipBox = await tip.boundingBox();
		const nameBox = await page.locator(`[data-label-of="part:${spot.id}"]`).boundingBox();
		// It lies on the name it repeats, whole, so the two aren't read one over the other
		const middleY = (nameBox?.y ?? 0) + (nameBox?.height ?? 0) / 2;
		expect((tipBox?.y ?? 0) - 2).toBeLessThanOrEqual(nameBox?.y ?? 0);
		expect((tipBox?.y ?? 0) + (tipBox?.height ?? 0)).toBeGreaterThanOrEqual(middleY);
	});

	test('should find routes close to the straight way, and do a pass well within a frame', async ({ page }) => {
		test.setTimeout(60_000);
		await openLarge(page);
		const found = await page.evaluate(async () => {
			const cx = window.__yadoriCanvas;
			const hook = window.__yadori;
			cx.setCamera({ zoom: 0.3, x: 0, y: 0 });
			await new Promise((resolve) => setTimeout(resolve, 300));
			const scene = cx.$scene.value;
			if (scene == null) {
				return { pass: Infinity, ratios: [] };
			}
			const startedAt = performance.now();
			for (let index = 0; index < 20; index++) {
				cx.boardLayouts.at(scene, 0.3 + index * 0.001, (text: string) => text.length * 6);
			}
			const pass = (performance.now() - startedAt) / 20;
			cx.select(scene.runs.map((run) => ({ kind: 'run' as const, id: run.id })));
			cx.rerouteSelection();
			await new Promise((resolve) => setTimeout(resolve, 200));
			const ratios = Object.values(hook.document().runs).map(({ route }) => {
				const first = route[0];
				const last = route.at(-1);
				const length = route.slice(1).reduce((total, point, index) => total + Math.abs(point.x - (route[index]?.x ?? 0)) + Math.abs(point.y - (route[index]?.y ?? 0)), 0);
				return length / (Math.abs((first?.x ?? 0) - (last?.x ?? 0)) + Math.abs((first?.y ?? 0) - (last?.y ?? 0)) + 200);
			});
			return { pass, ratios };
		});
		console.log(`one pass ${found.pass.toFixed(2)} ms, longest route ${Math.max(...found.ratios).toFixed(2)} times the straight way and a bend`);
		expect(found.pass).toBeLessThan(8);
		expect(Math.max(...found.ratios)).toBeLessThan(2);
	});
});

/** Labels that aren't the part's or its connections' and aren't where they were */
function shiftedLabels(before: TLabelSpots, after: TLabelSpots, own: Set<string>): string[] {
	return Object.entries(before).flatMap(([key, spot]) => {
		const now = after[key];
		const id = key.split(':')[1] ?? key;
		if (own.has(id)) {
			return [];
		}
		if (now == null) {
			return [`${key} gone`];
		}
		return Math.abs(now.x - spot.x) > 1 || Math.abs(now.y - spot.y) > 1 || Math.abs(now.width - spot.width) > 1 ? [`${key} (${spot.text}) by ${String(Math.round(now.x - spot.x))},${String(Math.round(now.y - spot.y))}`] : [];
	});
}
