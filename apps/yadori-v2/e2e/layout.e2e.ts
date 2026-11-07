import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { labelSpots, overlapsAcrossBoard, type TLabelSpots, type TOverlapCounts } from './helpers/board-overlaps';

const LARGE_BOARD = 'fixtures/large-van.yadori';
const ZOOMS = [0.18, 0.27, 0.5, 1];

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
		for (const zoom of ZOOMS) {
			const counts = await overlapsAcrossBoard(page, zoom);
			report('large', zoom, counts);
		}
	});

	test('should count what labels lie on across a system built with add', async ({ page }) => {
		test.setTimeout(120_000);
		await buildFresh(page);
		for (const zoom of [0.27, 0.5, 1]) {
			const counts = await overlapsAcrossBoard(page, zoom);
			report('fresh', zoom, counts);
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
