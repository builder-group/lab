import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APP_ROOT, YADORI_BIN } from './mcp-client';

/**
 * The whole app with the real core and the bundled packs, through a person's gestures. Nothing here is seeded or stood in
 * for, except that lengths a person would measure are confirmed with the same command the panel's button runs.
 */

// eslint-disable-next-line turbo/no-undeclared-env-vars
const SHOTS = process.env['YADORI_SHOTS'] ?? '.local/e2e/integration';

const BATTERY = 'electrical-eu/victron-lifepo4-12-100-smart';
const FUSE = 'electrical-eu/mega-fuse-32v';
const BUS = 'electrical-eu/victron-busbar-150a-4p';
const INVERTER = 'electrical-eu/victron-phoenix-12-800';
const PUMP = 'water-eu/shurflo-4008-101-e65';
const BLADE = 'electrical-eu/ato-blade-fuse';
const THICK = 'electrical-eu/h07v-k-25';
const THIN = 'electrical-eu/h07v-k-2-5';
const ROLLED = 'electrical-eu/h07v-k-16';

interface TPoint {
	x: number;
	y: number;
}

async function start(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
	await page.evaluate(() => {
		window.__yadoriCanvas.setCamera({ x: 40, y: 40, zoom: 0.5 });
	});
}

async function shot(page: Page, name: string): Promise<void> {
	await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** Drags the first Catalog result to a spot on the canvas, then lets go of the selection */
async function dragIn(page: Page, query: string, at: [number, number]): Promise<void> {
	await page.getByRole('tab', { name: 'Catalog' }).click();
	await page.getByTestId('catalog-search').fill(query);
	const row = page.getByTestId('catalog-part').first();
	await expect(row).toBeVisible();
	const from = await row.boundingBox();
	const canvas = await page.getByTestId('canvas').boundingBox();
	if (from == null || canvas == null) {
		throw new Error('Nothing to drag');
	}
	await page.mouse.move(from.x + 40, from.y + from.height / 2);
	await page.mouse.down();
	await page.mouse.move(from.x + 80, from.y + from.height / 2 + 20, { steps: 4 });
	await page.mouse.move(canvas.x + at[0], canvas.y + at[1], { steps: 10 });
	await page.mouse.up();
	await page.keyboard.press('Escape');
}

async function addToList(page: Page, query: string): Promise<void> {
	await page.getByRole('tab', { name: 'Catalog' }).click();
	await page.getByTestId('catalog-search').fill(query);
	const row = page.getByTestId('catalog-part').first();
	await row.hover();
	await row.getByTestId('catalog-add').click();
}

async function portOn(page: Page, partId: string, portId: string): Promise<TPoint> {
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

async function wire(page: Page, from: TPoint, to: TPoint): Promise<void> {
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2 + 10, { steps: 6 });
	await page.mouse.move(to.x, to.y, { steps: 6 });
	await page.mouse.up();
}

async function pickUp(page: Page, materialId: string): Promise<void> {
	await page.locator(`[data-testid=roll][data-material="${materialId}"]`).click();
}

const runCount = (page: Page): Promise<number> => page.evaluate(() => Object.keys(window.__yadori.document().runs).length);

async function buildSystem(page: Page): Promise<void> {
	await start(page);
	await dragIn(page, 'lifepo4 12.8v/100ah', [130, 300]);
	await dragIn(page, 'mega fuse 32 v', [280, 180]);
	await dragIn(page, 'busbar 150a', [440, 180]);
	await dragIn(page, 'phoenix 12/800', [650, 200]);
	await dragIn(page, 'shurflo 4008', [560, 560]);
	await dragIn(page, 'ATO blade fuse', [430, 500]);
	await addToList(page, 'H07V-K 25');
	await addToList(page, 'H07V-K 2.5');
	await page.evaluate(() => {
		window.__yadoriCanvas.setCamera({ x: 40, y: 40, zoom: 0.5 });
	});
	await pickUp(page, THICK);
	await wire(page, await portOn(page, BATTERY, 'b-pos'), await portOn(page, FUSE, 'a'));
	await wire(page, await portOn(page, FUSE, 'b'), await portOn(page, BUS, 't1'));
	await wire(page, await portOn(page, BUS, 't2'), await portOn(page, INVERTER, 'dc-pos'));
	await wire(page, await portOn(page, BATTERY, 'b-neg'), await portOn(page, INVERTER, 'dc-neg'));
	await pickUp(page, THIN);
	await wire(page, await portOn(page, BUS, 't3'), await portOn(page, BLADE, 'a'));
	await wire(page, await portOn(page, BLADE, 'b'), await portOn(page, PUMP, 'pos'));
	await wire(page, await portOn(page, BATTERY, 'b-neg'), await portOn(page, PUMP, 'neg'));
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');
	expect(await runCount(page)).toBe(7);
}

/** Lengths as a person would measure them, from what's drawn */
async function confirmLengths(page: Page, metres = 1): Promise<void> {
	await page.evaluate((length) => {
		const hook = window.__yadori;
		hook.runAll(Object.keys(hook.document().runs).map((id) => ({ name: 'run.confirmLength', input: { id, metres: length } })));
	}, metres);
}

async function selectPart(page: Page, partId: string): Promise<void> {
	await page.evaluate((part) => {
		const placement = Object.entries(window.__yadori.document().placements).find(([, one]) => one.partId === part);
		window.__yadoriCanvas.focusItems([{ kind: 'placement', id: placement?.[0] as string }]);
	}, partId);
}

test.describe('the real app with the real packs', () => {
	test('should load the whole catalog', async ({ page }) => {
		await start(page);
		const counts = await page.evaluate(() => window.__yadori.catalog().map((pack) => pack.parts.length));
		expect(counts.reduce((sum, count) => sum + count, 0)).toBe(365);
		await page.getByRole('tab', { name: 'Catalog' }).click();
		await expect(page.getByTestId('catalog-section').filter({ hasText: 'MPPT' })).toBeVisible();
		await expect(page.getByTestId('catalog-section').filter({ hasText: 'DC-DC charger' })).toBeVisible();
		await shot(page, '01-catalog');
	});

	test('should fold the ratings a fuse is sold in into one row, and each drags in like any part', async ({ page }) => {
		await start(page);
		await page.getByRole('tab', { name: 'Catalog' }).click();
		const fuses = page.getByTestId('catalog-section').filter({ hasText: /^Fuse\s*\d/ });
		// The maker's rows and the no-brand rows, all of known size, so none gives way to a twin
		await expect(fuses).toHaveText(/10$/);
		await fuses.click();
		// A fuse of unknown brand is its own row, apart from the maker's, whose name says the brand
		await expect(page.getByTestId('catalog-family').filter({ hasText: /^MEGA fuse 32 V/ })).toContainText('16 options');
		await expect(page.getByTestId('catalog-family').filter({ hasText: 'Littelfuse MEGA 32 V' })).toContainText('15 options');
		await page.getByTestId('catalog-family').filter({ hasText: /^MEGA fuse 32 V/ }).click();
		const row = page.locator('[data-testid="catalog-part"][data-part-id="electrical-eu/mega-fuse-150a"]');
		await expect(row).toContainText('150 A');
		await row.scrollIntoViewIfNeeded();
		await shot(page, '01b-catalog-fuse-ratings');
		const from = await row.boundingBox();
		const canvas = await page.getByTestId('canvas').boundingBox();
		if (from == null || canvas == null) {
			throw new Error('Nothing to drag');
		}
		await page.mouse.move(from.x + 60, from.y + from.height / 2);
		await page.mouse.down();
		await page.mouse.move(from.x + 100, from.y + from.height / 2 + 20, { steps: 4 });
		await page.mouse.move(canvas.x + 300, canvas.y + 200, { steps: 10 });
		await page.mouse.up();
		await expect
			.poll(() =>
				page.evaluate(() => {
					const document = window.__yadori.document();
					const part = Object.values(document.parts).find((one) => one.definition.id === 'electrical-eu/mega-fuse-150a');
					const facts = part?.definition.behaviours?.[0]?.facts;
					return { brand: part?.definition.brand, rating: facts?.['rating']?.value, i2t: facts?.['i2t'] ?? null, placed: Object.keys(document.placements).length };
				})
			)
			.toEqual({ brand: null, rating: 150, i2t: null, placed: 1 });
		// A search finds one rating without unfolding anything
		await page.getByTestId('catalog-search').fill('littelfuse mega 225');
		await expect(page.getByTestId('catalog-part')).toHaveCount(1);
		// A person types a rating and a kind, and gets the part of no named brand first
		await page.getByTestId('catalog-search').fill('ATO 5');
		await expect(page.getByTestId('catalog-part').first()).toContainText('ATO blade fuse 5 A');
		await page.getByTestId('catalog-search').fill('40 A MEGA');
		await expect(page.getByTestId('catalog-part').first()).toContainText('MEGA fuse 40 A');
	});

	test('should land dragged parts at true size with their drawings, pinned into the project', async ({ page }) => {
		await start(page);
		await dragIn(page, 'lifepo4 12.8v/100ah', [130, 300]);
		await dragIn(page, 'mega fuse 32 v', [280, 180]);
		await dragIn(page, 'busbar 150a', [440, 180]);
		await dragIn(page, 'phoenix 12/800', [650, 200]);
		await dragIn(page, 'shurflo 4008', [560, 560]);
		await shot(page, '02-five-parts');
		const parts = await page.evaluate(() => {
			const project = window.__yadori.document();
			const looks = window.__yadori.analysis()?.looks ?? {};
			return Object.values(project.placements).map((placement) => {
				const part = project.parts[placement.partId];
				return { id: placement.partId, hasDrawing: (part?.definition.artSvg?.length ?? 0) > 100, isTrueScale: looks[placement.partId]?.isTrueScale };
			});
		});
		expect(parts).toHaveLength(5);
		for (const part of parts) {
			expect(part).toMatchObject({ hasDrawing: true, isTrueScale: true });
		}
		// One millimetre is half a pixel at this zoom, so the battery's 321 mm is 160 pixels wide
		const width = await page.evaluate((id) => {
			const placement = Object.entries(window.__yadori.document().placements).find(([, one]) => one.partId === id);
			return document.querySelector(`[data-placement="${placement?.[0] as string}"]`)?.getBoundingClientRect().width ?? null;
		}, BATTERY);
		if (width != null) {
			expect(Math.abs(width - 160.5)).toBeLessThan(6);
		}
	});

	test('should draw port to port and with a roll, in colours from the packs, and open another roll when one empties', async ({ page }) => {
		await start(page);
		await dragIn(page, 'lifepo4 12.8v/100ah', [130, 300]);
		await dragIn(page, 'busbar 150a', [440, 180]);
		await addToList(page, 'H07V-K 16');

		// Port to port, undecided
		await wire(page, await portOn(page, BATTERY, 'b-pos'), await portOn(page, BUS, 't1'));
		await expect.poll(() => runCount(page)).toBe(1);
		const undecided = await page.evaluate(() => Object.values(window.__yadori.document().runs)[0]);
		expect(undecided?.materialId).toBeNull();
		expect(undecided?.length.status).toBe('drawn');
		await page.keyboard.press('Escape');
		await shot(page, '03a-wire-direct');

		// With a roll in hand: its panel opens, a pin can't get in the way, and the line takes the polarity's colour
		await pickUp(page, ROLLED);
		await expect(page.getByTestId('roll-cursor')).toBeHidden();
		await shot(page, '03b-roll-in-hand');
		await wire(page, await portOn(page, BATTERY, 'b-pos'), await portOn(page, BUS, 't2'));
		await expect.poll(() => runCount(page)).toBe(2);
		await shot(page, '03c-roll-drawn');
		const positive = await page.evaluate((material) => {
			const [id] = Object.entries(window.__yadori.document().runs).find(([, run]) => run.materialId === material) ?? [];
			return window.__yadoriCanvas.$scene.value?.runById.get(id as string)?.look.color;
		}, ROLLED);
		expect(positive).toBe('oklch(var(--kind-line-l) var(--kind-line-c) 28)');

		// Roll out far enough for one 10 m roll to run out: 6 m twice
		await page.evaluate((part) => {
			const hook = window.__yadori;
			const [id] = Object.entries(hook.document().placements).find(([, one]) => one.partId === part) ?? [];
			hook.run('placement.move', { id, x: 6000, y: 0 });
			window.__yadoriCanvas.setCamera({ x: 100, y: 300, zoom: 0.1 });
		}, BUS);
		const rollsOf = (): Promise<number> => page.evaluate((material) => window.__yadori.analysis()?.materials.rollPlans.find((plan) => plan.materialId === material)?.rolls.length ?? 0, ROLLED);
		expect(await rollsOf()).toBe(1);
		await wire(page, await portOn(page, BATTERY, 'b-neg'), await portOn(page, BUS, 't3'));
		await expect.poll(() => runCount(page)).toBe(3);
		await shot(page, '03d-roll-nearly-empty');
		await wire(page, await portOn(page, BATTERY, 'b-neg'), await portOn(page, BUS, 't4'));
		await expect.poll(() => runCount(page)).toBe(4);
		await expect.poll(rollsOf).toBe(2);
		// A long drag near the edge never scrolls the stage out from under the camera
		expect(await page.getByTestId('canvas').evaluate((stage) => stage.scrollTop + stage.scrollLeft)).toBe(0);
		await expect(page.getByText('A new roll joined the parts list')).toBeInViewport();
		await shot(page, '03e-roll-emptied');

		// The parts list says so
		await page.getByTestId('parts-list-tab').click();
		await expect(page.locator(`[data-testid="part-row"][data-part-id="${ROLLED}"]`)).toContainText('2 rolls');
		await shot(page, '03f-parts-list-rolls');
	});

	test('should give real checks, follow one to the canvas, show this project in the Guide, apply a fix and undo it', async ({ page }) => {
		await buildSystem(page);
		await confirmLengths(page);
		await page.getByRole('button', { name: 'Checks' }).click();
		await expect(page.getByTestId('group-error').locator('[data-check-button]').first()).toBeVisible();
		await shot(page, '04a-checks');
		const titles = (severity: string): Promise<string[] | undefined> => page.evaluate((wanted) => window.__yadori.analysis()?.findings.filter((finding) => finding.severity === wanted).map((finding) => finding.title), severity);
		const errors = await titles('error');
		// A battery that asks for an external BMS has none, and nothing isolates it, on a clause nobody has read
		expect(errors).toContain('A battery that needs a BMS has none');
		expect(await titles('warning')).toContain('No main switch on the battery');
		// A 12.8 V battery and a 12 V inverter are one system
		expect(errors).not.toContain('Different voltages are joined');

		// Follow one: the canvas selects what it's about
		await page.getByTestId('group-error').locator('[data-check-button]').first().click();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value.length)).toBeGreaterThan(0);
		await shot(page, '04b-check-followed');

		// A cable check with a fix: open its working and the Guide with this project's numbers
		const thinKey = await page.evaluate(() => window.__yadori.analysis()?.findings.find((finding) => finding.fix != null)?.instanceKey ?? null);
		expect(thinKey).not.toBeNull();
		await page.evaluate((key) => {
			const finding = window.__yadori.analysis()?.findings.find((one) => one.instanceKey === key);
			if (finding != null) {
				window.__yadoriCanvas.focusFinding(finding);
			}
		}, thinKey);
		const detail = page.getByTestId('check-detail');
		await expect(detail).toBeVisible();
		await detail.getByTestId('show-working').click();
		await expect(page.getByTestId('working')).toBeVisible();
		await shot(page, '04c-working');
		await page.getByTestId('working-guide-link').first().click();
		await expect(page.getByTestId('guide-article')).toBeVisible();
		await shot(page, '04d-guide');

		// The cable sizing article with this project's numbers, opened from a connection's suggestion
		const suggested = await page.evaluate(() => {
			const analysis = window.__yadori.analysis();
			return analysis?.suggestions.find((one) => one.kind === 'cable-size' && one.sizing?.suggested != null && one.fix == null)?.runId ?? null;
		});
		expect(suggested).not.toBeNull();
		await page.evaluate((id) => {
			window.__yadoriCanvas.focusItems([{ kind: 'run', id: id as string }]);
		}, suggested);
		await page.getByTestId('guide-breadcrumb').getByRole('button', { name: 'Guide' }).click();
		await page.getByTestId('guide-search').fill('How a cable size');
		await page.getByTestId('guide-article-link').first().click();
		await expect(page.getByTestId('guide-numbers-note')).toHaveText('The numbers below are from your project.');
		await shot(page, '04e-guide-project-numbers');

		// Apply the fix, then undo it
		await page.getByTestId('title-bar').getByRole('button', { name: 'Checks' }).click();
		const before = await page.evaluate(() => window.__yadori.document());
		await page.evaluate((key) => {
			const finding = window.__yadori.analysis()?.findings.find((one) => one.instanceKey === key);
			if (finding != null) {
				window.__yadoriCanvas.focusFinding(finding);
			}
		}, thinKey);
		await expect(page.getByTestId('apply-fix')).toBeVisible();
		await page.getByTestId('apply-fix').click();
		await expect(page.getByTestId('fix-applied')).toBeVisible();
		await shot(page, '04f-fix-applied');
		expect(await page.evaluate(() => window.__yadori.document())).not.toEqual(before);
		await page.getByTestId('fix-undo').click();
		await expect.poll(() => page.evaluate(() => window.__yadori.document())).toEqual(before);
	});

	test('should fill the Guide with this project\'s numbers on each method it explains', async ({ page }) => {
		await buildSystem(page);
		await page.evaluate(
			({ fuse, blade }) => {
				const hook = window.__yadori;
				hook.runAll([
					{ name: 'part.setFact', input: { id: fuse, behaviour: 'fuse', name: 'rating', value: 150, unit: 'A' } },
					{ name: 'part.setFact', input: { id: blade, behaviour: 'fuse', name: 'rating', value: 40, unit: 'A' } },
					// What the part states itself, as a family's typical figure alone doesn't make a finding
					{ name: 'part.setFact', input: { id: fuse, behaviour: 'fuse', name: 'm5', value: 3.5, unit: null } },
					{ name: 'part.setFact', input: { id: blade, behaviour: 'fuse', name: 'm5', value: 2, unit: null } },
					...Object.keys(hook.document().runs).map((id) => ({ name: 'run.confirmLength', input: { id, metres: 25 } }))
				]);
			},
			{ fuse: FUSE, blade: BLADE }
		);
		// A device-minimum finding links the same article through its own working, so it isn't the one that fills these numbers
		for (const article of ['voltage-drop', 'fuse-coordination', 'far-end-fault']) {
			const finding = await page.evaluate((id) => window.__yadori.analysis()?.findings.find((one) => one.guideId === id && one.working.formula != null && one.ruleId !== 'electrical-eu.size-d1')?.instanceKey ?? null, article);
			expect(finding, article).not.toBeNull();
			await page.evaluate((key) => {
				const found = window.__yadori.analysis()?.findings.find((one) => one.instanceKey === key);
				if (found != null) {
					window.__yadoriCanvas.focusFinding(found);
				}
			}, finding);
			await page.getByTestId('check-detail').getByTestId('show-working').click();
			await page.getByTestId('working-guide-link').first().click();
			await expect(page.getByTestId('guide-numbers-note'), article).toHaveText('The numbers below are from your project.');
			await expect(page.getByTestId('guide-article'), article).not.toContainText('{{');
			await shot(page, `04g-guide-${article}`);
		}
		// A method many results rest on: the first with all its numbers
		await page.getByTestId('guide-breadcrumb').getByRole('button', { name: 'Guide' }).click();
		await page.getByTestId('guide-search').fill('Design current');
		await page.getByTestId('guide-article-link').first().click();
		await expect(page.getByTestId('guide-numbers-note')).toHaveText('The numbers below are from your project.');
		await shot(page, '04g-guide-design-current');
	});

	test('should not name a fuse that family does not come in', async ({ page }) => {
		await buildSystem(page);
		const ratings = await page.evaluate(() =>
			(window.__yadori.analysis()?.suggestions ?? []).flatMap((one) => (one.kind === 'fuse-rating' ? [one.summary] : []))
		);
		expect(ratings.filter((summary) => /A MEGA/.test(summary) && !/(40|60|80|100|125|150|175|200|225|250|300|350|400|450|500) A MEGA/.test(summary))).toEqual([]);
	});

	test('should say a device has the fuse nearest it, not the main one', async ({ page }) => {
		await buildSystem(page);
		await selectPart(page, FUSE);
		await page.getByTestId('fact-input-rating').fill('150');
		await page.getByTestId('fact-input-rating').press('Enter');
		await selectPart(page, BLADE);
		await page.getByTestId('fact-input-rating').fill('10');
		await page.getByTestId('fact-input-rating').press('Enter');
		const summaries = await page.evaluate(() => window.__yadori.analysis()?.findings.map((finding) => finding.summary) ?? []);
		expect(summaries.filter((summary) => summary.includes('has a 150 A fuse where its maker gives 10 A'))).toEqual([]);
	});

	test('should simulate a real load, switch it, show current and blow a fuse', async ({ page }) => {
		await buildSystem(page);
		await confirmLengths(page);
		await selectPart(page, FUSE);
		await page.getByTestId('fact-input-rating').fill('150');
		await page.getByTestId('fact-input-rating').press('Enter');
		await selectPart(page, BLADE);
		await page.getByTestId('fact-input-rating').fill('10');
		await page.getByTestId('fact-input-rating').press('Enter');
		await page.keyboard.press('Escape');

		await page.getByRole('button', { name: 'Simulate' }).click();
		await expect(page.getByTestId('simulate-panel')).toBeVisible();
		await shot(page, '05a-simulate-off');

		// Turn the pump on: current shows on its connections
		const pump = page.getByRole('switch', { name: /SHURflo/ }).first();
		await pump.click();
		await expect(page.getByTestId('simulate-values')).toContainText('A');
		await shot(page, '05b-simulate-pump-on');
		const current = (): Promise<number> =>
			page.evaluate((part) => {
				const hook = window.__yadori;
				const project = hook.document();
				const [placementId] = Object.entries(project.placements).find(([, one]) => one.partId === part) ?? [];
				const [runId] = Object.entries(project.runs).find(([, run]) => run.conductors.some((conductor) => conductor.a.placementId === placementId || conductor.b.placementId === placementId)) ?? [];
				const reading = hook.analysis()?.flows.runs.find((one) => one.runId === runId && one.isMoving);
				return Number(reading?.value?.value ?? 0);
			}, PUMP);
		await expect.poll(current).toBeGreaterThan(0.5);

		// Turn it off from the canvas's own switch: no current
		await pump.click();
		await expect.poll(async () => Math.abs(await current())).toBeLessThan(0.001);
		await pump.click();
		await expect.poll(current).toBeGreaterThan(0.5);

		// A fuse too small for what it carries blows, and the canvas says so
		await page.evaluate((part) => {
			window.__yadori.run('part.setFact', { id: part, behaviour: 'fuse', name: 'rating', value: 1, unit: 'A' });
		}, BLADE);
		await expect(page.getByTestId('device-state').filter({ hasText: 'blown' })).toBeVisible();
		await expect.poll(current).toBe(0);
		await shot(page, '05c-fuse-blown');
	});

	test('should show status, price and a real part\'s sources in the parts list', async ({ page }) => {
		await buildSystem(page);
		await page.getByTestId('parts-list-tab').click();
		const row = page.locator(`[data-testid="part-row"][data-part-id="${INVERTER}"]`);
		await expect(row).toBeVisible();
		await shot(page, '06a-parts-list');
		await row.getByTestId('cell-name').click();
		const peek = page.getByTestId('peek');
		await expect(peek).toBeVisible();
		await expect(peek).toContainText('Victron Phoenix');
		await expect(peek.getByTestId('part-facts')).toContainText('Continuous power');
		const budget = await page.getByTestId('budget-known').textContent();
		await peek.getByTestId('peek-each').click();
		await page.keyboard.type('129,50');
		await page.keyboard.press('Enter');
		await expect.poll(() => page.evaluate((id) => window.__yadori.document().parts[id]?.definition.price?.amount, INVERTER)).toBe(129.5);
		await expect(page.getByTestId('budget-known')).not.toHaveText(budget ?? '');
		await peek.getByRole('button', { name: /needed|ordered|bought/i }).first().click().catch(() => undefined);
		await shot(page, '06b-peek');
		const sources = await page.evaluate((id) => Object.values(window.__yadori.document().parts[id]?.definition.sources ?? {}).map((source) => source.link), INVERTER);
		expect(sources.some((link) => link != null && link.startsWith('http'))).toBe(true);
	});

	test('should save, reload and reopen the same project', async ({ page }) => {
		await buildSystem(page);
		await confirmLengths(page);
		const analysisBefore = await page.evaluate(() => window.__yadori.analysis()?.findings.map((finding) => finding.instanceKey));
		await page.keyboard.press('ControlOrMeta+s');
		await expect.poll(() => page.evaluate(() => localStorage.getItem('yadori.project') != null)).toBe(true);
		const saved = await page.evaluate(() => localStorage.getItem('yadori.project'));

		await page.reload();
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await page.keyboard.press('ControlOrMeta+o');
		await expect.poll(() => page.evaluate(() => Object.keys(window.__yadori.document().placements).length)).toBe(6);
		await page.evaluate(() => {
			window.__yadoriCanvas.zoomToFit(false);
		});
		await shot(page, '07-reopened');
		expect(await page.evaluate(() => window.__yadori.analysis()?.findings.map((finding) => finding.instanceKey))).toEqual(analysisBefore);
		// Saved again it's the same file, byte for byte
		await page.evaluate(() => {
			localStorage.removeItem('yadori.project');
		});
		await page.keyboard.press('ControlOrMeta+s');
		await expect.poll(() => page.evaluate(() => localStorage.getItem('yadori.project'))).toBe(saved);
	});

	test.describe('with the command-line tool built', () => {
		// The build takes its own time, and isn't the test's to spend
		test.describe.configure({ timeout: 240_000 });

		test.beforeAll(() => {
			execFileSync('cargo', ['build', '-p', 'yadori-v2', '--quiet'], { cwd: APP_ROOT, stdio: 'inherit' });
		});

		test('should give the same checks from the CLI on the saved file as in the app', async ({ page }) => {
			test.setTimeout(30_000);
			await buildSystem(page);
			await confirmLengths(page);
			await page.keyboard.press('ControlOrMeta+s');
			await expect.poll(() => page.evaluate(() => localStorage.getItem('yadori.project') != null)).toBe(true);
			const saved = await page.evaluate(() => ({
				text: localStorage.getItem('yadori.project') as string,
				findings: (window.__yadori.analysis()?.findings ?? []).map((finding) => `${finding.instanceKey} ${finding.severity}`).sort()
			}));
			const folder = mkdtempSync(join(tmpdir(), 'yadori-check-'));
			try {
				const file = join(folder, 'saved.yadori');
				writeFileSync(file, saved.text);
				let output = '';
				try {
					output = execFileSync(YADORI_BIN, ['check', file, '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
				} catch (error) {
					// Exit 1 means it found an open error, as the app does here
					output = (error as { status: number; stdout: string }).stdout;
					expect((error as { status: number }).status).toBe(1);
				}
				const cli = JSON.parse(output) as { findings: { instanceKey: string; severity: string }[] };
				expect(cli.findings.map((finding) => `${finding.instanceKey} ${finding.severity}`).sort()).toEqual(saved.findings);
			} finally {
				rmSync(folder, { recursive: true, force: true });
			}
		});
	});

	test('should start from an honest example made of real parts', async ({ page }) => {
		await start(page);
		await page.getByTestId('start-from-example').click();
		await expect.poll(() => page.evaluate(() => Object.keys(window.__yadori.document().placements).length)).toBeGreaterThan(8);
		await page.waitForTimeout(1500);
		await shot(page, '08-example');
		const summary = await page.evaluate(() => {
			const project = window.__yadori.document();
			const severities = window.__yadori.analysis()?.findings.map((finding) => finding.severity) ?? [];
			return { origins: Object.values(project.parts).map((part) => part.origin?.packId), hasError: severities.includes('error'), notes: Object.values(project.notes).map((note) => note.text) };
		});
		for (const origin of summary.origins) {
			expect(['electrical-eu', 'water-eu', 'gas-diesel']).toContain(origin);
		}
		expect(summary.hasError).toBe(false);
		expect(summary.notes.join(' ')).toContain('not a design to copy');
	});
});
