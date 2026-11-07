import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { addPart, holdRoll, openShelf, searchToAdd } from './helpers/adding';
import { canvasOn, canvasState, documentOf, openWith, type TSeedPlacement } from './helpers/seed';

/** Adding a part and connecting it, from an empty project, through a person's gestures, with the bundled packs */

const BATTERY = 'electrical-eu/victron-lifepo4-12-100-smart';
const FUSE = 'electrical-eu/mega-fuse-150a';
const CABLE_25 = 'electrical-eu/h07v-k-25';

async function start(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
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

const SEEDED: TSeedPlacement[] = [
	{ id: 'bat', part: 'battery', x: 100, y: 300 },
	{ id: 'lamp', part: 'lamp', x: 700, y: 300 },
	{ id: 'pump', part: 'pump', x: 700, y: 600 }
];

const canUndoAll = (page: Page): Promise<number> => page.evaluate(() => Object.keys(window.__yadori.document().placements).length);

test.describe('a project being started', () => {
	test('should open with one way to start, and everything else out of the way', async ({ page }) => {
		await start(page);
		await expect(page.getByTestId('empty-add')).toBeVisible();
		await expect(page.getByTestId('start-from-example')).toBeVisible();
		await expect(page.getByTestId('add-button')).toBeVisible();
		await expect(page.getByTestId('section-placed')).toHaveCount(0);
		await expect(page.getByTestId('ruler-top')).toHaveCount(0);
		for (const hidden of ['checks-button', 'simulate-button', 'parts-list-tab']) {
			const isShown = await page.getByTestId(hidden).evaluate((element) => element.checkVisibility({ opacityProperty: true }) && element.closest('[inert]') == null);
			expect(isShown).toBe(false);
		}
		// The right column holds its place with nothing in it, so the first part moves nothing
		await expect(page.getByTestId('right-slot')).toHaveAttribute('aria-hidden', 'true');
		await expect(page.getByTestId('right-slot')).toHaveText('');
		await page.screenshot({ path: '.local/e2e/adding-first-open.png' });
	});

	test('should unfold as the project reaches each thing, hold its place, and stay', async ({ page }) => {
		await start(page);
		const before = await page.getByTestId('checks-button').boundingBox();

		await addPart(page, 'lifepo4 12.8v/100ah', [320, 420]);
		await expect(page.getByTestId('sidebar')).toHaveAttribute('aria-hidden', 'false');
		await expect(page.getByTestId('parts-list-tab')).toBeVisible();
		await expect(page.getByTestId('next-step')).toHaveText('Drag from a port to connect.');
		await expect(page.getByTestId('ports')).toBeAttached();
		const after = await page.getByTestId('checks-button').boundingBox();
		expect(after?.x).toBe(before?.x);
		expect(await page.getByTestId('checks-button').evaluate((element) => element.closest('[inert]') != null)).toBe(true);

		await addPart(page, 'mega fuse 150', [500, 200]);
		const from = await portOn(page, BATTERY, 'b-pos');
		const to = await portOn(page, FUSE, 'a');
		await canvasOn(page).drag(from, to);
		await expect(page.getByTestId('material-chip')).toBeVisible();
		await expect(page.getByTestId('next-step')).toHaveCount(0);
		await expect(page.getByTestId('checks-button')).toBeVisible();
		await expect.poll(() => page.getByTestId('checks-button').evaluate((element) => element.closest('[inert]') == null)).toBe(true);
		// A battery and a fuse are a network with a supply
		await expect.poll(() => page.getByTestId('simulate-button').evaluate((element) => element.closest('[inert]') == null)).toBe(true);

		// What's shown stays when what brought it goes
		await page.keyboard.press('Meta+z');
		await page.keyboard.press('Meta+z');
		await page.keyboard.press('Meta+z');
		await expect.poll(() => page.getByTestId('checks-button').evaluate((element) => element.closest('[inert]') == null)).toBe(true);
	});

	test('should keep the first part where it was placed as everything else comes', async ({ page }) => {
		await start(page);
		await searchToAdd(page, 'lifepo4 12.8v/100ah');
		await page.keyboard.press('Enter');
		const before = await page.locator('[data-placement]').first().boundingBox();
		await page.waitForTimeout(400);
		const placed = await page.locator('[data-placement]').first().boundingBox();
		expect(Math.abs((placed?.x ?? 0) - (before?.x ?? 0))).toBeLessThan(12);
	});

	test('should show everything at once for a project that opens with something in it', async ({ page }) => {
		await start(page);
		await page.evaluate((text) => {
			window.__yadori.load(text);
		}, readFileSync('fixtures/example-van.yadori', 'utf8'));
		await expect(page.getByTestId('checks-button')).toBeVisible();
		await expect.poll(() => page.getByTestId('simulate-button').evaluate((element) => element.closest('[inert]') == null)).toBe(true);
		await expect(page.getByTestId('sidebar')).toHaveAttribute('aria-hidden', 'false');
		await expect(page.getByTestId('next-step')).toHaveCount(0);
	});

	test('should have every action in Cmd+K from the first second', async ({ page }) => {
		await start(page);
		await page.keyboard.press('Meta+k');
		await page.getByTestId('command-palette-input').fill('show every control');
		await page.keyboard.press('Enter');
		await expect.poll(() => page.getByTestId('checks-button').evaluate((element) => element.closest('[inert]') == null)).toBe(true);
		await expect(page.getByTestId('sidebar')).toHaveAttribute('aria-hidden', 'false');
	});

	test('should say how to connect once, and never again', async ({ page }) => {
		await start(page);
		await addPart(page, 'lifepo4 12.8v/100ah', [320, 420]);
		await addPart(page, 'mega fuse 150', [500, 200]);
		await canvasOn(page).drag(await portOn(page, BATTERY, 'b-pos'), await portOn(page, FUSE, 'a'));
		await expect(page.getByTestId('next-step')).toHaveCount(0);
		await page.reload();
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
		await addPart(page, 'lifepo4 12.8v/100ah', [320, 420]);
		await expect(page.getByTestId('next-step')).toHaveCount(0);
	});
});

test.describe('the add panel', () => {
	test('should open from the rail, the middle of an empty canvas and the key, with search focused and shelves of real drawings', async ({ page }) => {
		await start(page);
		await page.getByTestId('empty-add').click();
		await expect(page.getByTestId('add-search')).toBeFocused();
		await expect(page.getByTestId('add-shelf').first()).toContainText('Battery');
		expect(await page.getByTestId('add-shelf').nth(3).locator('img').count()).toBe(1);
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('add-panel')).toHaveCount(0);
		await page.getByTestId('add-button').click();
		await expect(page.getByTestId('add-search')).toBeFocused();
		await page.getByTestId('add-button').click();
		await expect(page.getByTestId('add-panel')).toHaveCount(0);
		await page.keyboard.press('a');
		await expect(page.getByTestId('add-search')).toBeFocused();
	});

	test('should take a name typed straight after the key', async ({ page }) => {
		await start(page);
		await page.keyboard.press('a');
		await page.keyboard.type('battery switch');
		await expect(page.getByTestId('add-search')).toHaveValue('battery switch');
	});

	test('should put a picked part on the canvas at once, in view and selected, and Undo takes it back', async ({ page }) => {
		await start(page);
		await searchToAdd(page, 'lifepo4 12.8v/100ah');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('add-panel')).toHaveCount(0);
		await expect(page.getByTestId('drop-ghost')).toHaveCount(0);
		await expect(page.locator('[data-placement]')).toHaveCount(1);
		expect(await canUndoAll(page)).toBe(1);
		await page.keyboard.press('Meta+z');
		expect(await canUndoAll(page)).toBe(0);
		await expect(page.locator('[data-placement]')).toHaveCount(0);
	});

	test('should give each part a free spot in view, clear of what is there', async ({ page }) => {
		await start(page);
		for (const name of ['lifepo4 12.8v/100ah', 'mega fuse 150', 'battery switch', 'phoenix', 'smartshunt', 'kissmann', 'mppt 75/15']) {
			await searchToAdd(page, name);
			await page.keyboard.press('Enter');
			await expect(page.getByTestId('add-panel')).toHaveCount(0);
		}
		await page.waitForTimeout(300);
		const canvas = await page.getByTestId('canvas').boundingBox();
		const boxes = await page.locator('[data-placement]').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON() as DOMRect));
		expect(boxes).toHaveLength(7);
		boxes.forEach((box, index) => {
			expect(box.x).toBeGreaterThanOrEqual(canvas?.x ?? 0);
			expect(box.right).toBeLessThanOrEqual((canvas?.x ?? 0) + (canvas?.width ?? 0));
			for (const other of boxes.slice(index + 1)) {
				expect(box.right < other.x || other.right < box.x || box.bottom < other.y || other.bottom < box.y).toBe(true);
			}
		});
	});

	test('should go on to the next part with Shift held, keeping the search, and stay closed without', async ({ page }) => {
		await start(page);
		await searchToAdd(page, 'mega fuse 150');
		await page.keyboard.press('Shift+Enter');
		await expect(page.getByTestId('add-search')).toBeFocused();
		await expect(page.getByTestId('add-search')).toHaveValue('mega fuse 150');
		await page.keyboard.type('battery switch');
		await expect(page.getByTestId('add-search')).toHaveValue('battery switch');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('add-panel')).toHaveCount(0);
		expect(await canUndoAll(page)).toBe(2);
	});

	test('should say a part dragged out is not placed yet, at true size, and Esc lets it go', async ({ page }) => {
		await start(page);
		await page.evaluate(() => {
			window.__yadoriCanvas.setCamera({ x: 80, y: 80, zoom: 0.5 });
		});
		await searchToAdd(page, 'lifepo4 12.8v/100ah');
		const tile = await page.getByTestId('add-result').first().boundingBox();
		const canvas = await page.getByTestId('canvas').boundingBox();
		await page.mouse.move((tile?.x ?? 0) + 40, (tile?.y ?? 0) + 40);
		await page.mouse.down();
		await page.mouse.move((canvas?.x ?? 0) + 600, (canvas?.y ?? 0) + 300, { steps: 4 });
		const ghost = page.getByTestId('drop-ghost');
		await expect(ghost).toBeVisible();
		// 321 mm is 160 pixels at this zoom, and its size chip says so
		await expect(ghost).toContainText('321 × 197 mm');
		await expect(page.getByTestId('in-hand-label')).toContainText('Let go to place');
		expect(await canUndoAll(page)).toBe(0);
		await page.mouse.up();
		expect(await canUndoAll(page)).toBe(1);
	});

	test('should place by drag, and show the panel again if it is let go of off the canvas', async ({ page }) => {
		await start(page);
		await searchToAdd(page, 'mega fuse 150');
		const tile = await page.getByTestId('add-result').first().boundingBox();
		const canvas = await page.getByTestId('canvas').boundingBox();
		await page.mouse.move((tile?.x ?? 0) + 60, (tile?.y ?? 0) + 40);
		await page.mouse.down();
		await page.mouse.move((canvas?.x ?? 0) + 700, (canvas?.y ?? 0) + 300, { steps: 6 });
		await expect(page.getByTestId('add-panel')).toHaveCount(0);
		await expect(page.getByTestId('drop-ghost')).toBeVisible();
		await page.mouse.up();
		expect(await canUndoAll(page)).toBe(1);
		await expect(page.getByTestId('add-panel')).toHaveCount(0);
	});

	test('should browse by shelf and family, say where it is, go back with Backspace or a press, and open at the top again', async ({ page }) => {
		await start(page);
		await page.keyboard.press('a');
		await openShelf(page, /^Fuse\s*\d/);
		await expect(page.getByTestId('add-search')).toBeFocused();
		await page.getByTestId('add-family').filter({ hasText: /^MEGA fuse 32 V/ }).click();
		await expect(page.getByTestId('add-result').filter({ hasText: '150 A' })).toBeVisible();
		await expect(page.getByTestId('add-crumbs')).toHaveText(/All parts\s*\/\s*Fuse\s*\/\s*MEGA fuse 32 V/);
		await page.keyboard.press('Backspace');
		await expect(page.getByTestId('add-family').first()).toBeVisible();
		await page.getByTestId('add-family').filter({ hasText: /^MEGA fuse 32 V/ }).click();
		await page.getByTestId('add-top').click();
		await expect(page.getByTestId('add-crumbs')).toHaveCount(0);
		await expect(page.getByTestId('add-shelf').first()).toBeVisible();

		await openShelf(page, /^Fuse\s*\d/);
		await page.getByTestId('add-search').fill('mega');
		await page.keyboard.press('Escape');
		await page.keyboard.press('a');
		await expect(page.getByTestId('add-search')).toBeFocused();
		await expect(page.getByTestId('add-search')).toHaveValue('');
		await expect(page.getByTestId('add-crumbs')).toHaveCount(0);
		await expect(page.getByTestId('add-shelf').first()).toBeVisible();
	});

	test('should walk results with the arrows, and offer what was recent', async ({ page }) => {
		await start(page);
		await searchToAdd(page, 'ATO');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('ArrowRight');
		const active = await page.locator('[data-testid=add-result][data-active=true]').getAttribute('data-part-id');
		await page.keyboard.press('Enter');
		await page.keyboard.press('Enter');
		expect(Object.keys((await documentOf(page)).parts)).toEqual([active]);
		await page.getByTestId('add-button').click();
		await page.getByTestId('add-search').fill('');
		await expect(page.locator('[data-testid=add-panel]')).toContainText('Recent');
	});

	test('should add to the parts list only with the small action, and ask for one more the second time', async ({ page }) => {
		await start(page);
		await searchToAdd(page, 'smartshunt');
		const tile = page.getByTestId('add-result').first();
		await tile.hover();
		await tile.getByTestId('add-to-list').click();
		const id = (await tile.getAttribute('data-part-id')) as string;
		expect(await page.evaluate((part) => window.__yadori.document().parts[part]?.extraQuantity, id)).toBe(1);
		expect(Object.keys((await documentOf(page)).placements)).toHaveLength(0);
		await page.keyboard.press('Control+Enter');
		expect(await page.evaluate((part) => window.__yadori.document().parts[part]?.extraQuantity, id)).toBe(2);
	});

	test('should offer a part of their own when nothing matches, that can be wired, or an agent, or a plain box', async ({ page }) => {
		await start(page);
		await searchToAdd(page, 'zzz none');
		await expect(page.getByTestId('add-result')).toHaveCount(0);
		await expect(page.getByTestId('add-own')).toContainText('What does it connect with?');
		await expect(page.getByTestId('catalog-add-by-hand')).toContainText('zzz none');
		await page.getByText('Have a product link?').click();
		await expect(page.getByTestId('catalog-prompt')).toContainText('Add zzz none to my Yadori catalog');
		await page.getByTestId('add-own-start').filter({ hasText: 'DC load' }).click();
		await expect(page.getByTestId('add-panel')).toHaveCount(0);
		const placed = await documentOf(page);
		const [part] = Object.values(placed.parts);
		expect(part?.definition.name).toBe('zzz none');
		expect(part?.definition.ports?.map((port) => port.name)).toEqual(['+', '-']);
		await expect(page.getByTestId('stated-fact').filter({ hasText: 'Rated current' })).toBeVisible();
		await page.getByTestId('stated-fact-input').fill('4.5');
		await page.keyboard.press('Enter');
		const stated = await documentOf(page);
		expect(Object.values(stated.parts)[0]?.definition.behaviours?.[0]?.facts?.['ratedCurrent']?.value).toBe(4.5);
	});

	test('should let a plain box say what it connects with, and then wire', async ({ page }) => {
		await start(page);
		await searchToAdd(page, 'my lamp');
		await page.getByTestId('catalog-add-by-hand').click();
		const listed = Object.keys((await documentOf(page)).parts)[0] as string;
		await page.keyboard.press('Escape');
		await page.evaluate(([partId]) => {
			const hook = window.__yadori;
			hook.run('placement.add', { id: 'lamp', canvasId: hook.document().canvases[0]?.id, partId, x: 200, y: 200 });
			window.__yadoriCanvas.select([{ kind: 'placement', id: 'lamp' }]);
		}, [listed]);
		await expect(page.getByTestId('nothing-to-connect')).toBeVisible();
		await page.getByTestId('own-part-start').filter({ hasText: 'DC load' }).click();
		await expect(page.getByTestId('nothing-to-connect')).toHaveCount(0);
		const after = (await documentOf(page)).parts[listed];
		expect(after?.definition.name).toBe('my lamp');
		expect(after?.definition.ports).toHaveLength(2);
	});

	test('should find everyday loads, and say what is typical where versions are many', async ({ page }) => {
		await start(page);
		for (const [word, first] of [['light', /light/i], ['LED', /LED/], ['usb', /USB socket/], ['laptop', /Laptop/]] as const) {
			await searchToAdd(page, word);
			await expect(page.getByTestId('add-result').first()).toContainText(first);
			await page.keyboard.press('Escape');
		}
		await page.keyboard.press('a');
		await openShelf(page, /^Fuse\s*\d/);
		await expect(page.getByTestId('add-note')).toContainText('Go by the cable it protects');
		await page.getByTestId('add-family').filter({ hasText: /^MEGA fuse 32 V/ }).click();
		await expect(page.getByTestId('add-note')).toContainText('From 300 A it only stops a short circuit');
	});

	test('should land a part where a right click was', async ({ page }) => {
		await start(page);
		await page.evaluate(() => {
			window.__yadoriCanvas.shell.unfoldAll();
		});
		const canvas = await page.getByTestId('canvas').boundingBox();
		const at = { x: (canvas?.x ?? 0) + 500, y: (canvas?.y ?? 0) + 300 };
		await page.mouse.click(at.x, at.y, { button: 'right' });
		await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Add part…' }).click();
		await page.getByTestId('add-search').fill('mega fuse 150');
		await page.keyboard.press('Enter');
		const placed = await page.locator('[data-placement]').first().boundingBox();
		expect(Math.abs((placed?.x ?? 0) + (placed?.width ?? 0) / 2 - at.x)).toBeLessThan(12);
		await expect(page.getByTestId('drop-ghost')).toHaveCount(0);
	});

	test('should splice a part into a wire it lands on', async ({ page }) => {
		await openWith(page, SEEDED, { x: 40, y: 40, zoom: 0.5 });
		const canvas = canvasOn(page);
		await canvas.drag(await canvas.screen(350, 300), await canvas.screen(700, 330));
		await page.keyboard.press('Escape');
		const [runId] = Object.keys((await documentOf(page)).runs);
		const middle = await page.evaluate((id) => {
			const run = window.__yadoriCanvas.scene?.runById.get(id as string);
			const a = run?.drawn[1] ?? { x: 0, y: 0 };
			const b = run?.drawn[2] ?? a;
			return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
		}, runId);
		await searchToAdd(page, 'mega fuse 150');
		const tile = await page.getByTestId('add-result').first().boundingBox();
		const spot = await canvas.screen(middle.x, middle.y);
		await page.mouse.move((tile?.x ?? 0) + 40, (tile?.y ?? 0) + 40);
		await page.mouse.down();
		await page.mouse.move(spot.x, spot.y, { steps: 4 });
		await page.mouse.up();
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(2);
		await page.keyboard.press('Meta+z');
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(1);
	});

	test('should add from the parts list onto the list, as it has no canvas to place on', async ({ page }) => {
		await openWith(page, SEEDED);
		await page.getByTestId('parts-list-tab').click();
		await page.getByRole('button', { name: 'Add a part' }).first().click();
		await page.getByTestId('add-search').fill('smartshunt');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('add-panel')).toHaveCount(0);
		expect(await page.evaluate(() => Object.keys(window.__yadori.document().parts).some((id) => id.includes('smartshunt')))).toBe(true);
	});
});

test.describe('a wire let go on empty canvas', () => {
	test('should ask what it goes to, list what connects first, and land it connected as one Undo step', async ({ page }) => {
		await openWith(page, SEEDED, { x: 40, y: 40, zoom: 0.5 });
		const canvas = canvasOn(page);
		const port = await canvas.screen(350, 300);
		await canvas.drag(port, { x: port.x + 300, y: port.y - 120 });
		await expect(page.getByTestId('add-panel')).toBeVisible();
		await expect(page.getByTestId('add-search')).toBeFocused();
		await expect(page.getByTestId('connect-line')).toBeVisible();
		await expect(page.getByTestId('add-wire-note')).toContainText('DC power');

		// A water part isn't a choice, and asked for by name it says why
		await page.getByTestId('add-search').fill('inline water filter');
		await expect(page.getByTestId('add-result')).toHaveCount(0);
		await expect(page.getByTestId('add-refused')).toContainText("Doesn't connect to DC power");

		await page.getByTestId('add-search').fill('mega fuse 150');
		await page.keyboard.press('Enter');
		const placed = await documentOf(page);
		const [run] = Object.values(placed.runs);
		expect(run?.materialId).toBeNull();
		expect(run?.conductors[0]?.a.placementId).toBe('bat');
		expect(run?.conductors[0]?.b.portId).toBeDefined();
		await expect(page.getByTestId('material-chip')).toBeVisible();

		await page.keyboard.press('Meta+z');
		const undone = await documentOf(page);
		expect(Object.keys(undone.runs)).toHaveLength(0);
		expect(Object.keys(undone.placements)).toHaveLength(3);
	});

	test('should let the line go with Esc, or a press elsewhere, and leave nothing behind', async ({ page }) => {
		await openWith(page, SEEDED, { x: 40, y: 40, zoom: 0.5 });
		const canvas = canvasOn(page);
		const port = await canvas.screen(350, 300);
		await canvas.drag(port, { x: port.x + 300, y: port.y - 120 });
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('add-panel')).toHaveCount(0);
		await expect(page.getByTestId('connect-line')).toHaveCount(0);
		await canvas.drag(port, { x: port.x + 300, y: port.y - 120 });
		await expect(page.getByTestId('add-panel')).toBeVisible();
		await page.mouse.click(port.x - 200, port.y + 330);
		await expect(page.getByTestId('add-panel')).toHaveCount(0);
		await expect(page.getByTestId('connect-line')).toHaveCount(0);
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(0);
	});
});

test.describe('material on the connection', () => {
	async function wired(page: Page): Promise<string> {
		await openWith(page, SEEDED, { x: 40, y: 40, zoom: 0.5 });
		const canvas = canvasOn(page);
		await canvas.drag(await canvas.screen(350, 300), await canvas.screen(700, 330));
		const [id] = Object.keys((await documentOf(page)).runs);
		return id as string;
	}

	test('should stand a chip beside a new wire, with its length, that blocks nothing and picks nothing', async ({ page }) => {
		const id = await wired(page);
		const chip = page.getByTestId('material-chip');
		await expect(chip).toBeVisible();
		await expect(chip.getByTestId('material-chip-length')).toContainText('m');
		expect((await documentOf(page)).runs[id]?.materialId).toBeNull();

		// The next thing happens as if it weren't there
		const canvas = canvasOn(page);
		await canvas.drag(await canvas.screen(150, 300), await canvas.screen(820, 330));
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(2);
		expect((await documentOf(page)).runs[id]?.materialId).toBeNull();
		await page.keyboard.press('Escape');
		await expect(chip).toHaveCount(0);
	});

	test('should offer what is on the list to one press, and what is refused never', async ({ page }) => {
		const id = await wired(page);
		const chip = page.getByTestId('material-chip');
		await expect(chip.getByTestId('material-offer').filter({ hasText: 'Hose' })).toHaveCount(0);
		await chip.getByTestId('material-offer').first().click();
		await expect.poll(async () => (await documentOf(page)).runs[id]?.materialId).toBe('test/cable');
		await expect(chip).toHaveCount(0);
		await page.keyboard.press('Meta+z');
		await expect.poll(async () => (await documentOf(page)).runs[id]?.materialId).toBeNull();
	});

	test('should open the chooser with M, and from the chip, with the same guard', async ({ page }) => {
		const id = await wired(page);
		await page.keyboard.press('m');
		const menu = page.getByTestId('material-menu');
		await expect(menu).toBeVisible();
		await expect(menu).toContainText("don't carry");
		await page.keyboard.press('Escape');
		await page.getByTestId('material-more').click();
		await expect(menu).toBeVisible();
		await menu.getByRole('option').first().click();
		expect((await documentOf(page)).runs[id]?.materialId).not.toBeNull();
	});

	test('should set one material on many wires as one Undo step', async ({ page }) => {
		await openWith(page, SEEDED, { x: 40, y: 40, zoom: 0.5 });
		const canvas = canvasOn(page);
		await canvas.drag(await canvas.screen(350, 300), await canvas.screen(700, 330));
		await canvas.drag(await canvas.screen(150, 300), await canvas.screen(820, 330));
		const ids = Object.keys((await documentOf(page)).runs);
		await page.evaluate((runs) => {
			window.__yadoriCanvas.select(runs.map((id) => ({ kind: 'run' as const, id })));
		}, ids);
		await page.getByTestId('material-button').click();
		await page.getByTestId('material-menu').getByRole('option', { name: 'Cable 6 mm²' }).click();
		const set = await documentOf(page);
		expect(ids.map((id) => set.runs[id]?.materialId)).toEqual(['test/cable', 'test/cable']);
		await page.keyboard.press('Meta+z');
		const undone = await documentOf(page);
		expect(ids.map((id) => undone.runs[id]?.materialId)).toEqual([null, null]);
	});

	test('should draw undecided as a thin solid line, with no size, and count it in the parts list and the checks', async ({ page }) => {
		const id = await wired(page);
		await page.keyboard.press('Escape');
		const line = page.locator(`[data-run="${id}"] .canvas-run`);
		expect(await line.evaluate((element) => getComputedStyle(element).strokeDasharray)).toBe('none');
		await expect(page.locator(`[data-undecided="${id}"]`)).toBeAttached();
		await page.keyboard.press('c');
		await expect(page.getByTestId('checks-panel')).toContainText(/no (cable|material)/i);
		await page.getByTestId('parts-list-tab').click();
		await expect(page.getByText('connection has no material', { exact: false }).first()).toBeVisible();
	});
});

test.describe('what is drawn with', () => {
	test('should read in the words of a domain no pack brings', async ({ page }) => {
		await openWith(page, SEEDED, { x: 40, y: 40, zoom: 0.5 });
		await page.evaluate(() => {
			const pack = window.__yadori.catalog()[0];
			const sample = pack?.parts.find((part) => part.material != null);
			if (pack == null || sample?.material == null) {
				throw new Error('The catalog has nothing drawn with');
			}
			window.__yadori.setPacks([{ ...pack, parts: [{ ...sample, id: 'line', material: { ...sample.material, kind: 'air-line' } }], materialKinds: { 'air-line': { one: 'air line', many: 'air lines', article: 'an' } } }]);
		});
		const shelf = page.getByTestId('roll-shelf');
		await expect(shelf).toContainText('Air lines');
		await expect(shelf).toContainText('Add an air line');
		await expect(shelf).not.toContainText(/cable or hose|Cables and hoses/);
	});
});

test.describe('cables and hoses', () => {
	test('should hold one with a press, draw with it, and let go with Esc', async ({ page }) => {
		await openWith(page, SEEDED, { x: 40, y: 40, zoom: 0.5 });
		const canvas = canvasOn(page);
		await expect(page.getByTestId('roll-shelf')).toBeVisible();
		await holdRoll(page, 'test/cable');
		expect((await canvasState(page)).held).toBe('test/cable');
		await canvas.drag(await canvas.screen(350, 300), await canvas.screen(700, 330));
		await canvas.drag(await canvas.screen(150, 300), await canvas.screen(820, 330));
		const materials = Object.values((await documentOf(page)).runs).map((run) => run.materialId);
		expect(materials).toEqual(['test/cable', 'test/cable']);
		await page.keyboard.press('Escape');
		expect((await canvasState(page)).held).toBeUndefined();
	});

	test('should refuse a port a held hose cannot carry, with the reason', async ({ page }) => {
		await openWith(page, SEEDED, { x: 40, y: 40, zoom: 0.5 });
		const canvas = canvasOn(page);
		await holdRoll(page, 'test/hose');
		const port = await canvas.screen(350, 300);
		await page.mouse.move(port.x, port.y);
		await expect(page.getByTestId('refusal')).toContainText("Hose 12 mm doesn't carry DC power.");
	});

	test('should carry the spool and live length while drawing, and fold', async ({ page }) => {
		await openWith(page, SEEDED, { x: 40, y: 40, zoom: 0.5 });
		const canvas = canvasOn(page);
		const port = await canvas.screen(350, 300);
		await page.mouse.move(port.x, port.y);
		await page.mouse.down();
		await page.mouse.move(port.x + 180, port.y - 40, { steps: 6 });
		await expect(page.getByTestId('length-chip')).toContainText('m');
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await page.getByTestId('roll-shelf-toggle').click();
		await expect(page.locator('[data-testid=roll][data-material="test/cable"]')).toHaveCount(0);
		await page.getByTestId('roll-shelf-toggle').click();
		await expect(page.locator('[data-testid=roll][data-material="test/cable"]')).toBeVisible();
	});

	test('should bring a cable picked in the add panel to hand, and R brings back the last', async ({ page }) => {
		await start(page);
		await searchToAdd(page, 'H07V-K 25');
		await page.keyboard.press('Enter');
		expect((await canvasState(page)).held).toBe(CABLE_25);
		expect(Object.keys((await documentOf(page)).parts)).toContain(CABLE_25);
		await page.keyboard.press('Escape');
		expect((await canvasState(page)).held).toBeUndefined();
		await page.keyboard.press('r');
		await expect.poll(async () => (await canvasState(page)).held).toBe(CABLE_25);
	});

	test('should go to the shelf of what is drawn with when R has nothing to hold', async ({ page }) => {
		await start(page);
		await page.keyboard.press('r');
		await expect(page.getByTestId('add-panel')).toBeVisible();
		await expect(page.getByTestId('add-result').first()).toContainText(/AWG|mm²|hose/i);
	});
});

test.describe('suggested ratings, sizes and ports on a first small system', () => {
	/** A battery, a 300 A fuse and a small fan, through commands, nothing decided */
	async function fanBehindABigFuse(page: Page, fuse = 'electrical-eu/anl-fuse-300a'): Promise<void> {
		await start(page);
		await page.waitForFunction(() => window.__yadori.catalog().length > 2 && window.__yadoriCanvas != null);
		await page.evaluate((fusePart) => {
			const hook = window.__yadori;
			const canvasId = hook.document().canvases[0]?.id as string;
			const parts = new Map(hook.catalog().flatMap((pack) => pack.parts.map((part) => [part.id, { part, pack }] as const)));
			const place = (id: string, partId: string, x: number, y: number): void => {
				const found = parts.get(partId);
				hook.run('part.add', { id: partId, definition: { ...found?.part, artSvg: null }, origin: { packId: found?.pack.manifest.id, version: found?.pack.manifest.version } });
				hook.run('placement.add', { id, canvasId, partId, x, y });
			};
			place('b', 'electrical-eu/victron-lifepo4-12-100-smart', 100, 100);
			place('f', fusePart, 700, 100);
			place('m', 'electrical-eu/maxxair-maxxfan', 1100, 100);
			const wire = (id: string, a: [string, string], b: [string, string]): void => {
				hook.run('run.add', { id, canvasId, materialId: null, route: [{ x: 0, y: 0 }, { x: 800, y: 0 }], conductors: [{ a: { placementId: a[0], portId: a[1] }, b: { placementId: b[0], portId: b[1] } }] });
			};
			wire('r1', ['b', 'b-pos'], ['f', 'a']);
			wire('r2', ['f', 'b'], ['m', 'pos']);
			wire('r3', ['m', 'neg'], ['b', 'b-neg']);
		}, fuse);
	}

	test('should mark the rating the checks suggest here, with why, and none without one', async ({ page }) => {
		await fanBehindABigFuse(page, 'electrical-eu/anl-fuse');
		await page.keyboard.press('a');
		await openShelf(page, /^Fuse\s*\d/);
		await page.getByTestId('add-family').filter({ hasText: /^ANL fuse/ }).click();
		const marked = page.getByTestId('add-result').filter({ has: page.getByTestId('add-suggested') });
		await expect(marked).toHaveCount(1);
		await expect(marked).toContainText('35 A');
		expect(await marked.getAttribute('title')).toContain('decided by');
	});

	test('should say why a size that large, and what would take less, and not press it first', async ({ page }) => {
		await fanBehindABigFuse(page);
		await page.evaluate(() => {
			window.__yadoriCanvas.select([{ kind: 'run', id: 'r2' }]);
		});
		const why = page.getByTestId('suggestion-why');
		await expect(why).toContainText('Set by the fuse, not the 2.3 A it carries');
		await expect(why).toContainText('fuse of its own takes');
		await expect(page.getByTestId('accept-suggestion')).toBeVisible();
		await expect(page.getByTestId('material-offer').first()).not.toHaveClass(/bg-accent/);
	});

	test('should say whether it is the fuse or the cable to change', async ({ page }) => {
		await fanBehindABigFuse(page);
		const summaries = await page.evaluate(() => {
			const hook = window.__yadori;
			const cable = hook.catalog()[0]?.parts.find((part) => part.id === 'electrical-eu/h07v-k-1-5');
			hook.run('part.add', { id: 'thin', definition: cable, origin: null });
			hook.run('run.setMaterial', { id: 'r2', materialId: 'thin' });
			return hook.analysis()?.findings.map((finding) => finding.summary) ?? [];
		});
		expect(summaries.some((summary) => summary?.includes("It's the fuse to change: what's on this cable draws 2.3 A"))).toBe(true);
	});

	test('should keep ports with their signs out at rest on a part with nothing on it, and off one that is wired', async ({ page }) => {
		await fanBehindABigFuse(page);
		await page.evaluate(() => {
			window.__yadoriCanvas.select([]);
			const hook = window.__yadori;
			const canvasId = hook.document().canvases[0]?.id as string;
			const found = hook.catalog().flatMap((pack) => pack.parts).find((part) => part.id === 'electrical-eu/usb-socket');
			hook.run('part.add', { id: 'usb', definition: found, origin: null });
			hook.run('placement.add', { id: 'loose', canvasId, partId: 'usb', x: 100, y: 500 });
		});
		await page.mouse.move(5, 5);
		await expect(page.getByTestId('ports').getByTestId('port-sign')).toHaveCount(2);
	});

	test('should name and light the port to use when a wire is refused', async ({ page }) => {
		await start(page);
		await page.waitForFunction(() => window.__yadori.catalog().length > 2 && window.__yadoriCanvas != null);
		await page.evaluate(() => {
			const hook = window.__yadori;
			const canvasId = hook.document().canvases[0]?.id as string;
			const parts = new Map(hook.catalog().flatMap((pack) => pack.parts.map((part) => [part.id, { part, pack }] as const)));
			for (const [id, partId, x, y] of [['b', 'electrical-eu/victron-lifepo4-12-100-smart', 100, 100], ['h', 'gas-diesel/autoterm-air-2d', 800, 100]] as const) {
				const found = parts.get(partId);
				hook.run('part.add', { id: partId, definition: { ...found?.part, artSvg: null }, origin: { packId: found?.pack.manifest.id, version: found?.pack.manifest.version } });
				hook.run('placement.add', { id, canvasId, partId, x, y });
			}
		});
		// The sidebar has opened with the first part, so the view is set once it's settled
		await expect.poll(() => page.getByTestId('sidebar').getAttribute('aria-hidden')).toBe('false');
		await page.waitForTimeout(500);
		await page.evaluate(() => {
			window.__yadoriCanvas.setCamera({ x: 40, y: 40, zoom: 1 });
		});
		await page.waitForTimeout(150);
		const from = await portOn(page, 'electrical-eu/victron-lifepo4-12-100-smart', 'b-pos');
		const to = await portOn(page, 'gas-diesel/autoterm-air-2d', 'control');
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(to.x, to.y, { steps: 10 });
		await expect(page.getByTestId('refusal')).toContainText("DC power doesn't connect to Signal wire. Use Power +.");
		await expect(page.locator('.canvas-snap-halo')).toHaveCount(1);
		const line = await page.getByTestId('refusal').boundingBox();
		const canvas = await page.getByTestId('canvas').boundingBox();
		expect((line?.x ?? 0) + (line?.width ?? 0)).toBeLessThanOrEqual((canvas?.x ?? 0) + (canvas?.width ?? 0));
		await page.mouse.up();
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(0);
	});
});

test.describe('by keyboard alone', () => {
	test('should add, place, connect and choose a material without the pointer', async ({ page }) => {
		await start(page);
		await page.keyboard.press('a');
		await page.keyboard.type('lifepo4 12.8v/100ah');
		await page.keyboard.press('Enter');
		await page.keyboard.press('a');
		await page.keyboard.type('mega fuse 150');
		await page.keyboard.press('Enter');
		await page.keyboard.press('Shift+ArrowRight');
		expect(Object.keys((await documentOf(page)).placements)).toHaveLength(2);

		await page.keyboard.press('Meta+k');
		await page.getByTestId('command-palette-input').fill('connect victron');
		await expect(page.getByTestId('command-palette-item').filter({ hasText: /^Connect/ }).first()).toBeVisible();
		await page.keyboard.press('Enter');
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(1);

		await page.keyboard.press('m');
		await expect(page.getByTestId('material-menu')).toBeVisible();
		await page.keyboard.type('H07V-K 25');
		await page.keyboard.press('Enter');
		expect(Object.values((await documentOf(page)).runs)[0]?.materialId).toBe(CABLE_25);
	});
});

test.describe('walking from what is selected', () => {
	test('should connect from Cmd+K with one part selected', async ({ page }) => {
		await openWith(page, SEEDED, { x: 40, y: 40, zoom: 0.5 });
		await page.evaluate(() => {
			window.__yadoriCanvas.select([{ kind: 'placement', id: 'bat' }]);
		});
		await page.keyboard.press('Meta+k');
		await page.getByTestId('command-palette-input').fill('connect positive lamp plus');
		await page.keyboard.press('Enter');
		const [run] = Object.values((await documentOf(page)).runs);
		expect(run?.conductors[0]).toEqual({ a: { placementId: 'bat', portId: 'positive' }, b: { placementId: 'lamp', portId: 'plus' } });
		await page.keyboard.press('m');
		await expect(page.getByTestId('material-menu')).toBeVisible();
		await page.keyboard.press('Enter');
		expect(Object.values((await documentOf(page)).runs)[0]?.materialId).not.toBeNull();
	});
});
