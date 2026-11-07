import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openManyFindings } from './helpers/many-findings';

async function openExample(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
	await page.evaluate((text) => window.__yadori.load(text, null), readFileSync('fixtures/example-van.yadori', 'utf8'));
	await page.waitForFunction(() => (window.__yadori.analysis()?.findings.length ?? 0) > 0);
}

/** Selects the first connection on DC power, with what it's made of */
async function selectCable(page: Page): Promise<string> {
	return page.evaluate(() => {
		const hook = window.__yadori;
		const document = hook.document();
		const [id] = Object.entries(document.runs).find(([, run]) => run.materialId != null && document.parts[run.materialId]?.definition.material?.kind === 'cable') ?? [];
		window.__yadoriCanvas.select([{ kind: 'run', id: id as string }]);
		return id as string;
	});
}

test.describe('the material chooser', () => {
	test('should not turn a cable into a hose, and say why when asked for one by name', async ({ page }) => {
		await openExample(page);
		const runId = await selectCable(page);
		const before = await page.evaluate((id) => window.__yadori.document().runs[id]?.materialId, runId);
		await page.getByTestId('material-button').click();
		const menu = page.getByTestId('material-menu');
		await expect(menu.getByRole('option').first()).toBeVisible();
		await expect(menu.getByRole('option', { name: /hose/i })).toHaveCount(0);
		await expect(menu.getByTestId('material-refused')).toContainText("aren't listed");

		await menu.getByRole('textbox').fill('hose');
		await expect(menu.getByTestId('material-refused').first()).toContainText("Doesn't carry");
		await expect(menu.getByRole('option')).toHaveCount(0);
		await page.keyboard.press('Enter');
		expect(await page.evaluate((id) => window.__yadori.document().runs[id]?.materialId, runId)).toBe(before);
	});

	test('should take the first result on Down then Enter', async ({ page }) => {
		await openExample(page);
		const runId = await selectCable(page);
		await page.getByTestId('material-button').click();
		const menu = page.getByTestId('material-menu');
		await menu.getByRole('textbox').fill('1.5');
		const first = await menu.getByRole('option').first().locator('span').first().textContent();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Enter');
		await expect(menu).toHaveCount(0);
		const name = await page.evaluate((id) => {
			const document = window.__yadori.document();
			return document.parts[document.runs[id]?.materialId ?? '']?.definition.name;
		}, runId);
		expect(name).toBe(first);
	});

	test('should refuse an agent the same way', async ({ page }) => {
		await openExample(page);
		const runId = await selectCable(page);
		const refusal = await page.evaluate((id) => {
			const hook = window.__yadori;
			const pack = hook.catalog().find((one) => one.parts.some((part) => part.material?.kind === 'hose'));
			const hose = pack?.parts.find((part) => part.material?.kind === 'hose');
			const [isOk, error] = hook.runAll([
				{ name: 'part.add', input: { id: 'a-hose', definition: hose, origin: null } },
				{ name: 'run.setMaterial', input: { id, materialId: 'a-hose' } }
			]);
			return { isOk, message: isOk ? '' : (error as { message: string }).message };
		}, runId);
		expect(refusal.isOk).toBe(false);
		expect(refusal.message).toContain("doesn't carry");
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

test.describe('the column holds both', () => {
	test('should keep what is selected a press away while Checks is open', async ({ page }) => {
		await openExample(page);
		await selectCable(page);
		await page.keyboard.press('c');
		await expect(page.getByTestId('checks-panel')).toBeVisible();
		const dock = page.getByTestId('selection-dock');
		await expect(dock).toBeVisible();
		await dock.getByTestId('selection-dock-toggle').click();
		await expect(dock.getByTestId('selection-dock-detail').getByTestId('material-button')).toBeVisible();
		await expect(page.getByTestId('checks-panel')).toBeVisible();
	});
});

test.describe('focus', () => {
	test('should show no ring from a press followed by a shortcut, and one from Tab', async ({ page }) => {
		await openExample(page);
		const tab = page.getByText('Parts list', { exact: true }).first();
		await tab.click();
		await page.keyboard.press('Shift');
		const outline = await tab.evaluate((element) => getComputedStyle(element).outlineStyle);
		expect(outline).toBe('none');
		// Tab moves through the parts on a canvas, so this asks for what Tab would do in a form: focus while the keyboard is in use
		const focused = await tab.evaluate((element) => {
			(element as HTMLElement).focus();
			return getComputedStyle(element).outlineStyle;
		});
		expect(focused).toBe('solid');
	});
});

test.describe('search', () => {
	test('should put what the search says it is first', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0);
		await page.keyboard.press('a');
		const field = page.getByTestId('add-search');
		await field.fill('solar');
		await expect(page.getByTestId('add-panel').getByText(/Solar panel/).first()).toBeVisible();
		const texts = await page.getByTestId('add-panel').innerText();
		expect(texts.indexOf('Solar panel')).toBeLessThan(texts.indexOf('Solar cable'));
		await field.fill('pump');
		const pumps = await page.getByTestId('add-panel').innerText();
		expect(pumps.search(/water pump/i)).toBeLessThan(pumps.search(/diesel dosing/i));
	});
});

test.describe('small things that were wrong', () => {
	test('should not mark a project Edited for trying a switch in Simulate', async ({ page }) => {
		await openExample(page);
		await expect.poll(() => page.title()).not.toContain('Edited');
		await page.evaluate(() => {
			const hook = window.__yadori;
			const [id] = Object.keys(hook.document().placements);
			hook.run('scenario.setOn', { placementId: id, isOn: true });
		});
		expect(await page.title()).not.toContain('Edited');
		await page.evaluate(() => {
			window.__yadori.run('note.add', { id: 'a-note', canvasId: window.__yadori.document().canvases[0]?.id, x: 0, y: 0, text: 'Hello' });
		});
		await expect.poll(() => page.title()).toContain('Edited');
	});

	test('should not keep a line about the last project on the next one', async ({ page }) => {
		await openExample(page);
		await page.keyboard.press('ControlOrMeta+1');
		await page.getByTestId('part-row').first().getByTestId('cell-name').click();
		await page.keyboard.press('Escape');
		await page.keyboard.type('zzz');
		await expect(page.getByTestId('table-hint')).toBeVisible();
		await page.evaluate((text) => window.__yadori.load(text, '/another/project.yadori'), readFileSync('fixtures/example-van.yadori', 'utf8'));
		await expect(page.getByTestId('table-hint').filter({ hasText: 'No part starts' })).toHaveCount(0);
	});

	test('should say a cut-off name in full soon after the pointer rests on it', async ({ page }) => {
		await openExample(page);
		const cut = await page.evaluate(() => {
			const element = [...window.document.querySelectorAll('[data-testid="parts-panel"] .truncate')].find((one) => one.scrollWidth > one.clientWidth);
			const box = element?.getBoundingClientRect();
			return box != null ? { x: box.x + box.width / 2, y: box.y + box.height / 2, text: element?.textContent } : null;
		});
		expect(cut).not.toBeNull();
		await page.mouse.move(cut?.x ?? 0, cut?.y ?? 0);
		await expect(page.getByTestId('name-tip')).toHaveText(cut?.text ?? '', { timeout: 800 });
	});
});

test.describe('the parts list by keyboard', () => {
	test('should open Group and Filter from the keys and from the palette', async ({ page }) => {
		await openExample(page);
		await page.keyboard.press('ControlOrMeta+1');
		await page.getByTestId('part-row').first().getByTestId('cell-name').click();
		await page.keyboard.press('Escape');
		await page.keyboard.press('Alt+KeyG');
		await expect(page.getByRole('listbox', { name: 'Group by' })).toBeVisible();
		await page.keyboard.press('Escape');
		await page.keyboard.press('ControlOrMeta+k');
		await page.getByTestId('command-palette-input').fill('filter the parts');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('textbox', { name: /filter|find/i }).first()).toBeVisible();
	});

	test('should find a part from a letter in the Total column', async ({ page }) => {
		await openExample(page);
		await page.keyboard.press('ControlOrMeta+1');
		const name = (await page.getByTestId('part-row').last().getByTestId('cell-name').innerText()).trim();
		await page.getByTestId('part-row').first().getByTestId('cell-total').click();
		await page.keyboard.press('Escape');
		await page.getByTestId('part-row').first().getByTestId('cell-total').click();
		await page.keyboard.type(name.slice(0, 2).toLowerCase());
		await expect(page.getByTestId('table-hint').filter({ hasText: 'The total comes from' })).toHaveCount(0);
		await expect(page.getByTestId('cell-editor')).toHaveCount(0);
	});
});
