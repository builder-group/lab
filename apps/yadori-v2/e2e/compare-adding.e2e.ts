import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { measureFrames, type TFrameStats } from './helpers/stress';

/**
 * Puts numbers on the two ways of adding and connecting, both through real pointer and keyboard input. Run it with
 * YADORI_COMPARE=1, and YADORI_REAL_PROJECT naming a .yadori file for the measures on a real project. It writes numbers.json and
 * screenshots to YADORI_COMPARE_OUT. Anything set up with commands is set-up and isn't counted.
 */

/* eslint-disable turbo/no-undeclared-env-vars -- Only this script reads them, to say where things are */
const IS_ON = process.env['YADORI_COMPARE'] === '1';
const OUT = process.env['YADORI_COMPARE_OUT'] ?? '.local/compare';
const REAL_PROJECT = process.env['YADORI_REAL_PROJECT'] ?? '.local/compare/real.yadori';
/* eslint-enable turbo/no-undeclared-env-vars */

type TVersion = 'panel' | 'tray';
const VERSIONS: TVersion[] = ['panel', 'tray'];

interface TPoint {
	x: number;
	y: number;
}

const BATTERY = 'electrical-eu/victron-lifepo4-12-100-smart';
const FUSE = 'electrical-eu/mega-fuse-150a';
const SWITCH = 'electrical-eu/victron-battery-switch-275';
const INVERTER = 'electrical-eu/victron-phoenix-12-800';
const SHUNT = 'electrical-eu/victron-smartshunt-500';
const BUSBAR = 'electrical-eu/victron-busbar-150a-4p';
const CABLE = 'electrical-eu/h07v-k-25';
const PUMP = 'water-eu/shurflo-4008-101-e65';
const FILTER = 'water-eu/yachticon-inline-65340';

/** A person's input, counted */
class Hands {
	presses = 0;
	drags = 0;
	keys = 0;
	words = 0;
	characters = 0;
	scrolls = 0;

	constructor(private readonly page: Page) {}

	get total(): number {
		return this.presses + this.drags + this.keys + this.words + this.scrolls;
	}

	async pressAt(point: TPoint, modifier?: 'Shift'): Promise<void> {
		this.presses += 1;
		await this.page.mouse.move(point.x, point.y, { steps: 2 });
		if (modifier != null) {
			await this.page.keyboard.down(modifier);
		}
		await this.page.mouse.down();
		await this.page.mouse.up();
		if (modifier != null) {
			await this.page.keyboard.up(modifier);
		}
		await this.page.waitForTimeout(30);
	}

	async press(target: Locator): Promise<void> {
		await expect(target).toBeVisible();
		const box = await target.boundingBox();
		if (box == null) {
			throw new Error('Nothing to press');
		}
		await this.pressAt({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
	}

	async drag(from: TPoint, to: TPoint): Promise<void> {
		this.drags += 1;
		await this.page.mouse.move(from.x, from.y);
		await this.page.mouse.down();
		await this.page.mouse.move(from.x + (to.x - from.x) / 2, from.y + (to.y - from.y) / 2 + 6, { steps: 5 });
		await this.page.mouse.move(to.x, to.y, { steps: 5 });
		await this.page.mouse.up();
		await this.page.waitForTimeout(40);
	}

	async dragFrom(target: Locator, to: TPoint): Promise<void> {
		await expect(target).toBeVisible();
		const box = await target.boundingBox();
		if (box == null) {
			throw new Error('Nothing to drag');
		}
		await this.drag({ x: box.x + box.width / 2, y: box.y + box.height / 3 }, to);
	}

	async key(name: string): Promise<void> {
		this.keys += 1;
		await this.page.keyboard.press(name);
		await this.page.waitForTimeout(30);
	}

	/** One word typed is one thing done. The characters are counted beside it. */
	async type(text: string): Promise<void> {
		this.words += 1;
		this.characters += text.length;
		await this.page.keyboard.type(text);
		await this.page.waitForTimeout(60);
	}

	async wheel(over: TPoint, deltaY: number): Promise<void> {
		this.scrolls += 1;
		await this.page.mouse.move(over.x, over.y);
		await this.page.mouse.wheel(0, deltaY);
		await this.page.waitForTimeout(80);
	}

	result(extra: Record<string, unknown> = {}): Record<string, unknown> {
		return { total: this.total, presses: this.presses, drags: this.drags, keys: this.keys, words: this.words, characters: this.characters, scrolls: this.scrolls, ...extra };
	}
}

async function open(page: Page, version: TVersion, scheme: 'light' | 'dark' = 'light'): Promise<void> {
	await page.addInitScript((wanted) => {
		window.localStorage.setItem('yadori.appearance', JSON.stringify(wanted));
	}, { adding: version, scheme });
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
	await page.waitForTimeout(100);
}

async function stagePoint(page: Page, fx: number, fy: number): Promise<TPoint> {
	const box = await page.getByTestId('canvas').boundingBox();
	if (box == null) {
		throw new Error('No canvas');
	}
	return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

async function portOn(page: Page, partId: string, portId: string, nth = 0): Promise<TPoint> {
	return page.evaluate(
		({ part, port, index }) => {
			const project = window.__yadori.document();
			const placement = Object.values(project.placements).filter((one) => one.partId === part)[index];
			const spot = project.parts[part]?.definition.ports?.find((one) => one.id === port);
			if (placement == null || spot == null) {
				throw new Error(`No port ${part} ${port}`);
			}
			const camera = window.__yadoriCanvas.$camera.value;
			const box = (document.querySelector('[data-testid=canvas]') as HTMLElement).getBoundingClientRect();
			return { x: box.x + camera.x + (placement.x + spot.x) * camera.zoom, y: box.y + camera.y + (placement.y + spot.y) * camera.zoom };
		},
		{ part: partId, port: portId, index: nth }
	);
}

/** Adds a part with whatever each version offers for it, the shortest way: search, then drag it out */
async function addPart(hands: Hands, page: Page, version: TVersion, query: string, spot: TPoint): Promise<void> {
	if (version === 'panel') {
		await hands.key('a');
		await hands.type(query);
		await hands.dragFrom(page.getByTestId('add-result').first(), spot);
	} else {
		await hands.press(page.getByTestId('catalog-search'));
		await page.keyboard.press('Meta+a');
		await hands.type(query);
		await hands.dragFrom(page.getByTestId('catalog-part').first(), spot);
	}
	await page.waitForTimeout(80);
}

/** The same by keys and a click: search, Enter, then a click where it goes */
async function addPartByKeys(hands: Hands, page: Page, query: string, spot: TPoint, isShift = false): Promise<void> {
	if (!isShift) {
		await hands.key('a');
	}
	await hands.type(query);
	await hands.key('Enter');
	await hands.pressAt(spot, isShift ? 'Shift' : undefined);
	await page.waitForTimeout(80);
}

async function takeCable(hands: Hands, page: Page, version: TVersion, query: string): Promise<void> {
	if (version === 'panel') {
		await hands.key('a');
		await hands.type(query);
		await hands.key('Enter');
	} else {
		await hands.press(page.getByTestId('catalog-search'));
		await page.keyboard.press('Meta+a');
		await hands.type(query);
		await hands.dragFrom(page.getByTestId('catalog-part').first(), await stagePoint(page, 0.55, 0.05));
	}
	await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$heldMaterial.value !== undefined)).toBe(true);
}

/** Pairs of busbars, ready to wire, with nothing counted */
async function seedBusbars(page: Page, pairs: number, material: string | null = null): Promise<string[]> {
	return page.evaluate(
		({ count, bar, withMaterial }) => {
			const hook = window.__yadori;
			const cx = window.__yadoriCanvas;
			const canvasId = hook.document().canvases[0]?.id as string;
			const found = (id: string) => {
				const pack = hook.catalog().find((one) => one.parts.some((part) => part.id === id));
				const definition = pack?.parts.find((part) => part.id === id);
				if (pack == null || definition == null) {
					throw new Error(`No part ${id}`);
				}
				return { name: 'part.add', input: { id, definition, origin: { packId: pack.manifest.id, version: pack.manifest.version } } };
			};
			const commands: { name: string; input: unknown }[] = [found(bar), ...(withMaterial != null ? [found(withMaterial)] : [])];
			const runs: string[] = [];
			for (let index = 0; index < count; index += 1) {
				commands.push({ name: 'placement.add', input: { id: `l${String(index)}`, canvasId, partId: bar, x: 0, y: index * 160 } });
				commands.push({ name: 'placement.add', input: { id: `r${String(index)}`, canvasId, partId: bar, x: 900, y: index * 160 } });
				if (withMaterial != null) {
					runs.push(`w${String(index)}`);
					commands.push({ name: 'run.add', input: { id: `w${String(index)}`, canvasId, materialId: withMaterial, conductors: [{ a: { placementId: `l${String(index)}`, portId: 't1' }, b: { placementId: `r${String(index)}`, portId: 't1' } }] } });
				}
			}
			const [isOk, error] = hook.runAll(commands);
			if (!isOk) {
				throw new Error(JSON.stringify(error));
			}
			cx.shell.unfoldAll();
			cx.setCamera({ x: 60, y: 60, zoom: 0.5 });
			return runs;
		},
		{ count: pairs, bar: BUSBAR, withMaterial: material }
	);
}

async function wirePair(hands: Hands, page: Page, index: number): Promise<void> {
	const point = (id: string): Promise<TPoint> =>
		page.evaluate(
			({ placementId }) => {
				const project = window.__yadori.document();
				const placement = project.placements[placementId];
				const spot = project.parts[placement?.partId as string]?.definition.ports?.find((one) => one.id === 't1');
				const camera = window.__yadoriCanvas.$camera.value;
				const box = (document.querySelector('[data-testid=canvas]') as HTMLElement).getBoundingClientRect();
				return { x: box.x + camera.x + ((placement?.x ?? 0) + (spot?.x ?? 0)) * camera.zoom, y: box.y + camera.y + ((placement?.y ?? 0) + (spot?.y ?? 0)) * camera.zoom };
			},
			{ placementId: id }
		);
	await hands.drag(await point(`l${String(index)}`), await point(`r${String(index)}`));
}

const documentOf = (page: Page) => page.evaluate(() => window.__yadori.document());

async function runPoint(page: Page, id: string): Promise<TPoint> {
	return page.evaluate((runId) => {
		const cx = window.__yadoriCanvas;
		const run = cx.scene?.runById.get(runId);
		// Along its longest stretch, away from the middle where a check's mark can sit
		const points = run?.drawn ?? [];
		let a = points[0] ?? { x: 0, y: 0 };
		let b = points[1] ?? a;
		for (let index = 0; index + 1 < points.length; index += 1) {
			const from = points[index] as { x: number; y: number };
			const to = points[index + 1] as { x: number; y: number };
			if (Math.hypot(to.x - from.x, to.y - from.y) > Math.hypot(b.x - a.x, b.y - a.y)) {
				a = from;
				b = to;
			}
		}
		const camera = cx.$camera.value;
		const box = (document.querySelector('[data-testid=canvas]') as HTMLElement).getBoundingClientRect();
		return { x: box.x + camera.x + (a.x + (b.x - a.x) * 0.3) * camera.zoom, y: box.y + camera.y + (a.y + (b.y - a.y) * 0.3) * camera.zoom };
	}, id);
}

/** Five parts and five connections, from an empty project */
async function buildSmallSystem(hands: Hands, page: Page, version: TVersion, way: 'drag' | 'keys'): Promise<void> {
	if (version === 'tray') {
		await hands.press(page.getByRole('tab', { name: 'Catalog' }));
	}
	const spots: [string, number, number][] = [
		['lifepo4 12.8v/100ah', 0.22, 0.72],
		['mega fuse 150', 0.3, 0.22],
		['battery switch 275', 0.6, 0.2],
		['phoenix 12 800', 0.72, 0.56],
		['smartshunt', 0.45, 0.88]
	];
	for (const [query, fx, fy] of spots) {
		const spot = await stagePoint(page, fx, fy);
		if (way === 'keys') {
			await addPartByKeys(hands, page, query, spot);
		} else {
			await addPart(hands, page, version, query, spot);
		}
	}
	await takeCable(hands, page, version, 'H07V-K 25');
	const pairs: [string, string, string, string][] = [
		[BATTERY, 'b-pos', FUSE, 'a'],
		[FUSE, 'b', SWITCH, 'a'],
		[SWITCH, 'b', INVERTER, 'dc-pos'],
		[BATTERY, 'b-neg', SHUNT, 'battery'],
		[SHUNT, 'load', INVERTER, 'dc-neg']
	];
	for (const [a, portA, b, portB] of pairs) {
		await hands.drag(await portOn(page, a, portA), await portOn(page, b, portB));
	}
	await hands.key('Escape');
	const document = await documentOf(page);
	expect(Object.keys(document.placements)).toHaveLength(5);
	expect(Object.values(document.runs).filter((run) => run.materialId != null)).toHaveLength(5);
}

// MARK: - Walk-throughs

const walks: { name: string; run: (page: Page, version: TVersion, hands: Hands) => Promise<Record<string, unknown>> }[] = [
	{
		name: '1 empty project to a battery, fuse, switch, inverter and shunt, connected, cables chosen',
		run: async (page, version, hands) => {
			await buildSmallSystem(hands, page, version, 'drag');
			return {};
		}
	},
	{
		name: '2 add a part you cannot name, by browsing',
		run: async (page, version, hands) => {
			const spot = await stagePoint(page, 0.6, 0.5);
			if (version === 'panel') {
				await hands.press(page.getByTestId('add-button'));
				const shelf = page.getByTestId('add-shelf').filter({ hasText: 'Monitor' });
				const panel = await page.getByTestId('add-panel').boundingBox();
				const isInView = async (): Promise<boolean> => {
					const box = (await shelf.count()) > 0 ? await shelf.boundingBox() : null;
					return box != null && panel != null && box.y + box.height <= panel.y + panel.height;
				};
				for (let scrolled = 0; scrolled < 20 && !(await isInView()); scrolled += 1) {
					await hands.wheel({ x: (panel?.x ?? 0) + 100, y: (panel?.y ?? 0) + 200 }, 400);
				}
				await hands.press(shelf);
				await expect(page.getByTestId('add-result').or(page.getByTestId('add-family')).first()).toBeVisible();
				if ((await page.getByTestId('add-result').count()) === 0) {
					await hands.press(page.getByTestId('add-family').first());
				}
				await hands.dragFrom(page.getByTestId('add-result').first(), spot);
			} else {
				await hands.press(page.getByRole('tab', { name: 'Catalog' }));
				const section = page.getByTestId('catalog-section').filter({ hasText: 'Monitor' });
				for (let scrolled = 0; scrolled < 12 && !(await section.isVisible()); scrolled += 1) {
					await hands.wheel(await stagePoint(page, -0.1, 0.5), 400);
				}
				await hands.press(section);
				await hands.dragFrom(page.getByTestId('catalog-part').first(), spot);
			}
			expect(Object.keys((await documentOf(page)).placements)).toHaveLength(1);
			return {};
		}
	},
	{
		name: '3 wire 8 connections of the same cable, choosing it once',
		run: async (page, version, hands) => {
			await seedBusbars(page, 8);
			if (version === 'tray') {
				await hands.press(page.getByRole('tab', { name: 'Catalog' }));
			}
			await takeCable(hands, page, version, 'H07V-K 25');
			for (let index = 0; index < 8; index += 1) {
				await wirePair(hands, page, index);
			}
			await hands.key('Escape');
			expect(Object.values((await documentOf(page)).runs).filter((run) => run.materialId != null)).toHaveLength(8);
			return {};
		}
	},
	{
		name: '4 wire 8 connections of different cables',
		run: async (page, version, hands) => {
			await seedBusbars(page, 8);
			const sizes = ['H07V-K 1.5', 'H07V-K 2.5', 'H07V-K 4', 'H07V-K 6', 'H07V-K 10', 'H07V-K 16', 'H07V-K 25', 'H07V-K 35'];
			for (let index = 0; index < 8; index += 1) {
				await wirePair(hands, page, index);
				if (version === 'panel') {
					await hands.key('m');
				} else {
					await hands.press(page.getByTestId('material-button'));
				}
				await expect(page.getByTestId('material-menu').getByRole('textbox')).toBeFocused();
				await hands.type(sizes[index] as string);
				await hands.key('Enter');
				await page.keyboard.press('Escape');
			}
			const materials = new Set(Object.values((await documentOf(page)).runs).map((run) => run.materialId));
			expect(materials.size).toBe(8);
			expect(materials.has(null)).toBe(false);
			return {};
		}
	},
	{
		name: '5 start from a battery, drag a wire out, then add what it goes to',
		run: async (page, version, hands) => {
			await page.evaluate((battery) => {
				const hook = window.__yadori;
				const pack = hook.catalog().find((one) => one.parts.some((part) => part.id === battery));
				const definition = pack?.parts.find((part) => part.id === battery);
				hook.runAll([
					{ name: 'part.add', input: { id: battery, definition, origin: { packId: pack?.manifest.id, version: pack?.manifest.version } } },
					{ name: 'placement.add', input: { id: 'b', canvasId: hook.document().canvases[0]?.id, partId: battery, x: 200, y: 700 } }
				]);
				window.__yadoriCanvas.shell.unfoldAll();
				window.__yadoriCanvas.setCamera({ x: 60, y: 60, zoom: 0.5 });
			}, BATTERY);
			const from = await portOn(page, BATTERY, 'b-pos');
			const to = { x: from.x + 260, y: from.y - 140 };
			if (version === 'panel') {
				await hands.drag(from, to);
				await hands.type('mega fuse 150');
				await hands.key('Enter');
			} else {
				await hands.press(page.getByRole('tab', { name: 'Catalog' }));
				await hands.press(page.getByTestId('catalog-search'));
				await hands.type('mega fuse 150');
				await hands.dragFrom(page.getByTestId('catalog-part').first(), to);
				await hands.drag(from, await portOn(page, FUSE, 'a'));
			}
			expect(Object.keys((await documentOf(page)).runs)).toHaveLength(1);
			return {};
		}
	},
	{
		name: '6 change the cable on 4 wires at once',
		run: async (page, version, hands) => {
			const runs = await seedBusbars(page, 4, 'electrical-eu/h07v-k-10');
			await page.waitForTimeout(150);
			if (version === 'panel') {
				for (const [index, id] of runs.entries()) {
					await hands.pressAt(await runPoint(page, id), index > 0 ? 'Shift' : undefined);
				}
				await hands.key('m');
				await expect(page.getByTestId('material-menu').getByRole('textbox')).toBeFocused();
				await hands.type('H07V-K 25');
				await hands.key('Enter');
			} else {
				for (const id of runs) {
					await hands.pressAt(await runPoint(page, id));
					await hands.press(page.getByTestId('material-button'));
					await expect(page.getByTestId('material-menu').getByRole('textbox')).toBeFocused();
					await hands.type('H07V-K 25');
					await hands.key('Enter');
				}
			}
			expect(Object.values((await documentOf(page)).runs).every((run) => run.materialId === CABLE)).toBe(true);
			return {};
		}
	},
	{
		name: '7 find out how much of each cable to buy',
		run: async (page, _version, hands) => {
			await seedBusbars(page, 4, 'electrical-eu/h07v-k-10');
			await hands.press(page.getByRole('tab', { name: 'Parts list' }));
			const plan = page.getByTestId('roll-plan').first();
			await plan.waitFor({ state: 'attached' });
			for (let scrolled = 0; scrolled < 6; scrolled += 1) {
				const box = await plan.boundingBox();
				if (box != null && box.y + 40 < (page.viewportSize()?.height ?? 900)) {
					break;
				}
				await hands.wheel(await stagePoint(page, 0.5, 0.5).catch(() => ({ x: 800, y: 500 })), 500);
			}
			return {};
		}
	},
	{
		name: '8 a wrong connection, water to battery',
		run: async (page, _version, hands) => {
			await page.evaluate(
				([battery, pump]) => {
					const hook = window.__yadori;
					const add = (id: string) => {
						const pack = hook.catalog().find((one) => one.parts.some((part) => part.id === id));
						return { name: 'part.add', input: { id, definition: pack?.parts.find((part) => part.id === id), origin: { packId: pack?.manifest.id, version: pack?.manifest.version } } };
					};
					const canvasId = hook.document().canvases[0]?.id;
					hook.runAll([add(battery as string), add(pump as string), { name: 'placement.add', input: { id: 'b', canvasId, partId: battery, x: 100, y: 200 } }, { name: 'placement.add', input: { id: 'p', canvasId, partId: pump, x: 800, y: 200 } }]);
					window.__yadoriCanvas.shell.unfoldAll();
					window.__yadoriCanvas.setCamera({ x: 60, y: 60, zoom: 0.5 });
				},
				[BATTERY, PUMP]
			);
			const from = await portOn(page, PUMP, 'out');
			const to = await portOn(page, BATTERY, 'b-neg');
			await hands.drag(from, to);
			await expect(page.getByTestId('refusal')).toContainText("Water doesn't connect to DC power.");
			expect(Object.keys((await documentOf(page)).runs)).toHaveLength(0);
			return { refusal: await page.getByTestId('refusal').innerText() };
		}
	},
	{
		name: '9 a whole plumbing run, then an electrical run, on the real project',
		run: async (page, version, hands) => {
			await page.evaluate((text) => {
				window.__yadori.load(text);
			}, readFileSync(REAL_PROJECT, 'utf8'));
			await page.waitForTimeout(400);
			// Empty canvas beside the board, at a zoom to work at. Getting there is the same in both, so it isn't counted.
			await page.evaluate(() => {
				window.__yadoriCanvas.setCamera({ x: -2900, y: -300, zoom: 0.5 });
			});
			await page.waitForTimeout(300);
			const holdRoll = async (materialId: string): Promise<void> => {
				const roll = page.locator(`[data-testid=roll][data-material="${materialId}"]`);
				await roll.waitFor({ state: 'attached' });
				const within = version === 'panel' ? page.getByTestId('sidebar') : page.getByTestId('roll-tray-rolls');
				for (let scrolled = 0; scrolled < 20; scrolled += 1) {
					const box = await roll.boundingBox();
					const area = await within.boundingBox();
					if (box != null && area != null && box.x >= area.x && box.x + box.width <= area.x + area.width && box.y >= area.y && box.y + box.height <= area.y + area.height) {
						break;
					}
					await hands.wheel({ x: (area?.x ?? 0) + 40, y: (area?.y ?? 0) + (area?.height ?? 0) / 2 }, 200);
				}
				await hands.press(roll);
			};
			if (version === 'tray') {
				await hands.press(page.getByRole('tab', { name: 'Catalog' }));
			}
			await addPart(hands, page, version, 'inline water filter', await stagePoint(page, 0.2, 0.25));
			await addPart(hands, page, version, 'shurflo 4008', await stagePoint(page, 0.5, 0.25));
			await addPart(hands, page, version, 'comet novo', await stagePoint(page, 0.8, 0.25));
			await addPart(hands, page, version, 'busbar 150a', await stagePoint(page, 0.2, 0.7));
			await addPart(hands, page, version, 'ATO blade fuse', await stagePoint(page, 0.5, 0.7));
			await addPart(hands, page, version, 'maxxfan', await stagePoint(page, 0.8, 0.7));
			await page.keyboard.press('Escape');
			await holdRoll('water-eu/pex-a-pipe-12');
			await hands.drag(await portOn(page, FILTER, 'out', 1).catch(() => portOn(page, FILTER, 'out')), await lastPort(page, PUMP, 'in'));
			await hands.drag(await lastPort(page, PUMP, 'out'), await lastPort(page, 'water-eu/comet-novo', 'cold-in'));
			await holdRoll('electrical-eu/battery-cable-10-awg');
			await hands.drag(await lastPort(page, BUSBAR, 't1'), await lastPort(page, 'electrical-eu/ato-blade-fuse', 'a'));
			await hands.drag(await lastPort(page, 'electrical-eu/ato-blade-fuse', 'b'), await lastPort(page, 'electrical-eu/maxxair-maxxfan', 'pos'));
			await hands.key('Escape');
			return { added: (await page.evaluate(() => Object.keys(window.__yadori.document().runs).length)) };
		}
	}
];

async function lastPort(page: Page, partId: string, portId: string): Promise<TPoint> {
	const count = await page.evaluate((part) => Object.values(window.__yadori.document().placements).filter((one) => one.partId === part).length, partId);
	return portOn(page, partId, portId, count - 1);
}

// MARK: - What's on screen

interface TCensus {
	controls: number;
	words: number;
	canvasArea: number;
	freeArea: number;
	freeShare: number;
}

/** What a person sees: controls and words that are really visible, leaving out the development switch, and the canvas clear of what floats on it */
function census(page: Page): Promise<TCensus> {
	return page.evaluate(() => {
		const isSeen = (element: Element): boolean => {
			if (element.closest('[data-testid=theme-switch], [inert], [aria-hidden=true]') != null || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
				return false;
			}
			const box = element.getBoundingClientRect();
			return box.width > 0 && box.height > 0 && box.right > 0 && box.bottom > 0 && box.left < window.innerWidth && box.top < window.innerHeight;
		};
		const controls = [...document.querySelectorAll('button, input, select, textarea, a[href], [role=tab], [role=button]')].filter(isSeen).length;
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		let words = 0;
		for (let node = walker.nextNode(); node != null; node = walker.nextNode()) {
			const parent = node.parentElement;
			if (parent != null && !['SCRIPT', 'STYLE', 'OPTION'].includes(parent.tagName) && isSeen(parent)) {
				words += (node.textContent?.match(/[\p{L}\p{N}]+/gu) ?? []).length;
			}
		}
		const stage = (document.querySelector('[data-testid=canvas]') as HTMLElement).getBoundingClientRect();
		let covered = 0;
		for (const id of ['zoom-float', 'help-button', 'roll-tray', 'next-step', 'hint', 'notice']) {
			const element = document.querySelector(`[data-testid=${id}]`);
			if (element != null && isSeen(element)) {
				const box = element.getBoundingClientRect();
				covered += box.width * box.height;
			}
		}
		const hasRulers = document.querySelector('[data-testid=ruler-top], canvas') != null;
		const rulers = hasRulers ? 18 * stage.width + 18 * (stage.height - 18) : 0;
		const area = stage.width * stage.height;
		return { controls, words, canvasArea: Math.round(area), freeArea: Math.round(area - covered - rulers), freeShare: Math.round(((area - covered - rulers) / (window.innerWidth * window.innerHeight)) * 1000) / 10 };
	});
}

async function firstConnection(page: Page, version: TVersion): Promise<void> {
	const hands = new Hands(page);
	if (version === 'tray') {
		await hands.press(page.getByRole('tab', { name: 'Catalog' }));
	}
	await addPart(hands, page, version, 'lifepo4 12.8v/100ah', await stagePoint(page, 0.22, 0.72));
}

const STAGES = ['first-open', 'first-part', 'first-connection', 'small-system', 'real-project'] as const;

async function reachStage(page: Page, version: TVersion, stage: (typeof STAGES)[number]): Promise<void> {
	if (stage === 'first-open') {
		return;
	}
	if (stage === 'real-project') {
		await page.evaluate((text) => {
			window.__yadori.load(text);
		}, readFileSync(REAL_PROJECT, 'utf8'));
		await page.waitForTimeout(300);
		await page.keyboard.press('Shift+1');
		await page.waitForTimeout(1200);
		return;
	}
	const hands = new Hands(page);
	if (stage === 'small-system') {
		await buildSmallSystem(hands, page, version, 'drag');
		await page.keyboard.press('Escape');
		await page.keyboard.press('Shift+1');
		await page.waitForTimeout(600);
		return;
	}
	await firstConnection(page, version);
	if (stage === 'first-connection') {
		await addPart(hands, page, version, 'mega fuse 150', await stagePoint(page, 0.4, 0.25));
		await hands.drag(await portOn(page, BATTERY, 'b-pos'), await portOn(page, FUSE, 'a'));
	}
	await page.waitForTimeout(350);
}

// MARK: - Tests

test.describe('two ways of adding and connecting', () => {
	test.skip(!IS_ON, 'Set YADORI_COMPARE=1 to run this');
	test.setTimeout(240_000);
	const written: Record<string, unknown> = {};

	test.beforeAll(() => {
		mkdirSync(OUT, { recursive: true });
	});
	test.afterAll(() => {
		writeFileSync(join(OUT, 'numbers.json'), JSON.stringify(written, null, 2));
	});

	test('should count the gestures of every walk-through', async ({ page }) => {
		test.setTimeout(600_000);
		await page.setViewportSize({ width: 1440, height: 900 });
		const table: Record<string, Record<string, unknown>> = {};
		for (const walk of walks) {
			table[walk.name] = {};
			for (const version of VERSIONS) {
				await open(page, version);
				const hands = new Hands(page);
				const extra = await walk.run(page, version, hands);
				(table[walk.name] as Record<string, unknown>)[version] = hands.result(extra);
				console.log(`${walk.name} [${version}] ${String(hands.total)}`);
				await page.evaluate(() => {
					window.localStorage.clear();
				});
			}
		}
		written['gestures'] = table;
		writeFileSync(join(OUT, 'gestures.json'), JSON.stringify(table, null, 2));
	});

	test('should count walk-through 1 again, by Enter and a click and not by dragging', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await open(page, 'panel');
		const hands = new Hands(page);
		await buildSmallSystem(hands, page, 'panel', 'keys');
		writeFileSync(join(OUT, 'gestures-by-keys.json'), JSON.stringify(hands.result(), null, 2));
	});

	test('should say whether the panel should stay open, on a build of 10 parts', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const queries = ['lifepo4 12.8v/100ah', 'mega fuse 150', 'battery switch 275', 'phoenix 12 800', 'smartshunt', 'busbar 150a', 'ATO blade fuse', 'maxxfan', 'smartsolar 100/30', 'orion-tr'];
		const spots = queries.map((_, index) => [0.1 + (index % 5) * 0.2, 0.2 + Math.floor(index / 5) * 0.5] as const);
		const results: Record<string, unknown> = {};

		// Closes on placing, and each part starts with `A`
		await open(page, 'panel');
		let hands = new Hands(page);
		for (const [index, query] of queries.entries()) {
			const [fx, fy] = spots[index] as readonly [number, number];
			await addPartByKeys(hands, page, query, await stagePoint(page, fx, fy));
		}
		results['closes'] = hands.result({ placed: Object.keys((await documentOf(page)).placements).length });

		// Goes on after each one, which costs what a panel that stays open would: no `A`, and one Esc at the end
		await page.evaluate(() => {
			window.localStorage.clear();
		});
		await open(page, 'panel');
		hands = new Hands(page);
		await hands.key('a');
		for (const [index, query] of queries.entries()) {
			const [fx, fy] = spots[index] as readonly [number, number];
			await addPartByKeys(hands, page, query, await stagePoint(page, fx, fy), true);
		}
		await hands.key('Escape');
		results['staysOpen'] = hands.result({ placed: Object.keys((await documentOf(page)).placements).length });

		// A real build goes back and forth: a part, a connection, a part. Staying open then costs an Esc each time.
		await page.evaluate(() => {
			window.localStorage.clear();
		});
		await open(page, 'panel');
		hands = new Hands(page);
		await addPartByKeys(hands, page, 'lifepo4 12.8v/100ah', await stagePoint(page, 0.2, 0.7));
		await addPartByKeys(hands, page, 'mega fuse 150', await stagePoint(page, 0.3, 0.2));
		await hands.drag(await portOn(page, BATTERY, 'b-pos'), await portOn(page, FUSE, 'a'));
		await addPartByKeys(hands, page, 'battery switch 275', await stagePoint(page, 0.6, 0.2));
		await hands.drag(await portOn(page, FUSE, 'b'), await portOn(page, SWITCH, 'a'));
		results['closesAlternating'] = hands.result();
		results['panelShareAt1100'] = await page.evaluate(() => 340 / (1100 - 224 - 44 - 296));
		written['staysOpen'] = results;
		writeFileSync(join(OUT, 'stays-open.json'), JSON.stringify(results, null, 2));
	});

	for (const version of VERSIONS) {
		for (const size of [{ width: 1440, height: 900 }, { width: 1100, height: 700 }]) {
			for (const scheme of ['light', 'dark'] as const) {
				test(`should record what's on screen at each stage: ${version} ${String(size.width)} ${scheme}`, async ({ page }) => {
					test.setTimeout(240_000);
					await page.setViewportSize(size);
					const found: Record<string, TCensus> = {};
					for (const stage of STAGES) {
						await page.evaluate(() => {
							window.localStorage.clear();
						}).catch(() => undefined);
						await open(page, version, scheme);
						await reachStage(page, version, stage);
						// Out of the way, as what's under the pointer has a tip that says more than what's at rest
						await page.mouse.move(size.width - 3, 40);
						await page.waitForTimeout(250);
						found[stage] = await census(page);
						await page.screenshot({ path: join(OUT, `${version}-${stage}-${String(size.width)}-${scheme}.png`) });
					}
					writeFileSync(join(OUT, `census-${version}-${String(size.width)}-${scheme}.json`), JSON.stringify(found, null, 2));
				});
			}
		}
	}

	for (const size of [{ width: 1440, height: 900 }, { width: 1100, height: 700 }]) {
		for (const scheme of ['light', 'dark'] as const) {
			test(`should capture the moments of adding and connecting: ${String(size.width)} ${scheme}`, async ({ page }) => {
				const name = (moment: string): string => join(OUT, `moment-${moment}-${String(size.width)}-${scheme}.png`);
				await page.setViewportSize(size);
				await open(page, 'panel', scheme);
				await page.keyboard.press('a');
				await page.waitForTimeout(200);
				await page.screenshot({ path: name('panel') });
				await page.getByTestId('add-search').fill('fuse');
				await page.waitForTimeout(200);
				await page.screenshot({ path: name('search') });
				await page.getByTestId('add-search').fill('lifepo4 12.8v/100ah');
				await page.keyboard.press('Enter');
				const spot = await stagePoint(page, 0.25, 0.7);
				await page.mouse.move(spot.x, spot.y, { steps: 3 });
				await page.waitForTimeout(200);
				await page.screenshot({ path: name('ghost') });
				await page.mouse.down();
				await page.mouse.up();
				await page.waitForTimeout(400);
				await page.keyboard.press('Escape');

				// Drawing, with the spool beside the pointer, then let go on empty canvas
				const from = await portOn(page, BATTERY, 'b-pos');
				await page.mouse.move(from.x, from.y);
				await page.mouse.down();
				await page.mouse.move(from.x + 160, from.y - 180, { steps: 6 });
				await page.waitForTimeout(150);
				await page.screenshot({ path: name('drawing') });
				await page.mouse.up();
				await page.waitForTimeout(200);
				await page.screenshot({ path: name('wire-panel') });
				await page.getByTestId('add-search').fill('mega fuse 150');
				await page.keyboard.press('Enter');
				await page.waitForTimeout(300);
				await page.screenshot({ path: name('chip') });
				await page.keyboard.press('m');
				await page.waitForTimeout(200);
				await page.screenshot({ path: name('chooser') });
				await page.keyboard.press('Escape');
				await page.keyboard.press('Escape');

				// One connection decided, one not, side by side
				const second = await portOn(page, BATTERY, 'b-neg');
				const box = await page.getByTestId('canvas').boundingBox();
				await page.mouse.move(second.x, second.y);
				await page.mouse.down();
				await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) * 0.7, second.y - 120, { steps: 5 });
				await page.mouse.up();
				await page.getByTestId('add-search').fill('smartshunt');
				await page.keyboard.press('Enter');
				await page.waitForTimeout(150);
				await page.keyboard.press('m');
				await page.keyboard.type('H07V-K 25');
				await page.keyboard.press('Enter');
				await page.keyboard.press('Escape');
				await page.mouse.move(size.width - 3, 40);
				await page.waitForTimeout(300);
				await page.screenshot({ path: name('undecided-beside-decided') });
				await page.keyboard.press('c');
				await page.waitForTimeout(300);
				await page.screenshot({ path: name('checks-undecided') });
				await page.keyboard.press('Escape');
				await page.getByTestId('parts-list-tab').click();
				await page.waitForTimeout(300);
				await page.screenshot({ path: name('parts-list-undecided') });
				await page.getByRole('tab').nth(1).click();

				// A roll held from the sidebar, then two connections selected with one material row
				await page.locator(`[data-testid=roll][data-material="${CABLE}"]`).click();
				const held = await stagePoint(page, 0.6, 0.3);
				await page.mouse.move(held.x, held.y);
				await page.waitForTimeout(200);
				await page.screenshot({ path: name('roll-held') });
				await page.keyboard.press('Escape');
				await page.evaluate(() => {
					const cx = window.__yadoriCanvas;
					cx.select(Object.keys(window.__yadori.document().runs).map((id) => ({ kind: 'run' as const, id })));
				});
				await page.waitForTimeout(250);
				await page.screenshot({ path: name('many-wires') });
			});
		}
	}

	for (const version of VERSIONS) {
		test(`should measure speed on the real project: ${version}`, async ({ page }) => {
			await page.setViewportSize({ width: 1440, height: 900 });
			await open(page, version);
			await reachStage(page, version, 'real-project');
			const measure = (zoom: number, kind: 'pan' | 'zoom'): Promise<TFrameStats> =>
				page.evaluate(
					async ({ source, wanted, motion }) => {
						const run = new Function(`return (${source})`)() as (duration: number, step: (frame: number) => void) => Promise<TFrameStats>;
						const cx = window.__yadoriCanvas;
						cx.setCamera({ x: 40, y: 40, zoom: wanted });
						await new Promise((resolve) => setTimeout(resolve, 600));
						const { width, height } = cx.$viewport.value;
						return run(3000, (frame) => {
							if (motion === 'pan') {
								const direction = Math.floor(frame / 60) % 2 === 0 ? 1 : -1;
								cx.panBy(-6 * direction, -3 * direction);
							} else {
								const direction = Math.floor(frame / 40) % 2 === 0 ? 1 : -1;
								cx.zoomAt({ x: width / 2, y: height / 2 }, direction > 0 ? 1.012 : 1 / 1.012);
							}
						});
					},
					{ source: measureFrames.toString(), wanted: zoom, motion: kind }
				);
			const stats: Record<string, TFrameStats> = {
				'pan at fit (0.15)': await measure(0.15, 'pan'),
				'pan at 0.5': await measure(0.5, 'pan'),
				'zoom around 0.3': await measure(0.3, 'zoom')
			};
			// A wire being drawn across the board with real pointer events, the gesture this all changes
			await page.evaluate(() => {
				window.__yadoriCanvas.setCamera({ x: 40, y: 40, zoom: 0.3 });
			});
			await page.waitForTimeout(500);
			const start = await page.evaluate(() => {
				const cx = window.__yadoriCanvas;
				const project = window.__yadori.document();
				const placed = Object.values(project.placements).find((one) => (project.parts[one.partId]?.definition.ports?.length ?? 0) > 0 && one.x * 0.3 + 40 < 600 && one.y * 0.3 + 40 < 500 && one.x > 0);
				const port = placed != null ? project.parts[placed.partId]?.definition.ports?.[0] : null;
				const box = (document.querySelector('[data-testid=canvas]') as HTMLElement).getBoundingClientRect();
				const camera = cx.$camera.value;
				return { x: box.x + camera.x + ((placed?.x ?? 0) + (port?.x ?? 0)) * camera.zoom, y: box.y + camera.y + ((placed?.y ?? 0) + (port?.y ?? 0)) * camera.zoom };
			});
			await page.mouse.move(start.x, start.y);
			await page.mouse.down();
			const recording = page.evaluate(`(${measureFrames.toString()})(2000, () => {})`) as Promise<TFrameStats>;
			for (let step = 0; step < 90; step += 1) {
				await page.mouse.move(start.x + step * 3, start.y + step);
				await page.waitForTimeout(8);
			}
			stats['drawing a wire at 0.3'] = await recording;
			await page.keyboard.press('Escape');
			await page.mouse.up();
			await page.keyboard.press('Escape');
			writeFileSync(join(OUT, `speed-${version}.json`), JSON.stringify(stats, null, 2));
		});
	}
});
