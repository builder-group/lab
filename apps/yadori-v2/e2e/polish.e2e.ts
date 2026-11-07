import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openCrossedFeed } from './helpers/crossed-feed';
import { openManyFindings } from './helpers/many-findings';
import { canvasOn, openWith } from './helpers/seed';

/** What keeps a drawing with a lot wrong readable, and the small things someone used to Figma expects. */

async function atZoom(page: Page, zoom: number): Promise<void> {
	await page.evaluate((value) => {
		window.__yadoriCanvas.setCamera({ x: 30, y: 30, zoom: value });
	}, zoom);
	await page.waitForTimeout(250);
}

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

test.describe('tiny parts at true size', () => {
	test('should take a press near a tiny part, name it on hover, and mark it when selected', async ({ page }) => {
		await openManyFindings(page);
		await atZoom(page, 0.5);
		const canvas = await page.getByTestId('canvas').boundingBox();
		const spot = await page.evaluate(() => {
			const item = window.__yadoriCanvas.$scene.value?.placementById.get('fuse-0');
			const camera = window.__yadoriCanvas.$camera.value;
			return { x: camera.x + ((item?.placement.x ?? 0) + (item?.shape.width ?? 0) / 2) * camera.zoom, y: camera.y + ((item?.placement.y ?? 0) + (item?.shape.height ?? 0) / 2) * camera.zoom, width: (item?.shape.width ?? 0) * camera.zoom };
		});
		// Its drawing is under 10 pixels wide here, and a press just off it still takes it
		expect(spot.width).toBeLessThan(10);
		await page.mouse.move((canvas?.x ?? 0) + spot.x + 7, (canvas?.y ?? 0) + spot.y - 6);
		await expect(page.getByTestId('hover-tip')).toContainText('ATO blade fuse');
		await page.mouse.down();
		await page.mouse.up();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value)).toEqual([{ kind: 'placement', id: 'fuse-0' }]);
	});

	test('should keep their real size, with a ring and a name when there is room', async ({ page }) => {
		await openManyFindings(page);
		await atZoom(page, 0.5);
		await expect(page.getByTestId('tiny-locators').locator('circle').first()).toBeAttached();
		await expect(page.getByTestId('tiny-part-name').filter({ hasText: 'ATO blade fuse' }).first()).toBeVisible();
		// A name doesn't repeat right beside itself
		expect(await page.getByTestId('tiny-part-name').filter({ hasText: 'ATO blade fuse' }).count()).toBeLessThan(6);
		const width = await page.evaluate(() => document.querySelector('[data-placement="fuse-0"]')?.getBoundingClientRect().width ?? 0);
		expect(Math.abs(width - 19.05 * 0.5)).toBeLessThan(3);
	});
});

test.describe('simulate on the canvas', () => {
	test('should show readings only on what is live, or under the pointer, and keep switches off the values', async ({ page }) => {
		await openManyFindings(page);
		await atZoom(page, 0.45);
		await page.getByTestId('simulate-button').click();
		await expect(page.getByTestId('simulate-panel')).toBeVisible();
		await expect(page.getByTestId('simulate-value')).toHaveCount(0);

		await page.getByTestId('load-switch-pump').click();
		await expect(page.getByTestId('simulate-value').first()).toBeVisible();
		await expect(page.getByTestId('simulate-values')).not.toContainText(/(^|\s)~?0 A/);

		const overlaps = await page.evaluate(() => {
			const switches = [...document.querySelectorAll('[data-testid^=load-switch-]')].map((one) => one.getBoundingClientRect());
			const values = [...document.querySelectorAll('[data-testid=simulate-value]')].map((one) => one.getBoundingClientRect());
			return switches.filter((one) => values.some((value) => one.left < value.right && one.right > value.left && one.top < value.bottom && one.bottom > value.top)).length;
		});
		expect(overlaps).toBe(0);

		// Readings give way to each other and to names, as any label on the board does
		const collisions = await page.evaluate(() => {
			const boxes = (selector: string): DOMRect[] => [...document.querySelectorAll(selector)].map((one) => one.getBoundingClientRect());
			const touch = (a: DOMRect, b: DOMRect): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
			const values = boxes('[data-testid=simulate-value]');
			const names = boxes('[data-testid=part-name],[data-testid=tiny-part-name]');
			return values.filter((one, index) => values.slice(index + 1).some((other) => touch(one, other)) || names.some((name) => touch(one, name))).length;
		});
		expect(collisions).toBe(0);
	});
});

test.describe('routes around parts', () => {
	test('should draw a new connection around a part in its way, and keep the person\'s bends when another part moves', async ({ page }) => {
		await openWith(
			page,
			[
				{ id: 'bat', part: 'battery', x: 0, y: 400 },
				{ id: 'wall', part: 'pump', x: 500, y: 380 },
				{ id: 'lamp', part: 'lamp', x: 900, y: 400 }
			],
			{ x: 60, y: 60, zoom: 0.8 }
		);
		await page.waitForTimeout(250);
		const canvas = canvasOn(page);
		// Into the lamp's left port from the far side of the part between them
		await page.evaluate(() => {
			window.__yadori.runAll([
				{ name: 'placement.move', input: { id: 'bat', x: 0, y: 408 } },
				{ name: 'placement.move', input: { id: 'lamp', x: 900, y: 408 } }
			]);
		});
		await canvas.drag(await canvas.screen(250, 408), await canvas.screen(900, 438), { steps: 16 });
		await expect.poll(() => page.evaluate(() => Object.keys(window.__yadori.document().runs).length)).toBe(1);

		const route = await page.evaluate(() => Object.values(window.__yadori.document().runs)[0]?.route ?? []);
		const crossesWall = route.some((point, index) => {
			const next = route[index + 1];
			return next != null && Math.max(point.x, next.x) > 500 && Math.min(point.x, next.x) < 660 && Math.max(point.y, next.y) > 380 && Math.min(point.y, next.y) < 480;
		});
		expect(crossesWall).toBe(false);

		// Moving something else leaves it as it is
		await page.evaluate(() => {
			window.__yadori.run('placement.move', { id: 'wall', x: 500, y: 700 });
		});
		expect(await page.evaluate(() => Object.values(window.__yadori.document().runs)[0]?.route ?? [])).toEqual(route);
	});

	test('should route a connection that has no route of its own around the drawings', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await page.evaluate((text) => {
			window.__yadori.load(text);
		}, readFileSync('fixtures/example-van.yadori', 'utf8'));
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$scene.value?.runs.length ?? 0)).toBeGreaterThan(5);
		const crossings = await page.evaluate(() => {
			const scene = window.__yadoriCanvas.$scene.value;
			if (scene == null) {
				return -1;
			}
			let count = 0;
			for (const run of scene.runs) {
				const conductor = run.run.conductors[0];
				for (const item of scene.placements) {
					if (conductor?.a.placementId === item.id || conductor?.b.placementId === item.id || !item.shape.isTrueScale) {
						continue;
					}
					const { x, y } = item.placement;
					const { width, height } = item.shape;
					count += run.route.some((point, index) => {
						const next = run.route[index + 1];
						return next != null && Math.max(point.x, next.x) > x && Math.min(point.x, next.x) < x + width && Math.max(point.y, next.y) > y && Math.min(point.y, next.y) < y + height;
					})
						? 1
						: 0;
				}
			}
			return count;
		});
		expect(crossings).toBe(0);
	});
});

test.describe('what someone used to Figma expects', () => {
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

test.describe('panels on a small window', () => {
	for (const [width, height] of [
		[1280, 800],
		[1100, 700]
	] as const) {
		test(`should fit their text at ${String(width)} by ${String(height)}`, async ({ page }) => {
			await page.setViewportSize({ width, height });
			await openManyFindings(page);
			await page.evaluate(() => {
				const hook = window.__yadori;
				hook.runAll([
					{ name: 'run.setMaterial', input: { id: 'w-pump-pos', materialId: 'electrical-eu/h07v-k-25' } },
					{ name: 'run.confirmLength', input: { id: 'w-pump-pos', metres: 300 } },
					{ name: 'project.setConditions', input: { conditions: { installation: { value: 'on-surface', unit: null, source: null }, ambient: { value: 30, unit: 'degC', source: null }, circuitsInRoute: { value: 1, unit: null, source: null } } } }
				]);
				const finding = hook.analysis()?.findings.find((one) => one.runIds.includes('w-pump-pos') && one.guideId === 'voltage-drop' && one.severity === 'warning');
				if (finding != null) {
					window.__yadoriCanvas.focusFinding(finding);
				}
			});
			await page.getByTestId('show-working').first().click();
			await page.getByTestId('working-guide-link').first().click();
			await expect(page.getByTestId('guide-numbers-note')).toBeVisible();
			await page.waitForTimeout(350);

			const fits = await page.evaluate(() => {
				const slot = document.querySelector('[data-testid=right-slot]')?.getBoundingClientRect();
				const held = [...document.querySelectorAll('[data-testid=guide-article] p, [data-testid=guide-article] pre, [data-testid=guide-article] li, [data-testid=guide-article] td, [data-testid=guide-article] h2')];
				return {
					isInWindow: slot != null && slot.right <= window.innerWidth + 0.5,
					cut: held.filter((element) => (element.tagName === 'PRE' && element.scrollWidth > element.clientWidth + 1) || element.getBoundingClientRect().right > (slot?.right ?? 0)).map((element) => element.textContent?.slice(0, 40))
				};
			});
			expect(fits).toEqual({ isInWindow: true, cut: [] });
		});
	}
});
