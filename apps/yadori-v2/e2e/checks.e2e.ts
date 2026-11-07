import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { searchToAdd } from './helpers/adding';
import { openCrossedFeed } from './helpers/crossed-feed';
import { openManyFindings } from './helpers/many-findings';
import { canvasOn } from './helpers/seed';
import { seedThinCable } from './helpers/thin-cable';

/** Checks on the canvas and in the list: marks, folding, what a size rests on, and the presses that settle a problem */

async function atZoom(page: Page, zoom: number): Promise<void> {
	await page.evaluate((value) => {
		window.__yadoriCanvas.setCamera({ x: 30, y: 30, zoom: value });
	}, zoom);
	await page.waitForTimeout(250);
}

async function start(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
}

/** How the cables run, said for the whole project at the kindest, so what fails does so on what's stated */
async function stateHowItRuns(page: Page): Promise<void> {
	await page.evaluate(() => {
		const said = <T>(value: T, unit: string | null = null): { value: T; unit: string | null; source: null } => ({ value, unit, source: null });
		window.__yadori.run('project.setConditions', { conditions: { installation: said('free-air'), ambient: said(30, 'degC'), circuitsInRoute: said(1) } });
	});
	await expect.poll(() => page.evaluate(() => window.__yadori.analysis()?.findings.some((finding) => finding.ruleId === 'electrical-eu.size-t1' && finding.severity === 'error'))).toBe(true);
}

async function openExample(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
	await page.evaluate((text) => window.__yadori.load(text, null), readFileSync('fixtures/example-van.yadori', 'utf8'));
	await page.waitForFunction(() => (window.__yadori.analysis()?.findings.length ?? 0) > 0);
}

const BATTERY = 'electrical-eu/victron-lifepo4-12-100-smart';

const FUSE = 'electrical-eu/mega-fuse-150a';

const SWITCH = 'electrical-eu/master-switch-300a';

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

const selection = (page: Page): Promise<{ kind: string; id: string }[]> => page.evaluate(() => window.__yadoriCanvas.$selection.value);

test.describe('marks of checks on the canvas', () => {
	test('should stay small at rest and keep to the edge of a drawing, at every zoom', async ({ page }) => {
		await openManyFindings(page);
		for (const zoom of [0.25, 0.5, 1]) {
			await atZoom(page, zoom);
			await expect(page.getByTestId('check-pin-words')).toHaveCount(0);
			const overlaps = await page.evaluate(() => {
				const stage = document.querySelector('[data-testid=canvas]')?.getBoundingClientRect();
				const camera = window.__yadoriCanvas.$camera.value;
				const scene = window.__yadoriCanvas.$scene.value;
				const parts = (scene?.placements ?? []).map((item) => ({
					left: (stage?.x ?? 0) + camera.x + item.placement.x * camera.zoom,
					top: (stage?.y ?? 0) + camera.y + item.placement.y * camera.zoom,
					right: (stage?.x ?? 0) + camera.x + (item.placement.x + item.shape.width) * camera.zoom,
					bottom: (stage?.y ?? 0) + camera.y + (item.placement.y + item.shape.height) * camera.zoom
				}));
				return [...document.querySelectorAll('[data-testid=check-pin] > span > span')].filter((mark) => {
					const box = mark.getBoundingClientRect();
					const x = (box.left + box.right) / 2;
					const y = (box.top + box.bottom) / 2;
					// A part's mark stands on its edge, so it's that part's. It never lies over the middle of a drawing.
					return parts.some((part) => x > part.left + 8 && x < part.right - 8 && y > part.top + 8 && y < part.bottom - 8);
				}).length;
			});
			expect(overlaps).toBe(0);
		}
	});

	test('should show a problem at rest and keep a question for when someone asks what is waiting', async ({ page }) => {
		await openManyFindings(page);
		await atZoom(page, 0.5);
		await expect(page.locator('[data-testid=check-pin][data-severity=error]').first()).toBeVisible();
		await expect(page.locator('[data-testid=check-pin][data-severity=not-verified]')).toHaveCount(0);

		await page.getByTestId('checks-button').click();
		await expect(page.locator('[data-testid=check-pin][data-severity=not-verified]')).toHaveCount(0);
		await page.getByTestId('checks-rest').click();
		await expect(page.locator('[data-testid=check-pin][data-severity=not-verified]').first()).toBeVisible();
	});

	test('should say its words on hover, and open the check on a press', async ({ page }) => {
		await openManyFindings(page);
		await atZoom(page, 0.5);
		const pin = page.locator('[data-testid=check-pin][data-severity=error]').first();
		await pin.hover();
		await expect(page.getByTestId('check-pin-words')).toHaveCount(1);
		await pin.click();
		await expect(page.getByTestId('checks-panel')).toBeVisible();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value.length)).toBe(1);
	});

	test('should keep its words inside the canvas, whichever side of the mark that takes', async ({ page }) => {
		await openManyFindings(page);
		await atZoom(page, 0.5);
		const pin = page.locator('[data-testid=check-pin][data-severity=error]').first();
		const spot = await pin.boundingBox();
		const stage = await page.getByTestId('canvas').boundingBox();
		await page.evaluate((by) => {
			const cx = window.__yadoriCanvas;
			cx.panBy(by, 0);
		}, (stage?.x ?? 0) + (stage?.width ?? 0) - 40 - (spot?.x ?? 0));
		await page.waitForTimeout(250);
		await pin.hover();
		const words = await page.getByTestId('check-pin-words').boundingBox();
		expect((words?.x ?? 0) + (words?.width ?? 0)).toBeLessThanOrEqual((stage?.x ?? 0) + (stage?.width ?? 0));
		expect(words?.width).toBeLessThanOrEqual(288);
	});

	test('should leave what could not run to the panel when its part is selected', async ({ page }) => {
		await openManyFindings(page);
		await atZoom(page, 0.5);
		await page.getByTestId('checks-button').click();
		await page.getByTestId('checks-rest').click();
		const question = page.locator('[data-testid=check-pin][data-severity=not-verified]').first();
		await expect(question).toBeVisible();
		await expect(page.getByTestId('check-pin-words')).toHaveCount(0);
	});

	test('should collapse as the view zooms out, and a press on a collapsed mark zooms in', async ({ page }) => {
		await openManyFindings(page);
		await atZoom(page, 0.5);
		const marksAtHalf = await page.getByTestId('check-pin').count();
		await atZoom(page, 0.06);
		const cluster = page.getByTestId('check-pin-cluster').first();
		await expect(cluster).toBeVisible();
		expect(await page.getByTestId('check-pin').count()).toBeLessThan(marksAtHalf);
		await cluster.click();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$camera.value.zoom)).toBeGreaterThan(0.1);
	});
});

test.describe('the checks list', () => {
	test('should gather one rule under one row with a count, opening to the places', async ({ page }) => {
		await openManyFindings(page);
		await page.getByTestId('checks-button').click();
		const errors = page.getByTestId('group-error');
		const row = errors.getByTestId('check-group-row').filter({ hasText: "The cable can't carry this current" });
		await expect(row).toHaveCount(1);
		await expect(row).toContainText('8');
		// The one other error here: the battery's BMS. The inverter's free earth is only not connected, with no mains drawn on it yet.
		await expect(errors.getByTestId('check-row')).toHaveCount(1);
		await row.click();
		await expect(errors.getByTestId('check-places').getByTestId('check-row')).toHaveCount(8);
		await errors.getByTestId('check-places').getByTestId('check-row').first().locator('button').first().click();
		await errors.getByTestId('check-detail').getByTestId('show-working').click();
		await expect(errors.getByTestId('check-detail')).toContainText('carries');
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value.length)).toBe(1);
	});

	test('should say what stops the checks once, and keep every check reachable', async ({ page }) => {
		await openManyFindings(page);
		await page.getByTestId('checks-button').click();
		await page.getByTestId('checks-rest').click();
		const section = page.getByTestId('group-not-verified');
		await expect(section.getByTestId('not-verified-note')).toBeVisible();
		await expect(section).not.toContainText('Not checked whether');

		const count = await page.evaluate(() => window.__yadori.analysis()?.findings.filter((finding) => finding.severity === 'not-verified').length ?? 0);
		// What comes from a data sheet is folded under one row, a press away
		await section.getByTestId('from-the-sheets').click();
		const questions = section.getByTestId('question-row');
		expect(await questions.count()).toBeLessThan(count / 2);
		for (let index = 0; index < (await questions.count()); index++) {
			await questions.nth(index).click();
		}
		await expect(section.getByTestId('check-row')).toHaveCount(count);
	});

	test('should fold rules that describe one problem, with the others under it', async ({ page }) => {
		await openManyFindings(page);
		// With a known length and stated conditions, a long thin cable breaks its target and its limit together
		await page.evaluate(() => {
			const hook = window.__yadori;
			hook.runAll([
				{ name: 'project.setConditions', input: { conditions: { installation: { value: 'free-air', unit: null, source: null }, ambient: { value: 30, unit: 'degC', source: null }, circuitsInRoute: { value: 1, unit: null, source: null } } } },
				{ name: 'run.setMaterial', input: { id: 'w-pump-pos', materialId: 'electrical-eu/h07v-k-25' } },
				{ name: 'run.setMaterial', input: { id: 'w-fuse-1', materialId: 'electrical-eu/h07v-k-25' } },
				{ name: 'run.confirmLength', input: { id: 'w-pump-pos', metres: 300 } }
			]);
		});
		const has = await page.evaluate(() => {
			const rules = window.__yadori.analysis()?.findings.filter((finding) => finding.runIds.includes('w-pump-pos') && finding.guideId === 'voltage-drop' && finding.severity !== 'not-verified').map((finding) => finding.ruleId);
			return rules ?? [];
		});
		expect(has.length).toBeGreaterThan(1);
		await page.getByTestId('checks-button').click();
		const groups = page.getByTestId('checks-panel');
		await expect(groups).toContainText('The voltage drop is above its limit');
		await expect(groups).not.toContainText('The voltage drop is above its target');
		await page.evaluate(() => {
			const finding = window.__yadori.analysis()?.findings.find((one) => one.ruleId.endsWith('size-t2-h') && one.runIds.includes('w-pump-pos'));
			if (finding != null) {
				window.__yadoriCanvas.focusFinding(finding);
			}
		});
		await groups.getByTestId('check-detail').getByTestId('show-working').click();
		await expect(groups.getByTestId('check-also').getByTestId('check-also-row')).toHaveCount(has.length - 1);
	});

	test('should answer a question in place, with one press, and undo it', async ({ page }) => {
		await openManyFindings(page);
		await page.getByTestId('checks-button').click();
		await page.getByTestId('checks-rest').click();
		const before = await page.evaluate(() => window.__yadori.analysis()?.findings.filter((finding) => finding.severity === 'not-verified').length ?? 0);
		const conditions = page.getByTestId('question-conditions');
		await conditions.locator('[data-condition=installation]').click();
		await page.getByTestId('condition-menu').getByRole('button', { name: 'On a surface' }).click();
		await conditions.locator('[data-condition=ambient]').click();
		await page.getByTestId('condition-menu').getByRole('button', { name: '30 °C' }).click();
		await conditions.locator('[data-condition=isSheathed]').click();
		await page.getByTestId('condition-menu').getByRole('button', { name: 'Yes' }).click();
		await expect.poll(() => page.evaluate(() => window.__yadori.analysis()?.findings.filter((finding) => finding.severity === 'not-verified').length ?? 0)).toBeLessThan(before);
		expect(await page.evaluate(() => window.__yadori.document().conditions?.['installation']?.value)).toBe('on-surface');

		// With nothing waiting on them, conditions stay findable at the foot
		await expect(conditions).toHaveCount(0);
		await page.getByTestId('conditions-foot').locator('[data-condition=circuitsInRoute]').click();
		await page.getByTestId('condition-menu').getByRole('button', { name: 'On its own' }).click();
		expect(await page.evaluate(() => window.__yadori.document().conditions?.['circuitsInRoute']?.value)).toBe(1);
		await page.evaluate(() => {
			window.__yadori.undo();
			window.__yadori.undo();
			window.__yadori.undo();
			window.__yadori.undo();
		});
		expect(await page.evaluate(() => window.__yadori.document().conditions?.['installation'])).toBeUndefined();
	});

	test('should confirm a length from the list', async ({ page }) => {
		await openManyFindings(page);
		await page.getByTestId('checks-button').click();
		await page.getByTestId('checks-rest').click();
		await page.locator('[data-question=length] [data-testid=question-row]').click();
		const place = page.getByTestId('length-place').first();
		await place.getByTestId('length-place-input').fill('3');
		await place.getByTestId('length-place-confirm').click();
		await expect.poll(() => page.evaluate(() => Object.values(window.__yadori.document().runs).filter((run) => run.length.status === 'confirmed').length)).toBe(1);
	});
});

test.describe('a fault that others follow from', () => {
	test('should come first with the rest folded under it and reachable, and its mark should stand out', async ({ page }) => {
		await openCrossedFeed(page);
		await page.getByTestId('checks-button').click();
		const errors = page.getByTestId('group-error');

		// Where to start is the first row of its severity, with the parts past it folded under it
		await expect(errors.locator('[data-testid=check-row], [data-testid=check-group-row]').first()).toHaveAttribute('data-instance-key', /origin:crossed-/);
		const follows = errors.getByTestId('check-follows-row');
		await expect(follows).toHaveText('3 more follow from this');
		await expect(errors.getByTestId('check-follows')).toHaveCount(0);

		// Marks on the canvas: same severity, and quieter than the fault's own
		const opacities = await page.evaluate(() => {
			const opacityOf = (pin: Element): number => Number(getComputedStyle(pin.querySelector('span > span') as Element).opacity);
			const pins = [...document.querySelectorAll('[data-testid=check-pin][data-severity=error]')];
			return { quiet: pins.filter((pin) => pin.hasAttribute('data-consequence')).map(opacityOf), full: pins.filter((pin) => !pin.hasAttribute('data-consequence')).map(opacityOf) };
		});
		expect(opacities.quiet.length).toBeGreaterThan(0);
		expect(opacities.full.length).toBeGreaterThan(0);
		expect(Math.max(...opacities.quiet)).toBeLessThan(Math.min(...opacities.full));

		// They stay checks of their own, at their own severity
		await follows.click();
		const rows = errors.getByTestId('check-follows').getByTestId('check-row');
		await expect(rows).toHaveCount(3);
		await rows.first().locator('button').first().click();
		await errors.getByTestId('check-follows').getByTestId('check-detail').getByTestId('show-working').click();
		await expect(errors.getByTestId('check-follows').getByTestId('check-detail')).toContainText('the wrong way round');
		const errorCount = await page.evaluate(() => window.__yadori.analysis()?.findings.filter((finding) => finding.severity === 'error' && !finding.isDismissed).length);
		await expect(page.getByTestId('chip-error')).toContainText(String(errorCount));

		// Filtered to one severity, or with the fault dismissed, each stands on its own
		await page.getByTestId('chip-error').click();
		await expect(errors.getByTestId('check-follows-row')).toHaveCount(0);
		await page.getByTestId('chip-error').click();
		await errors.getByTestId('check-origin').getByTestId('check-row').first().locator('button').first().click();
		await errors.getByTestId('check-origin').getByTestId('check-detail').getByTestId('dismiss').click();
		await expect(errors.getByTestId('check-origin')).toHaveCount(0);
		await expect(page.locator('[data-testid=check-pin][data-consequence]')).toHaveCount(0);
	});
});

test.describe('conditions on a connection', () => {
	test('should say what a size rests on, and state it right there for the whole project', async ({ page }) => {
		await openManyFindings(page);
		await page.evaluate(() => {
			window.__yadori.run('run.setMaterial', { id: 'w-inv-pos', materialId: null });
			window.__yadoriCanvas.focusItems([{ kind: 'run', id: 'w-inv-pos' }]);
		});
		const panel = page.getByTestId('selection-panel');
		await expect(panel.getByTestId('connection-answer')).toContainText('No size fits');
		const assumed = panel.getByTestId('assumed-conditions');
		await expect(assumed).toContainText('worst case');
		await assumed.locator('[data-condition=installation]').click();
		await page.getByTestId('condition-menu').getByRole('button', { name: 'In free air' }).click();
		expect(await page.evaluate(() => window.__yadori.document().conditions?.['installation']?.value)).toBe('free-air');
		await expect(assumed.locator('[data-condition=installation]')).toHaveCount(0);
		await panel.getByTestId('conditions-toggle').click();
		await expect(panel.getByTestId('connection-conditions')).toContainText('project');
	});

	test('should let one connection differ from the project', async ({ page }) => {
		await openManyFindings(page);
		await page.evaluate(() => {
			window.__yadori.run('project.setConditions', { conditions: { ambient: { value: 30, unit: 'degC', source: null } } });
			window.__yadoriCanvas.focusItems([{ kind: 'run', id: 'w-inv-pos' }]);
		});
		const panel = page.getByTestId('selection-panel');
		await panel.getByTestId('conditions-toggle').click();
		await panel.getByTestId('connection-conditions').locator('[data-condition=ambient]').click();
		await page.getByTestId('condition-menu').getByRole('button', { name: '60 °C' }).click();
		expect(await page.evaluate(() => window.__yadori.document().runs['w-inv-pos']?.conditions?.['ambient']?.value)).toBe(60);
		expect(await page.evaluate(() => window.__yadori.document().conditions?.['ambient']?.value)).toBe(30);
	});
});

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

test.describe('one press on a check', () => {
	test('should put the fuse a battery lacks on its positive, with Undo', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		const ruleId = await page.evaluate(() => {
			const hook = window.__yadori;
			const canvasId = hook.document().canvases[0]?.id as string;
			const definitions = new Map(hook.catalog().flatMap((pack) => pack.parts.map((part) => [part.id, { part, pack }] as const)));
			const add = (id: string): { name: string; input: unknown } => {
				const found = definitions.get(id);
				return { name: 'part.add', input: { id, definition: found?.part, origin: { packId: found?.pack.manifest.id, version: found?.pack.manifest.version } } };
			};
			const BATTERY = 'electrical-eu/liontron-lx-150';
			const FAN = 'electrical-eu/maxxair-maxxfan';
			const CABLE = 'electrical-eu/h07v-k-2-5';
			hook.runAll([
				add(BATTERY),
				add(FAN),
				add(CABLE),
				{ name: 'placement.add', input: { id: 'battery', canvasId, partId: BATTERY, x: 0, y: 0 } },
				{ name: 'placement.add', input: { id: 'fan', canvasId, partId: FAN, x: 1200, y: 0 } },
				{ name: 'run.add', input: { id: 'feed', canvasId, materialId: CABLE, route: [{ x: 300, y: 50 }, { x: 1200, y: 50 }], conductors: [{ a: { placementId: 'battery', portId: 'b-pos' }, b: { placementId: 'fan', portId: 'pos' } }] } },
				{ name: 'run.add', input: { id: 'back', canvasId, materialId: CABLE, route: [{ x: 300, y: 150 }, { x: 1200, y: 150 }], conductors: [{ a: { placementId: 'fan', portId: 'neg' }, b: { placementId: 'battery', portId: 'b-neg' } }] } }
			]);
			window.__yadoriCanvas.zoomToFit(false);
			return 'electrical-eu.elec-fuse-04';
		});
		await page.waitForFunction((id) => window.__yadori.analysis()?.findings.some((finding) => finding.ruleId === id && (finding.fix != null || (finding.choices ?? []).length > 0)), ruleId);
		await page.keyboard.press('c');
		const panel = page.getByTestId('checks-panel');
		await panel.getByText('A device has no fuse from the battery').click();
		const detail = panel.getByTestId('check-detail');
		const press = detail.getByTestId('apply-fix').or(detail.getByTestId('apply-choice').first());
		await expect(press.first()).toContainText('Insert');
		await press.first().click();

		const fixed = await page.evaluate(() => {
			const document = window.__yadori.document();
			const inserted = Object.entries(document.placements).find(([id]) => id !== 'battery' && id !== 'fan');
			return { inserted: inserted?.[0], runs: Object.keys(document.runs).sort(), kinds: document.parts[inserted?.[1].partId ?? '']?.definition.behaviours?.map((behaviour) => behaviour.type) };
		});
		expect(fixed.kinds?.some((kind) => kind === 'fuse' || kind === 'breaker')).toBe(true);
		expect(fixed.runs).toEqual(['back', 'feed-a', 'feed-b']);
		await expect(panel.getByTestId('fix-applied')).toBeVisible();
		await expect(panel.getByText('A device has no fuse from the battery')).toHaveCount(0);

		await panel.getByTestId('fix-undo').click();
		expect(await page.evaluate(() => Object.keys(window.__yadori.document().runs).sort())).toEqual(['back', 'feed']);
		await expect(panel.getByTestId('fix-applied')).toHaveCount(0);
	});

	test('should offer only presses that run, each undoing to where it started', async ({ page }) => {
		await openManyFindings(page);
		const report = await page.evaluate(() => {
			const hook = window.__yadori;
			const before = JSON.stringify(hook.document());
			const fixes = (hook.analysis()?.findings ?? []).flatMap((finding) => [finding.fix, ...(finding.choices ?? [])].flatMap((fix) => (fix != null ? [{ rule: finding.ruleId, fix }] : [])));
			const failed: string[] = [];
			for (const { rule, fix } of fixes) {
				const [isOk, error] = hook.runAll(fix.commands);
				if (!isOk) {
					failed.push(`${rule}: ${fix.label}: ${JSON.stringify(error)}`);
					continue;
				}
				hook.undo();
				if (JSON.stringify(hook.document()) !== before) {
					failed.push(`${rule}: ${fix.label}: undo left something behind`);
				}
			}
			return { count: fixes.length, failed };
		});
		expect(report.failed).toEqual([]);
		expect(report.count).toBeGreaterThan(0);
	});

	test('should say what to do where no press can settle it, in a sentence, with rows named by their places', async ({ page }) => {
		await openManyFindings(page);
		await page.keyboard.press('c');
		const panel = page.getByTestId('checks-panel');
		await expect(panel.getByTestId('check-row').first()).toBeVisible();
		const rows = await panel.getByTestId('check-row').allInnerTexts();
		for (const row of rows) {
			expect(row).not.toMatch(/\d+ connections?, \d+ parts?/);
			expect(row).not.toMatch(/\d\.\d{3}/);
		}
		await panel.getByTestId('check-row').first().locator('button').first().click();
		const detail = panel.getByTestId('check-detail');
		const answers = detail.getByTestId('apply-fix').or(detail.getByTestId('check-to-do')).or(detail.getByTestId('check-choices'));
		await expect(answers.first()).toBeVisible();
	});

	test('should keep the list in place while answers change it', async ({ page }) => {
		await openManyFindings(page);
		await page.keyboard.press('c');
		await page.getByTestId('checks-rest').click();
		const panel = page.getByTestId('checks-panel');
		const titles = async (): Promise<string[]> => panel.getByTestId('check-group-row').or(panel.getByTestId('question-row')).allInnerTexts();
		await expect(panel.getByTestId('question-row').first()).toBeVisible();
		const before = (await titles()).map((text) => text.split('\n')[0]);
		await page.evaluate(() => {
			const hook = window.__yadori;
			const run = Object.entries(hook.document().runs)[0];
			hook.run('run.confirmLength', { id: run?.[0], metres: 3 });
		});
		await page.waitForTimeout(200);
		const after = (await titles()).map((text) => text.split('\n')[0]);
		const kept = after.filter((title) => before.includes(title));
		expect(kept).toEqual(before.filter((title) => after.includes(title)));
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
