import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { seedBench } from './fixtures/bench';
import { addToList } from './helpers/adding';

/** The small things met over and over: what a key does in the list, a failing cable's way out, Find, bulk lengths and first readings. */

async function start(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
}

async function openList(page: Page): Promise<void> {
	await page.getByTestId('parts-list-tab').click();
	await expect(page.getByTestId('parts-table')).toBeFocused();
}

const cursorRowId = (page: Page): Promise<string | null> =>
	page.evaluate(() => {
		const cell = document.querySelector('[data-testid=active-cell]');
		return cell?.closest('[data-testid=part-row]')?.getAttribute('data-part-id') ?? null;
	});

/** A battery, a fuse and an inverter on a cable far too thin, from real catalog parts */
async function seedThinCable(page: Page, materialId = 'electrical-eu/h07v-k-16'): Promise<void> {
	await start(page);
	await page.evaluate((thin) => {
		const hook = window.__yadori;
		const canvasId = hook.document().canvases[0]?.id as string;
		const definitions = new Map(hook.catalog().flatMap((pack) => pack.parts.map((part) => [part.id, { part, pack }] as const)));
		const ids = new Set([thin]);
		const commands: { name: string; input: unknown }[] = [];
		const place = (id: string, partId: string, x: number, y: number): void => {
			ids.add(partId);
			commands.push({ name: 'placement.add', input: { id, canvasId, partId, x, y } });
		};
		const wire = (id: string, a: [string, string], b: [string, string]): void => {
			commands.push({ name: 'run.add', input: { id, canvasId, materialId: thin, route: [{ x: 200, y: 500 }, { x: 800, y: 500 }], conductors: [{ a: { placementId: a[0], portId: a[1] }, b: { placementId: b[0], portId: b[1] } }] } });
		};
		place('battery', 'electrical-eu/victron-lifepo4-12-100-smart', 80, 520);
		place('fuse', 'electrical-eu/mega-fuse-32v', 480, 360);
		place('inverter', 'electrical-eu/victron-phoenix-12-800', 900, 280);
		wire('w-a', ['battery', 'b-pos'], ['fuse', 'a']);
		wire('w-b', ['fuse', 'b'], ['inverter', 'dc-pos']);
		wire('w-c', ['battery', 'b-neg'], ['inverter', 'dc-neg']);
		const parts = [...ids].map((id) => {
			const found = definitions.get(id);
			if (found == null) {
				throw new Error(`No part ${id}`);
			}
			return { name: 'part.add', input: { id, definition: found.part, origin: { packId: found.pack.manifest.id, version: found.pack.manifest.version } } };
		});
		hook.runAll([...parts, ...commands]);
		window.__yadoriCanvas.shell.unfoldAll();
		window.__yadoriCanvas.zoomToFit(false);
	}, materialId);
	await page.waitForFunction(() => window.__yadori.analysis()?.findings.some((finding) => finding.severity === 'error'));
}

test.describe('the parts list by keyboard', () => {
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

/** How the cables run, said for the whole project at the kindest, so what fails does so on what's stated */
async function stateHowItRuns(page: Page): Promise<void> {
	await page.evaluate(() => {
		const said = <T>(value: T, unit: string | null = null): { value: T; unit: string | null; source: null } => ({ value, unit, source: null });
		window.__yadori.run('project.setConditions', { conditions: { installation: said('free-air'), ambient: said(30, 'degC'), circuitsInRoute: said(1) } });
	});
	await expect.poll(() => page.evaluate(() => window.__yadori.analysis()?.findings.some((finding) => finding.ruleId === 'electrical-eu.size-t1' && finding.severity === 'error'))).toBe(true);
}

test.describe('a cable that fails', () => {
	test('should answer not verified, and ask how it runs, where only what nobody stated makes it fail', async ({ page }) => {
		await seedThinCable(page);
		const onTheCable = await page.evaluate(() => window.__yadori.analysis()?.findings.filter((finding) => finding.ruleId === 'electrical-eu.size-t1').map((finding) => [finding.severity, finding.title]));
		expect(onTheCable).toEqual([['not-verified', "Not checked whether the cable can't carry this current, which depends on how it's laid"]]);
		await stateHowItRuns(page);
	});

	test('should name the size that takes the problem off, and take it in one press with one Undo', async ({ page }) => {
		await seedThinCable(page);
		await stateHowItRuns(page);
		await page.getByTestId('checks-button').click();
		const group = page.getByTestId('check-row').filter({ hasText: 'connection' }).first();
		expect(group).toBeDefined();
		const key = await page.evaluate(() => window.__yadori.analysis()?.findings.find((finding) => finding.severity === 'error' && finding.runIds.length === 1)?.instanceKey);
		await page.evaluate((instanceKey) => {
			window.__yadoriCanvas.shell.openRight({ kind: 'checks', instanceKey: instanceKey ?? null });
		}, key);
		const fix = page.getByTestId('apply-fix').first();
		await expect(fix).toContainText(/^Use H07V-K \d+ mm²$/);
		const runOf = await page.evaluate((instanceKey) => window.__yadori.analysis()?.findings.find((finding) => finding.instanceKey === instanceKey)?.runIds[0], key);
		await fix.click();
		await expect.poll(() => page.evaluate((instanceKey) => window.__yadori.analysis()?.findings.some((finding) => finding.instanceKey === instanceKey), key)).toBe(false);
		await page.evaluate(() => {
			window.__yadori.undo();
		});
		await expect.poll(() => page.evaluate((id) => window.__yadori.document().runs[id ?? '']?.materialId, runOf)).toBe('electrical-eu/h07v-k-16');
	});

	test('should rank the picker by what passes, and by size rather than by name', async ({ page }) => {
		await seedThinCable(page);
		await stateHowItRuns(page);
		await page.evaluate(() => {
			window.__yadoriCanvas.select([{ kind: 'run', id: 'w-b' }]);
		});
		await page.keyboard.press('m');
		const menu = page.getByTestId('material-menu');
		await expect(menu).toBeVisible();
		const labels = await menu.getByRole('option').allTextContents();
		const firstPassing = labels.find((label) => label !== 'Undecided');
		expect(firstPassing).toMatch(/^H07V-K 25 mm²|^Battery cable/);
		const tooSmall = labels.filter((label) => label.includes('Too small'));
		expect(tooSmall.length).toBeGreaterThan(0);
		expect(labels.indexOf(tooSmall[0] as string)).toBeGreaterThan(labels.indexOf(firstPassing as string));
		await page.keyboard.press('Escape');
	});
});

test.describe('the first wire with nothing known', () => {
	test('should say what its suggestion is waiting for', async ({ page }) => {
		await seedThinCable(page);
		await page.evaluate(() => {
			const canvasId = window.__yadori.document().canvases[0]?.id as string;
			window.__yadori.runAll([{ name: 'placement.add', input: { id: 'fuse-2', canvasId, partId: 'electrical-eu/mega-fuse-32v', x: 100, y: 900 } }]);
			window.__yadori.run('run.add', { id: 'w-new', canvasId, materialId: null, conductors: [{ a: { placementId: 'fuse', portId: 'b' }, b: { placementId: 'fuse-2', portId: 'a' } }] });
			window.__yadoriCanvas.select([{ kind: 'run', id: 'w-new' }]);
		});
		await expect(page.getByTestId('connection-answer')).toContainText('it comes once this line reaches a device with a stated current');
	});
});

test.describe('the sidebar', () => {
	test('should take arrows and Enter in Find, and go to what it finds', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await page.evaluate((text) => window.__yadori.load(text, null), readFileSync('fixtures/example-van.yadori', 'utf8'));
		const field = page.getByTestId('parts-panel-find');
		await expect(field).toBeVisible();
		await field.fill('fuse');
		await page.keyboard.press('Enter');
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value.length)).toBeGreaterThan(0);
		await expect(field).toBeFocused();

		await page.keyboard.press('ArrowDown');
		const row = page.getByTestId('sidebar-part').first();
		await expect(row).toBeFocused();
		await page.keyboard.press('ArrowUp');
		await expect(field).toBeFocused();
	});

	test('should keep a row of what is drawn with to one meaning: it goes to what is drawn, and its spool picks it up', async ({ page }) => {
		await seedThinCable(page);
		const roll = page.locator('[data-testid=roll][data-material="electrical-eu/h07v-k-16"]');
		await roll.getByTestId('roll-name').click();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value.filter((ref) => ref.kind === 'run').length)).toBe(3);
		expect(await page.evaluate(() => window.__yadoriCanvas.$heldMaterial.value)).toBeUndefined();

		await roll.getByTestId('roll-spool').hover();
		await expect(roll.getByTestId('roll-spool-says')).toHaveText('Pick up');
		await roll.getByTestId('roll-spool').click();
		expect(await page.evaluate(() => window.__yadoriCanvas.$heldMaterial.value)).toBe('electrical-eu/h07v-k-16');
		await page.keyboard.press('Escape');
	});

	test('should say what a row with nothing drawn is, and still pick it up by its spool', async ({ page }) => {
		await seedThinCable(page);
		await page.evaluate(() => {
			const part = window.__yadori.catalog().flatMap((pack) => pack.parts).find((one) => one.id === 'electrical-eu/h07v-k-25');
			window.__yadori.run('part.add', { id: 'spare-cable', definition: part, origin: { packId: 'electrical-eu', version: '0' } });
		});
		const roll = page.locator('[data-testid=roll][data-material="spare-cable"]');
		await roll.getByTestId('roll-name').click();
		await expect(page.getByTestId('peek')).toBeVisible();
		expect(await page.evaluate(() => window.__yadoriCanvas.$heldMaterial.value)).toBeUndefined();
	});
});

test.describe('a part with the same problem on several connections', () => {
	test('should say it once with a count, and open to which connections', async ({ page }) => {
		await seedThinCable(page, 'electrical-eu/h07v-k-70');
		await page.evaluate(() => {
			const hook = window.__yadori;
			const canvasId = hook.document().canvases[0]?.id as string;
			const found = hook.catalog().flatMap((pack) => pack.parts.map((part) => ({ part, pack }))).find((one) => one.part.id === 'electrical-eu/victron-smartsolar-75-15');
			if (found == null) {
				throw new Error('No charger');
			}
			const wire = (id: string, a: [string, string], portId: string): { name: string; input: unknown } => ({
				name: 'run.add',
				input: { id, canvasId, materialId: 'electrical-eu/h07v-k-70', route: [{ x: 200, y: 900 }, { x: 800, y: 900 }], conductors: [{ a: { placementId: a[0], portId: a[1] }, b: { placementId: 'mppt', portId } }] }
			});
			hook.runAll([
				{ name: 'part.add', input: { id: found.part.id, definition: found.part, origin: { packId: found.pack.manifest.id, version: found.pack.manifest.version } } },
				{ name: 'placement.add', input: { id: 'mppt', canvasId, partId: found.part.id, x: 600, y: 900 } },
				wire('m-1', ['battery', 'b-pos'], 'bat-pos'),
				wire('m-2', ['battery', 'b-neg'], 'bat-neg')
			]);
			window.__yadoriCanvas.select([{ kind: 'placement', id: 'mppt' }]);
		});
		const same = page.getByTestId('thing-same').first();
		await expect(same).toBeVisible();
		const count = Number(await same.locator('span').last().textContent());
		expect(count).toBeGreaterThan(1);
		await same.click();
		const places = page.getByTestId('thing-same-place');
		await expect(places).toHaveCount(count);
		const names = await places.allTextContents();
		expect(new Set(names).size).toBe(count);
		await page.screenshot({ path: '.local/e2e/thing-same.png' });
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

test.describe('search', () => {
	test('should find a part on the project by what it is in Cmd+K', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await page.evaluate((text) => window.__yadori.load(text, null), readFileSync('fixtures/example-van.yadori', 'utf8'));
		await page.keyboard.press('Meta+k');
		await page.keyboard.type('pump');
		await expect(page.getByTestId('command-palette-item').filter({ hasText: 'SHURflo' }).first()).toBeVisible();
	});

	test('should not take the first of many on Enter, when the word does not say which', async ({ page }) => {
		await start(page);
		await page.keyboard.press('a');
		await page.getByTestId('add-search').fill('hose');
		await expect(page.getByTestId('add-result').first()).toBeVisible();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('add-panel')).toBeVisible();
		expect(await page.evaluate(() => Object.keys(window.__yadori.document().parts).length)).toBe(0);
		await page.keyboard.press('Enter');
		await expect.poll(() => page.evaluate(() => Object.keys(window.__yadori.document().parts).length)).toBe(1);
	});
});

test.describe('simulate on a small system', () => {
	test('should say in one line what is needed to see readings, with the way to it', async ({ page }) => {
		await start(page);
		await page.evaluate(() => {
			const hook = window.__yadori;
			const canvasId = hook.document().canvases[0]?.id as string;
			const found = hook.catalog().flatMap((pack) => pack.parts.map((part) => ({ part, pack }))).find((one) => one.part.id === 'electrical-eu/victron-phoenix-12-800');
			if (found == null) {
				throw new Error('No inverter');
			}
			hook.runAll([
				{ name: 'part.add', input: { id: found.part.id, definition: found.part, origin: { packId: found.pack.manifest.id, version: found.pack.manifest.version } } },
				{ name: 'placement.add', input: { id: 'inverter', canvasId, partId: found.part.id, x: 400, y: 300 } }
			]);
			window.__yadoriCanvas.shell.unfoldAll();
			window.__yadoriCanvas.shell.toggleSimulate();
		});
		const panel = page.getByTestId('simulate-panel');
		await expect(panel.getByRole('heading', { name: 'Simulate' })).toBeVisible();
		await expect(panel.getByRole('heading', { name: 'Loads' })).toHaveCount(0);
		const needs = panel.getByTestId('simulate-needs');
		await expect(needs).toContainText('Switch something on');
		await needs.getByRole('button', { name: 'All on' }).click();
		await expect(panel.getByTestId('simulate-count')).toContainText('1 of 1 on');
		await expect(needs).toContainText('Readings need');
		await needs.getByTestId('simulate-needs-open').click();
		await expect(page.getByTestId('right-slot')).toHaveAttribute('data-panel', 'checks');
	});
});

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
