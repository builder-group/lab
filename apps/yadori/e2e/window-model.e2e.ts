import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { openManyFindings } from './helpers/many-findings';

/** Letters closer together than this on the canvas are someone typing, and do nothing */
const LETTER_PAUSE = 300;

const WIDTH = { width: 1440, height: 900 };

async function floatLeft(page: Page): Promise<number> {
	return (await page.getByTestId('zoom-float').boundingBox())?.x ?? -1;
}

async function slotWidth(page: Page): Promise<number> {
	return (await page.getByTestId('right-slot').boundingBox())?.width ?? -1;
}

function selectFirstPart(page: Page): Promise<void> {
	return page.evaluate(() => {
		const id = Object.keys(window.__yadori.document().placements)[0] as string;
		window.__yadoriCanvas.select([{ kind: 'placement', id }]);
	});
}

test.describe('the right column', () => {
	test.use({ viewport: WIDTH });

	test('should stay at one width and never move what floats on the canvas', async ({ page }) => {
		await openManyFindings(page);
		const left = await floatLeft(page);
		const width = await slotWidth(page);
		expect(width).toBeGreaterThan(200);
		await expect(page.getByTestId('project-overview')).toBeVisible();

		await selectFirstPart(page);
		await expect(page.getByTestId('selection-panel')).toBeVisible();
		expect(await floatLeft(page)).toBe(left);
		expect(await slotWidth(page)).toBe(width);

		await page.keyboard.press('c');
		await expect(page.getByTestId('checks-panel')).toBeVisible();
		expect(await floatLeft(page)).toBe(left);
		expect(await slotWidth(page)).toBe(width);

		await page.getByRole('button', { name: 'Guide' }).click();
		await expect(page.getByTestId('guide-panel')).toBeVisible();
		expect(await floatLeft(page)).toBe(left);
		expect(await slotWidth(page)).toBe(width);
	});

	test('should keep what is selected in view when a column comes back over it', async ({ page }) => {
		await openManyFindings(page);
		await page.keyboard.press('Meta+\\');
		await expect(page.getByTestId('right-slot')).toHaveAttribute('aria-hidden', 'true');
		// The part furthest right, close to the edge the column comes back over
		const screenRight = await page.evaluate(() => {
			const cx = window.__yadoriCanvas;
			const document = window.__yadori.document();
			const id = Object.entries(document.placements).sort(([, a], [, b]) => b.x - a.x)[0]?.[0] as string;
			cx.select([{ kind: 'placement', id }]);
			const box = cx.selectionBox();
			const camera = cx.$camera.value;
			cx.panBy(cx.$viewport.value.width - 30 - ((box?.x ?? 0) + (box?.width ?? 0)) * camera.zoom - camera.x, 0);
			return cx.$viewport.value.width;
		});
		await page.keyboard.press('Meta+\\');
		await expect(page.getByTestId('right-slot')).toHaveAttribute('aria-hidden', 'false');
		await expect
			.poll(() =>
				page.evaluate(() => {
					const cx = window.__yadoriCanvas;
					const box = cx.selectionBox();
					const camera = cx.$camera.value;
					return ((box?.x ?? 0) + (box?.width ?? 0)) * camera.zoom + camera.x <= cx.$viewport.value.width;
				})
			)
			.toBe(true);
		expect(screenRight).toBeGreaterThan(0);
	});

	test('should resize the sidebar by its edge and remember it', async ({ page }) => {
		await openManyFindings(page);
		const handle = await page.getByTestId('resize-sidebar').boundingBox();
		if (handle == null) {
			throw new Error('No handle');
		}
		await page.mouse.move(handle.x + 3, handle.y + 200);
		await page.mouse.down();
		await page.mouse.move(handle.x + 83, handle.y + 200, { steps: 4 });
		await page.mouse.up();
		const width = (await page.getByTestId('sidebar').boundingBox())?.width ?? 0;
		expect(width).toBeGreaterThan(290);

		await page.reload();
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		// A new project has it closed until its first part, and it comes back at the width it was left
		await page.evaluate(() => {
			window.__yadoriCanvas.shell.unfoldAll();
		});
		await expect.poll(async () => (await page.getByTestId('sidebar').boundingBox())?.width).toBe(width);
	});
});

test.describe('Esc', () => {
	test.use({ viewport: WIDTH });

	test('should close the topmost thing, one at a time, and leave the shortcuts on the canvas', async ({ page }) => {
		await openManyFindings(page);
		await selectFirstPart(page);
		await page.keyboard.press('c');
		await expect(page.getByTestId('checks-panel')).toBeVisible();

		await page.keyboard.press('?');
		await expect(page.getByTestId('shortcuts')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('shortcuts')).toHaveCount(0);
		await expect(page.getByTestId('checks-panel')).toBeVisible();

		await page.keyboard.press('Escape');
		await expect(page.getByTestId('checks-panel')).toHaveCount(0);
		await expect(page.getByTestId('selection-panel')).toBeVisible();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value.length)).toBe(1);
		await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('canvas');

		await page.keyboard.press('Escape');
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value.length)).toBe(0);
		await expect(page.getByTestId('project-overview')).toBeVisible();
	});

	test('should toggle Checks with C as S toggles Simulate', async ({ page }) => {
		await openManyFindings(page);
		await page.keyboard.press('c');
		await expect(page.getByTestId('checks-panel')).toBeVisible();
		await page.waitForTimeout(LETTER_PAUSE);
		await page.keyboard.press('c');
		await expect(page.getByTestId('checks-panel')).toHaveCount(0);
		await page.waitForTimeout(LETTER_PAUSE);
		await page.keyboard.press('s');
		await expect(page.getByTestId('simulate-panel')).toBeVisible();
		await page.waitForTimeout(LETTER_PAUSE);
		await page.keyboard.press('s');
		await expect(page.getByTestId('simulate-panel')).toHaveCount(0);
	});

	test('should stop a simulation, with Checks closing back to its switches first', async ({ page }) => {
		await openManyFindings(page);
		await page.keyboard.press('s');
		await page.waitForTimeout(LETTER_PAUSE);
		await page.keyboard.press('c');
		await expect(page.getByTestId('checks-panel')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('simulate-panel')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('simulate-button')).toContainText('Simulate');
	});

	test('should keep what a note says', async ({ page }) => {
		await openManyFindings(page);
		await page.keyboard.press('t');
		const box = await page.getByTestId('canvas').boundingBox();
		await page.mouse.click((box?.x ?? 0) + 200, (box?.y ?? 0) + 120);
		await page.keyboard.type('Check this later');
		await page.keyboard.press('Escape');
		await expect.poll(() => page.evaluate(() => Object.values(window.__yadori.document().notes).map((note) => note.text))).toContain('Check this later');
		await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('canvas');
	});

	test('should close the shortcuts on a press outside, and fit them in the window', async ({ page }) => {
		await page.setViewportSize({ width: 1100, height: 700 });
		await openManyFindings(page);
		await page.getByTestId('help-button').click();
		const box = await page.getByTestId('shortcuts').boundingBox();
		expect((box?.y ?? -1) >= 0 && (box?.y ?? 0) + (box?.height ?? 0) <= 700).toBe(true);
		const canvas = await page.getByTestId('canvas').boundingBox();
		await page.mouse.click((canvas?.x ?? 0) + 60, (canvas?.y ?? 0) + 60);
		await expect(page.getByTestId('shortcuts')).toHaveCount(0);
	});

	test('should come out of the Find a part field with the shortcuts back on the canvas', async ({ page }) => {
		await openManyFindings(page);
		const field = page.getByTestId('add-search');
		await page.keyboard.press('a');
		await field.fill('fuse');
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('add-panel')).toHaveCount(0);
		await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('canvas');
		const before = await page.evaluate(() => window.__yadoriCanvas.$camera.value.zoom);
		await page.keyboard.press('Meta+=');
		await page.keyboard.press('Shift+1');
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$camera.value.zoom)).toBeCloseTo(before, 2);
	});

	test('should go from the Guide back to the check it came from', async ({ page }) => {
		await openManyFindings(page);
		await page.keyboard.press('c');
		const panel = page.getByTestId('checks-panel');
		await panel.getByTestId('check-group-row').first().click();
		await panel.locator('[data-testid="check-row"] > button').first().click();
		const key = await panel.locator('[data-testid="check-detail"]').first().locator('xpath=..').getAttribute('data-instance-key');
		await panel.getByTestId('show-working').first().click();
		await panel.getByTestId('working-guide-link').first().click();
		await expect(page.getByTestId('guide-panel')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(panel).toBeVisible();
		await expect(panel.locator(`[data-instance-key="${String(key)}"] [data-testid="check-detail"]`)).toBeVisible();
	});
});

test.describe('opening a project', () => {
	test.use({ viewport: WIDTH });

	test('should frame all of it, whatever the empty one showed before', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await page.evaluate((text) => {
			localStorage.setItem('yadori.project', text);
		}, readFileSync('fixtures/example-van.yadori', 'utf8'));
		await page.keyboard.press('ControlOrMeta+o');
		await expect.poll(() => page.evaluate(() => Object.keys(window.__yadori.document().placements).length)).toBeGreaterThan(0);
		// Once the panels that come with it have their room
		await page.waitForTimeout(300);
		const opened = await page.evaluate(() => window.__yadoriCanvas.$camera.value);
		await page.keyboard.press('Shift+Digit1');
		await page.waitForTimeout(500);
		expect(await page.evaluate(() => window.__yadoriCanvas.$camera.value)).toEqual(opened);
	});

	test('should leave alone where someone goes straight after', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		const camera = { x: 10, y: 20, zoom: 1 };
		await page.evaluate(
			([text, there]) => {
				window.__yadori.load(text as string, null);
				window.__yadoriCanvas.setCamera(there as typeof camera);
			},
			[readFileSync('fixtures/example-van.yadori', 'utf8'), camera] as const
		);
		await page.waitForTimeout(200);
		expect(await page.evaluate(() => window.__yadoriCanvas.$camera.value)).toEqual(camera);
	});
});

test.describe('words in the panels', () => {
	test.use({ viewport: WIDTH });

	test('should find everyday words in the add panel, from pack data', async ({ page }) => {
		await openManyFindings(page);
		await page.keyboard.press('a');
		for (const words of ['main switch', 'disconnect', 'fuse box']) {
			await page.getByTestId('add-search').fill(words);
			await expect(page.getByTestId('add-result').first()).toBeVisible();
		}
	});

	test('should open the add panel on what is drawn with from the sidebar, whatever the last search', async ({ page }) => {
		await openManyFindings(page);
		await page.keyboard.press('a');
		await page.getByTestId('add-search').fill('shunt');
		await page.keyboard.press('Escape');
		await page.getByTestId('add-roll').click();
		await expect(page.getByTestId('add-search')).toHaveValue('');
		await expect(page.getByTestId('add-result').first()).toContainText(/AWG|mm²|hose/i);
	});

	test('should name the document, and say when it is edited', async ({ page }) => {
		await openManyFindings(page);
		await page.evaluate(() => {
			window.__yadori.load(JSON.stringify(window.__yadori.document()), '/some/where/my van.yadori');
		});
		await expect(page).toHaveTitle('my van');
		await expect(page.getByTestId('document-name')).toHaveText('my van');
		await page.keyboard.press('t');
		const box = await page.getByTestId('canvas').boundingBox();
		await page.mouse.click((box?.x ?? 0) + 200, (box?.y ?? 0) + 120);
		await page.keyboard.type('A note');
		await page.keyboard.press('Enter');
		await expect(page).toHaveTitle('my van — Edited');
		await expect(page.getByTestId('document-name')).toHaveText('my van — Edited');
	});
});

test.describe('what the checks offer', () => {
	async function connect(page: Page, placed: [string, string][], runs: [string, string, [string, string], [string, string]][]): Promise<void> {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await page.evaluate(
			({ placed: parts, runs: wires }) => {
				const hook = window.__yadori;
				const canvasId = hook.document().canvases[0]?.id as string;
				const definitions = new Map(hook.catalog().flatMap((pack) => pack.parts.map((part) => [part.id, { part, pack }] as const)));
				const ids = new Set([...parts.map(([, partId]) => partId), ...wires.map(([, material]) => material)]);
				const [isOk, error] = hook.runAll([
					...[...ids].map((id) => {
						const found = definitions.get(id);
						if (found == null) {
							throw new Error(`No part ${id}`);
						}
						return { name: 'part.add', input: { id, definition: found.part, origin: { packId: found.pack.manifest.id, version: found.pack.manifest.version } } };
					}),
					...parts.map(([id, partId], index) => ({ name: 'placement.add', input: { id, canvasId, partId, x: 100 + index * 500, y: 200 } })),
					...wires.map(([id, materialId, a, b]) => ({ name: 'run.add', input: { id, canvasId, materialId, conductors: [{ a: { placementId: a[0], portId: a[1] }, b: { placementId: b[0], portId: b[1] } }] } }))
				]);
				if (!isOk) {
					throw new Error(JSON.stringify(error));
				}
			},
			{ placed, runs }
		);
	}

	test('should never offer a cable that does not suit the connection', async ({ page }) => {
		await connect(
			page,
			[
				['battery', 'electrical-eu/liontron-lx-150'],
				['bus', 'electrical-eu/victron-busbar-150a-4p']
			],
			[['main', 'electrical-eu/battery-cable-18-awg', ['battery', 'b-pos'], ['bus', 't1']]]
		);
		const labels = await page.evaluate(() => {
			const analysis = window.__yadori.analysis();
			return [...(analysis?.findings ?? []), ...(analysis?.suggestions ?? [])].flatMap((one) => (one.fix != null ? [one.fix.label] : []));
		});
		expect(labels.filter((label) => label.includes('AC cable'))).toEqual([]);
	});

	test('should say which connections a short runs along', async ({ page }) => {
		await connect(page, [['battery', 'electrical-eu/liontron-lx-150']], [['loop', 'electrical-eu/h07v-k-50', ['battery', 'b-pos'], ['battery', 'b-neg']]]);
		const short = await page.evaluate(() => window.__yadori.analysis()?.findings.find((finding) => finding.ruleId.endsWith('short')));
		expect(short?.runIds).toEqual(['loop']);
	});
});

test.describe('simulate', () => {
	test('should say what stands open when something switched on has no power, and offer no switch for a tank', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await page.evaluate(() => {
			const hook = window.__yadori;
			const canvasId = hook.document().canvases[0]?.id as string;
			const definitions = new Map(hook.catalog().flatMap((pack) => pack.parts.map((part) => [part.id, { part, pack }] as const)));
			const parts = ['electrical-eu/liontron-lx-150', 'electrical-eu/master-switch-300a', 'electrical-eu/maxxair-maxxfan', 'electrical-eu/h07v-k-6', 'gas-diesel/diesel-tank'];
			const place = (id: string, partId: string, x: number) => ({ name: 'placement.add', input: { id, canvasId, partId, x, y: 200 } });
			const run = (id: string, a: [string, string], b: [string, string]) => ({ name: 'run.add', input: { id, canvasId, materialId: 'electrical-eu/h07v-k-6', conductors: [{ a: { placementId: a[0], portId: a[1] }, b: { placementId: b[0], portId: b[1] } }] } });
			const [isOk, error] = hook.runAll([
				...parts.map((id) => {
					const found = definitions.get(id);
					if (found == null) {
						throw new Error(`No part ${id}`);
					}
					return { name: 'part.add', input: { id, definition: found.part, origin: { packId: found.pack.manifest.id, version: found.pack.manifest.version } } };
				}),
				place('battery', 'electrical-eu/liontron-lx-150', 100),
				place('main', 'electrical-eu/master-switch-300a', 500),
				place('fan', 'electrical-eu/maxxair-maxxfan', 900),
				place('tank', 'gas-diesel/diesel-tank', 1300),
				run('one', ['battery', 'b-pos'], ['main', 'a']),
				run('two', ['main', 'b'], ['fan', 'pos']),
				run('back', ['fan', 'neg'], ['battery', 'b-neg']),
				{ name: 'scenario.setOn', input: { placementId: 'fan', isOn: true } },
				{ name: 'scenario.setOpen', input: { placementId: 'main', isOpen: true } }
			]);
			if (!isOk) {
				throw new Error(JSON.stringify(error));
			}
		});
		await page.keyboard.press('s');
		const panel = page.getByTestId('simulate-panel');
		await expect(panel.getByTestId('switch-why')).toContainText('No power');
		await expect(panel.getByTestId('switch-why')).toContainText('is open');
		await expect(panel.getByTestId('load-switch')).toHaveCount(1);
	});
});

test.describe('typing in the parts table', () => {
	test('should never replace a name, and send a number to the quantity', async ({ page }) => {
		await openManyFindings(page);
		await page.getByTestId('parts-list-tab').click();
		const name = await page.evaluate(() => Object.values(window.__yadori.document().parts)[0]?.definition.name);
		await page.getByTestId('parts-table').focus();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.type('3');
		await page.keyboard.press('Enter');
		const names = await page.evaluate(() => Object.values(window.__yadori.document().parts).map((part) => part.definition.name));
		expect(names).toContain(name);
		expect(names).not.toContain('3');
	});
});
