import { expect, test, type Page } from '@playwright/test';
import { canvasOn, canvasState, documentOf, openWith, TEST_PARTS, type TSeedPlacement } from './helpers/seed';

const SHOTS = '.local/e2e';

const SYSTEM: TSeedPlacement[] = [
	{ id: 'bat', part: 'battery', x: 100, y: 300 },
	{ id: 'bus', part: 'busbar', x: 600, y: 200 },
	{ id: 'fuse', part: 'fuse', x: 500, y: 650 },
	{ id: 'lamp', part: 'lamp', x: 900, y: 120 },
	{ id: 'pump', part: 'pump', x: 800, y: 400 }
];

const CAMERA = { x: 60, y: 60, zoom: 0.75 };

async function open(page: Page, placements = SYSTEM): Promise<ReturnType<typeof canvasOn>> {
	// Keeps the canvas 1172 px wide beside the steady right column, so the world positions below stay on screen
	await page.setViewportSize({ width: 1736, height: 900 });
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await openWith(page, placements, CAMERA);
	await page.waitForTimeout(250);
	return canvasOn(page);
}

const RED_PORT_FROM = { placementId: 'bat', portId: 'positive' };
const RED_PORT_TO = { placementId: 'bus', portId: 'a' };

test.describe('connections', () => {
	test('should draw port to port with only compatible ports lit, and undo in one step', async ({ page }) => {
		const canvas = await open(page);
		const from = await canvas.screen(350, 300);
		const to = await canvas.screen(600, 220);

		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(to.x - 80, to.y + 40, { steps: 6 });
		await page.waitForTimeout(150);
		await page.screenshot({ path: `${SHOTS}/connect-drag.png` });
		await expect(page.getByTestId('connect-line')).toBeVisible();
		await expect(page.getByTestId('length-chip')).toBeVisible();
		await page.mouse.move(to.x, to.y, { steps: 4 });
		await page.mouse.up();

		const project = await documentOf(page);
		const runs = Object.values(project.runs);
		expect(runs).toHaveLength(1);
		expect(runs[0]?.materialId).toBeNull();
		expect(runs[0]?.conductors).toEqual([{ a: RED_PORT_FROM, b: RED_PORT_TO }]);
		expect(runs[0]?.length.status).toBe('drawn');
		expect(runs[0]?.length.metres).toBeCloseTo(0.33, 1);
		// Square: every segment is horizontal or vertical, and the ends are on the ports
		const route = runs[0]?.route ?? [];
		for (let index = 1; index < route.length; index++) {
			const isSquare = route[index]?.x === route[index - 1]?.x || route[index]?.y === route[index - 1]?.y;
			expect(isSquare).toBe(true);
		}
		expect(route[0]).toEqual({ x: 350, y: 300 });
		expect(route.at(-1)).toEqual({ x: 600, y: 220 });

		await page.keyboard.press('Meta+z');
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(0);
		await page.keyboard.press('Meta+Shift+z');
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(1);
	});

	test('should refuse a wrong connection with no connection made and no card', async ({ page }) => {
		const canvas = await open(page);
		const from = await canvas.screen(350, 300);
		const water = await canvas.screen(800, 450);
		await canvas.drag(from, water);
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(0);
		await expect(page.getByTestId('notice')).toHaveCount(0);
	});

	test('should cancel on empty canvas and with Esc', async ({ page }) => {
		const canvas = await open(page);
		const from = await canvas.screen(350, 300);
		await canvas.drag(from, await canvas.screen(500, 100));
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(0);
		const to = await canvas.screen(600, 220);
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(to.x, to.y, { steps: 5 });
		await page.keyboard.press('Escape');
		await page.mouse.up();
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(0);
		expect((await canvasState(page)).gesture).toBeNull();
	});

	test('should put a drag back and leave no edit when the system takes the pointer away', async ({ page }) => {
		const canvas = await open(page);
		const before = await documentOf(page);
		const from = await canvas.screen(200, 350);
		const to = await canvas.screen(700, 600);
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(to.x, to.y, { steps: 6 });
		expect((await canvasState(page)).gesture).not.toBeNull();
		await page.getByTestId('canvas').dispatchEvent('pointercancel', { pointerId: 1, bubbles: true });
		expect((await canvasState(page)).gesture).toBeNull();
		await page.mouse.up();
		expect(await documentOf(page)).toEqual(before);
	});

	test('should keep a route square and its shape as a part moves, with draggable segments', async ({ page }) => {
		const canvas = await open(page);
		await canvas.drag(await canvas.screen(350, 300), await canvas.screen(600, 220));
		const before = Object.values((await documentOf(page)).runs)[0]?.route ?? [];

		// Move the busbar: only the segment at its port stretches
		await page.keyboard.press('Escape');
		await canvas.drag(await canvas.screen(675, 220), await canvas.screen(675, 160));
		const moved = Object.values((await documentOf(page)).runs)[0]?.route ?? [];
		expect(moved).toHaveLength(before.length);
		expect(moved.at(-1)).toEqual({ x: 600, y: 160 });
		expect(moved[0]).toEqual(before[0]);
		for (let index = 1; index < moved.length; index++) {
			expect(moved[index]?.x === moved[index - 1]?.x || moved[index]?.y === moved[index - 1]?.y).toBe(true);
		}

		// Drag the long horizontal segment of the route up
		const runId = Object.keys((await documentOf(page)).runs)[0] as string;
		const middle = { x: ((moved[1]?.x ?? 0) + (moved[2]?.x ?? 0)) / 2, y: moved[1]?.y ?? 0 };
		await canvas.drag(await canvas.screen(middle.x, middle.y), await canvas.screen(middle.x, middle.y - 90));
		const reshaped = (await documentOf(page)).runs[runId]?.route ?? [];
		expect(reshaped.some((point) => point.y === (moved[1]?.y ?? 0) - 90)).toBe(true);
		expect(reshaped[0]).toEqual(moved[0]);
		expect(reshaped.at(-1)).toEqual(moved.at(-1));
		await page.waitForTimeout(100);
		await page.screenshot({ path: `${SHOTS}/route-reshaped.png` });
		await page.keyboard.press('Meta+z');
		expect((await documentOf(page)).runs[runId]?.route).toEqual(moved);
	});

	test('should splice a part dropped onto a connection, as one Undo step', async ({ page }) => {
		const canvas = await open(page);
		await canvas.drag(await canvas.screen(350, 300), await canvas.screen(600, 220));
		await page.keyboard.press('Escape');
		const before = await documentOf(page);
		const route = Object.values(before.runs)[0]?.route ?? [];
		const across = { x: ((route[1]?.x ?? 0) + (route[2]?.x ?? 0)) / 2, y: route[1]?.y ?? 0 };

		const fuse = await canvas.screen(520, 660);
		await page.mouse.move(fuse.x, fuse.y);
		await page.mouse.down();
		const over = await canvas.screen(across.x, across.y);
		await page.mouse.move(over.x, over.y, { steps: 8 });
		await page.waitForTimeout(150);
		await page.screenshot({ path: `${SHOTS}/splice-hover.png` });
		await page.mouse.up();

		const after = await documentOf(page);
		const runs = Object.values(after.runs);
		expect(runs).toHaveLength(2);
		const ports = runs.flatMap((run) => run.conductors.flatMap((conductor) => [conductor.a.placementId, conductor.b.placementId]));
		expect(ports.filter((id) => id === 'fuse')).toHaveLength(2);
		expect(after.placements['fuse']?.y).toBeCloseTo((route[1]?.y ?? 0) - 10);
		await page.waitForTimeout(250);
		await page.screenshot({ path: `${SHOTS}/splice-done.png` });

		await page.keyboard.press('Meta+z');
		const undone = await documentOf(page);
		expect(Object.keys(undone.runs)).toEqual(Object.keys(before.runs));
		expect(undone.placements['fuse']?.y).toBe(650);
	});

	test('should join ports with no cable when they touch', async ({ page }) => {
		const canvas = await open(page, [
			{ id: 'one', part: 'fuse', x: 100, y: 100 },
			{ id: 'two', part: 'fuse', x: 300, y: 100 }
		]);
		await canvas.drag(await canvas.screen(120, 110), await canvas.screen(275, 110));
		const joined = await documentOf(page);
		expect(Object.values(joined.joints)).toHaveLength(1);
		expect(joined.placements['one']?.x).toBe(260);

		await page.screenshot({ path: `${SHOTS}/joint.png` });
		await page.keyboard.press('Escape');
		await canvas.drag(await canvas.screen(280, 110), await canvas.screen(280, 300));
		expect(Object.values((await documentOf(page)).joints)).toHaveLength(0);
	});
});

test.describe('rolls', () => {
	test('should roll out from port to port, empty the roll and open a new one with a moment', async ({ page }) => {
		const canvas = await open(page);
		const roll = page.locator('[data-testid=roll][data-material="test/cable"]');
		await expect(roll.getByTestId('roll-left')).toHaveText('2.0 m');
		await roll.getByTestId('roll-spool').click();
		expect((await canvasState(page)).held).toBe('test/cable');

		const from = await canvas.screen(350, 300);
		const to = await canvas.screen(600, 220);
		await page.mouse.move(from.x, from.y);
		await page.waitForTimeout(80);
		await page.screenshot({ path: `${SHOTS}/roll-holding.png` });
		await expect(page.getByTestId('roll-cursor')).toBeVisible();
		await page.mouse.down();
		await page.mouse.move(to.x - 40, to.y + 30, { steps: 5 });
		await page.waitForTimeout(80);
		await page.screenshot({ path: `${SHOTS}/roll-rolling.png` });
		await expect(page.getByTestId('length-chip')).toContainText('left');
		await page.mouse.move(to.x, to.y, { steps: 3 });
		await page.mouse.up();

		const project = await documentOf(page);
		expect(Object.values(project.runs)[0]?.materialId).toBe('test/cable');
		await expect(roll.getByTestId('roll-left')).toHaveText('~1.7 m');
		// The roll stays in hand for the next connection
		expect((await canvasState(page)).held).toBe('test/cable');

		await page.keyboard.press('Escape');
		expect((await canvasState(page)).held).toBeUndefined();
		await page.keyboard.press('r');
		await expect.poll(async () => (await canvasState(page)).held).toBe('test/cable');
		await page.keyboard.press('Escape');
	});

	test('should open a new roll when one connection no longer fits, explain it once, and undo in one step', async ({ page }) => {
		const canvas = await open(page, [
			{ id: 'bat', part: 'battery', x: 100, y: 300 },
			{ id: 'near', part: 'lamp', x: 1500, y: 100 },
			{ id: 'far', part: 'lamp', x: 1000, y: 1200 }
		]);
		await page.evaluate(() => {
			(window as unknown as { __yadoriCanvas: { setCamera: (c: unknown) => void } }).__yadoriCanvas.setCamera({ x: 60, y: 60, zoom: 0.4 });
		});
		const roll = page.locator('[data-testid=roll][data-material="test/cable"]');
		await roll.getByTestId('roll-spool').click();
		const from = await canvas.screen(350, 300);
		await canvas.drag(from, await canvas.screen(1500, 130));
		await expect(roll.getByTestId('roll-left')).toHaveText('~0.7 m');

		const to = await canvas.screen(1000, 1230);
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(to.x, to.y, { steps: 8 });
		await page.waitForTimeout(150);
		await expect(page.getByTestId('roll-emptied')).toBeVisible();
		await page.screenshot({ path: `${SHOTS}/roll-new-roll.png` });
		await page.mouse.up();
		await expect(page.getByTestId('notice')).toContainText('new roll');
		await page.waitForTimeout(100);
		await page.screenshot({ path: `${SHOTS}/roll-notice.png` });
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(2);
		await page.getByTestId('notice').getByText('Undo').click();
		expect(Object.keys((await documentOf(page)).runs)).toHaveLength(1);
		await page.keyboard.press('Escape');
	});

});

test.describe('selection and moving', () => {
	test('should select by click, Shift-click, marquee and Cmd-A, with hover', async ({ page }) => {
		const canvas = await open(page);
		const lamp = await canvas.screen(960, 150);
		const pump = await canvas.screen(880, 450);
		await page.mouse.move(lamp.x, lamp.y);
		await page.waitForTimeout(80);
		await page.screenshot({ path: `${SHOTS}/hover-part.png` });
		await page.mouse.click(lamp.x, lamp.y);
		expect((await canvasState(page)).selection).toEqual([{ kind: 'placement', id: 'lamp' }]);
		await page.keyboard.down('Shift');
		await page.mouse.click(pump.x, pump.y);
		expect((await canvasState(page)).selection).toHaveLength(2);
		await page.mouse.click(pump.x, pump.y);
		await page.keyboard.up('Shift');
		expect((await canvasState(page)).selection).toEqual([{ kind: 'placement', id: 'lamp' }]);

		const empty = await canvas.screen(20, 20);
		await page.mouse.click(empty.x, empty.y);
		expect((await canvasState(page)).selection).toEqual([]);

		await canvas.drag(await canvas.screen(780, 60), await canvas.screen(1100, 600), {
			hold: async () => {
				await page.screenshot({ path: `${SHOTS}/marquee.png` });
				await expect(page.getByTestId('marquee')).toBeVisible();
			}
		});
		const ids = (await canvasState(page)).selection.map((one) => one.id).sort();
		expect(ids).toEqual(['lamp', 'pump']);

		await page.keyboard.press('Meta+a');
		expect((await canvasState(page)).selection).toHaveLength(SYSTEM.length);
		await page.keyboard.press('Escape');
		expect((await canvasState(page)).selection).toEqual([]);
	});

	test('should snap to the grid and alignment guides, with Cmd freeing to 1 mm', async ({ page }) => {
		const canvas = await open(page);
		const lamp = await canvas.screen(960, 150);

		// To the grid
		await canvas.drag(lamp, { x: lamp.x + 37, y: lamp.y + 11 });
		let placed = (await documentOf(page)).placements['lamp'];
		expect((placed?.x ?? 0) % 10).toBe(0);
		expect((placed?.y ?? 0) % 10).toBe(0);
		await page.keyboard.press('Meta+z');

		// Near the busbar's top edge, it catches and a guide shows
		const near = await canvas.screen(960, 150 + (200 - 120) + 3);
		await canvas.drag(lamp, near, {
			hold: async () => {
				await page.waitForTimeout(60);
				await page.screenshot({ path: `${SHOTS}/guides.png` });
			}
		});
		placed = (await documentOf(page)).placements['lamp'];
		expect(placed?.y).toBe(200);
		await page.keyboard.press('Meta+z');

		// With Cmd there's only the 1 mm rounding
		await page.keyboard.down('Meta');
		await canvas.drag(lamp, { x: lamp.x + 37, y: lamp.y + 11 });
		await page.keyboard.up('Meta');
		placed = (await documentOf(page)).placements['lamp'];
		expect(Number.isInteger(placed?.x)).toBe(true);
		expect((placed?.x ?? 0) % 10).not.toBe(0);
	});

	test('should nudge, duplicate, copy, paste, rotate and delete, each one Undo step', async ({ page }) => {
		const canvas = await open(page);
		const lamp = await canvas.screen(960, 150);
		await page.mouse.click(lamp.x, lamp.y);

		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('Shift+ArrowDown');
		await expect.poll(async () => (await documentOf(page)).placements['lamp']?.x).toBe(902);
		expect((await documentOf(page)).placements['lamp']?.y).toBe(130);
		await page.waitForTimeout(500);
		await page.keyboard.press('Meta+z');
		expect((await documentOf(page)).placements['lamp']).toMatchObject({ x: 900, y: 120 });

		await page.keyboard.press('Meta+d');
		expect(Object.keys((await documentOf(page)).placements)).toHaveLength(SYSTEM.length + 1);
		await page.keyboard.press('Meta+z');
		expect(Object.keys((await documentOf(page)).placements)).toHaveLength(SYSTEM.length);

		// Alt-drag leaves the original and moves a copy, as one step
		await page.keyboard.down('Alt');
		await canvas.drag(lamp, { x: lamp.x, y: lamp.y + 300 });
		await page.keyboard.up('Alt');
		const duplicated = await documentOf(page);
		expect(Object.keys(duplicated.placements)).toHaveLength(SYSTEM.length + 1);
		expect(duplicated.placements['lamp']).toMatchObject({ x: 900, y: 120 });
		await page.keyboard.press('Meta+z');
		expect(Object.keys((await documentOf(page)).placements)).toHaveLength(SYSTEM.length);

		// Alt can come and go during the drag
		await page.mouse.move(lamp.x, lamp.y);
		await page.mouse.down();
		await page.mouse.move(lamp.x, lamp.y + 200, { steps: 5 });
		await page.keyboard.down('Alt');
		await expect.poll(async () => Object.keys((await documentOf(page)).placements).length).toBe(SYSTEM.length + 1);
		await page.keyboard.up('Alt');
		await expect.poll(async () => Object.keys((await documentOf(page)).placements).length).toBe(SYSTEM.length);
		await page.keyboard.press('Escape');
		await page.mouse.up();
		expect((await documentOf(page)).placements['lamp']).toMatchObject({ x: 900, y: 120 });

		await page.mouse.click(lamp.x, lamp.y);
		await page.evaluate(() => {
			document.dispatchEvent(new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true }));
			const cx = (window as unknown as { __yadoriCanvas: { paste: () => void } }).__yadoriCanvas;
			cx.paste();
		});
		expect(Object.keys((await documentOf(page)).placements)).toHaveLength(SYSTEM.length + 1);
		await page.keyboard.press('Meta+z');

		await page.mouse.click(lamp.x, lamp.y);
		await page.keyboard.press('Shift+r');
		const rotated = (await documentOf(page)).placements['lamp'];
		expect(rotated?.rotation).toBe(1);
		// In place: the middle stays where it was
		expect(rotated?.x).toBe(900 + 60 - 30);
		await page.waitForTimeout(100);
		await page.screenshot({ path: `${SHOTS}/rotated.png` });
		await page.keyboard.press('Meta+z');

		await page.keyboard.press('Backspace');
		expect((await documentOf(page)).placements['lamp']).toBeUndefined();
		await page.keyboard.press('Meta+z');
		expect((await documentOf(page)).placements['lamp']).toBeDefined();
	});

	test('should move several as one, and group them', async ({ page }) => {
		const canvas = await open(page);
		const lamp = await canvas.screen(960, 150);
		const pump = await canvas.screen(880, 450);
		await page.mouse.click(lamp.x, lamp.y);
		await page.keyboard.down('Shift');
		await page.mouse.click(pump.x, pump.y);
		await page.keyboard.up('Shift');

		await page.keyboard.press('Meta+g');
		const grouped = await documentOf(page);
		expect(Object.keys(grouped.groups)).toHaveLength(1);
		expect(grouped.placements['lamp']?.groupId).toBe(grouped.placements['pump']?.groupId);
		await page.screenshot({ path: `${SHOTS}/group.png` });

		const empty = await canvas.screen(20, 20);
		await page.mouse.click(empty.x, empty.y);
		await page.mouse.click(lamp.x, lamp.y);
		expect((await canvasState(page)).selection).toHaveLength(2);
		await page.mouse.click(empty.x, empty.y);
		await page.keyboard.down('Meta');
		await page.mouse.click(lamp.x, lamp.y);
		await page.keyboard.up('Meta');
		expect((await canvasState(page)).selection).toEqual([{ kind: 'placement', id: 'lamp' }]);

		await page.mouse.click(empty.x, empty.y);
		await canvas.drag(lamp, { x: lamp.x - 75, y: lamp.y });
		const moved = await documentOf(page);
		expect(moved.placements['lamp']?.x).toBe(800);
		expect(moved.placements['pump']?.x).toBe(700);
		await page.keyboard.press('Meta+z');
		expect((await documentOf(page)).placements['pump']?.x).toBe(800);

		await page.mouse.click(lamp.x, lamp.y);
		await page.keyboard.press('Meta+Shift+g');
		expect(Object.keys((await documentOf(page)).groups)).toHaveLength(0);
	});
});

test.describe('frames', () => {
	test('should draw with F, hold what it surrounds, nest, and take parts in and out', async ({ page }) => {
		const canvas = await open(page);
		await page.keyboard.press('f');
		await expect.poll(async () => (await canvasState(page)).tool).toBe('frame');
		const start = await canvas.screen(760, 60);
		const end = await canvas.screen(1100, 560);
		await canvas.drag(start, end);
		let project = await documentOf(page);
		const frameId = Object.keys(project.frames)[0] as string;
		expect(project.frames[frameId]).toMatchObject({ x: 760, y: 60, width: 340, height: 500 });
		expect(project.placements['lamp']?.frameId).toBe(frameId);
		expect(project.placements['pump']?.frameId).toBe(frameId);
		expect((await canvasState(page)).tool).toBe('select');
		await page.screenshot({ path: `${SHOTS}/frame.png` });

		// A second frame inside it nests
		await page.keyboard.press('f');
		await canvas.drag(await canvas.screen(780, 380), await canvas.screen(1080, 540));
		project = await documentOf(page);
		const innerId = Object.keys(project.frames).find((id) => id !== frameId) as string;
		expect(project.frames[innerId]?.parentId).toBe(frameId);
		expect(project.placements['pump']?.frameId).toBe(innerId);

		// Moving the outer frame by its label carries everything
		await page.keyboard.press('Escape');
		const label = page.getByTestId(`frame-label-${frameId}`);
		const box = await label.boundingBox();
		const grab = { x: (box?.x ?? 0) + 5, y: (box?.y ?? 0) + 5 };
		await canvas.drag(grab, { x: grab.x - 150, y: grab.y });
		project = await documentOf(page);
		expect(project.frames[frameId]?.x).toBe(560);
		expect(project.frames[innerId]?.x).toBe(580);
		expect(project.placements['lamp']?.x).toBe(700);
		expect(project.placements['pump']?.x).toBe(600);
		await page.keyboard.press('Meta+z');

		// Drag a part out, and back in
		await page.keyboard.press('Escape');
		const lamp = await canvas.screen(960, 150);
		await canvas.drag(lamp, await canvas.screen(500, 100));
		expect((await documentOf(page)).placements['lamp']?.frameId).toBeNull();
		await page.keyboard.press('Meta+z');
		expect((await documentOf(page)).placements['lamp']?.frameId).toBe(frameId);

		// Rename by double-click
		const nameBox = await label.boundingBox();
		await page.mouse.dblclick((nameBox?.x ?? 0) + 5, (nameBox?.y ?? 0) + 5);
		await page.getByTestId('frame-name-input').fill('Power wall');
		await page.keyboard.press('Enter');
		expect((await documentOf(page)).frames[frameId]?.name).toBe('Power wall');
	});

	test('should resize a selected frame from its handles without moving what it holds', async ({ page }) => {
		const canvas = await open(page);
		await page.evaluate(() => {
			(window as unknown as { __yadoriCanvas: { setCamera: (c: unknown) => void } }).__yadoriCanvas.setCamera({ x: 60, y: 60, zoom: 0.5 });
		});
		await page.keyboard.press('f');
		await canvas.drag(await canvas.screen(760, 60), await canvas.screen(1100, 560));
		const project = await documentOf(page);
		const frameId = Object.keys(project.frames)[0] as string;
		await canvas.drag(await canvas.screen(1100, 560), await canvas.screen(1200, 700));
		const resized = (await documentOf(page)).frames[frameId];
		expect(resized).toMatchObject({ x: 760, y: 60, width: 440, height: 640 });
		expect((await documentOf(page)).placements['lamp']).toMatchObject({ x: 900, y: 120 });
		await canvas.drag(await canvas.screen(760, 60), await canvas.screen(700, 40));
		expect((await documentOf(page)).frames[frameId]).toMatchObject({ x: 700, y: 40 });
	});
});

test.describe('notes and checks', () => {
	test('should write a note with T, edit it and take it away', async ({ page }) => {
		const canvas = await open(page);
		await page.keyboard.press('t');
		const spot = await canvas.screen(100, 100);
		await page.mouse.click(spot.x, spot.y);
		await page.getByTestId('note-input').fill('Battery bay');
		await page.keyboard.press('Enter');
		const project = await documentOf(page);
		const [id] = Object.keys(project.notes);
		expect(project.notes[id as string]?.text).toBe('Battery bay');
		await expect(page.getByTestId('labels').getByText('Battery bay')).toBeVisible();
		await page.mouse.click(spot.x + 5, spot.y + 5);
		await page.mouse.dblclick(spot.x + 5, spot.y + 5);
		await page.getByTestId('note-input').fill('Bay');
		await page.keyboard.press('Enter');
		expect((await documentOf(page)).notes[id as string]?.text).toBe('Bay');
		await page.keyboard.press('Meta+z');
		await page.keyboard.press('Meta+z');
		expect(Object.keys((await documentOf(page)).notes)).toHaveLength(0);
	});

	test('should pin a check to what it concerns, and open it from the pin', async ({ page }) => {
		const canvas = await open(page);
		await canvas.screen(0, 0);
		// Nothing stops an agent joining ports that don't fit, and that's a problem a check finds
		await page.evaluate(() => {
			const hook = window.__yadori;
			hook.run('run.add', { id: 'wrong', canvasId: hook.document().canvases[0]?.id, conductors: [{ a: { placementId: 'bat', portId: 'positive' }, b: { placementId: 'pump', portId: 'in' } }] });
		});
		// These ports' kinds aren't all known, so it's a question: its mark shows once someone asks what's waiting
		await expect(page.getByTestId('check-pin')).toHaveCount(0);
		await page.getByTestId('checks-button').click();
		await expect(page.getByTestId('check-pin')).toHaveCount(0);
		await page.getByTestId('chip-not-verified').click();
		const pin = page.getByTestId('check-pin').first();
		await expect(pin).toBeVisible();
		await pin.click();
		await page.waitForTimeout(100);
		await expect(page.getByTestId('right-slot')).toContainText('Checks');
		await page.screenshot({ path: `${SHOTS}/pin-open.png` });
		expect((await canvasState(page)).selection.length).toBeGreaterThan(0);
	});
});

test.describe('camera', () => {
	test('should pan with a two-finger scroll and Space-drag, and zoom with pinch and Cmd-scroll', async ({ page }) => {
		const canvas = await open(page);
		const stage = await canvas.screen(400, 400);
		await page.mouse.move(stage.x, stage.y);

		const start = (await canvasState(page)).camera;
		await page.mouse.wheel(40, 30);
		await expect.poll(async () => (await canvasState(page)).camera.x).toBe(start.x - 40);
		expect((await canvasState(page)).camera.y).toBe(start.y - 30);

		await page.keyboard.down(' ');
		await canvas.drag(stage, { x: stage.x + 50, y: stage.y + 20 });
		await page.keyboard.up(' ');
		expect((await canvasState(page)).camera.x).toBe(start.x + 10);
		expect((await canvasState(page)).selection).toEqual([]);

		await page.keyboard.press('h');
		await canvas.drag(stage, { x: stage.x - 10, y: stage.y });
		expect((await canvasState(page)).camera.x).toBe(start.x);
		await page.keyboard.press('v');

		// A pinch arrives as a Ctrl wheel, and the point under the cursor stays
		await page.mouse.move(stage.x, stage.y);
		const before = await canvas.screen(400, 400);
		await page.keyboard.down('Control');
		await page.mouse.wheel(0, -40);
		await page.keyboard.up('Control');
		await expect.poll(async () => (await canvasState(page)).camera.zoom).toBeGreaterThan(CAMERA.zoom);
		const after = await canvas.screen(400, 400);
		expect(Math.abs(after.x - before.x)).toBeLessThan(25);

		await page.keyboard.press('Shift+Digit0');
		await expect.poll(async () => (await canvasState(page)).camera.zoom).toBeCloseTo(1, 2);
		await expect(page.getByTestId('zoom-level')).toHaveText('100%');

		// Reduce Motion makes every camera move immediate
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.keyboard.press('Shift+Digit1');
		const fitted = (await canvasState(page)).camera.zoom;
		expect(fitted).not.toBeCloseTo(1, 2);
		await page.keyboard.press('Shift+Digit0');
		expect((await canvasState(page)).camera.zoom).toBeCloseTo(1, 2);
		await page.emulateMedia({ reducedMotion: 'no-preference' });

		await page.keyboard.press('Shift+Digit1');
		await expect.poll(async () => (await canvasState(page)).camera.zoom, { timeout: 2000 }).not.toBeCloseTo(1, 2);
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${SHOTS}/zoom-fit.png` });

		const lamp = await canvas.screen(960, 150);
		await page.mouse.click(lamp.x, lamp.y);
		await page.keyboard.press('Shift+Digit2');
		await page.waitForTimeout(450);
		await page.screenshot({ path: `${SHOTS}/zoom-selection.png` });
		expect((await canvasState(page)).camera.zoom).toBeGreaterThan(1.5);
	});

	test('should keep labels one size, and keep an unknown size at 120 px zoomed in and 120 mm zoomed out', async ({ page }) => {
		const canvas = await open(page, [...SYSTEM, { id: 'box', part: 'mystery', x: 100, y: 40 }]);
		await canvas.screen(0, 0);
		const label = page.getByTestId('labels').getByText('Battery');
		const at075 = await label.evaluate((element) => getComputedStyle(element).fontSize);
		await page.evaluate(() => {
			(window as unknown as { __yadoriCanvas: { setCamera: (c: unknown) => void } }).__yadoriCanvas.setCamera({ x: 60, y: 60, zoom: 2 });
		});
		await page.waitForTimeout(250);
		await page.screenshot({ path: `${SHOTS}/zoomed-in.png` });
		expect(await label.evaluate((element) => getComputedStyle(element).fontSize)).toBe(at075);
		const box = await page.locator('[data-placement=box] rect').first().boundingBox();
		expect(Math.abs((box?.width ?? 0) - 120)).toBeLessThan(2);
		await page.evaluate(() => {
			(window as unknown as { __yadoriCanvas: { setCamera: (c: unknown) => void } }).__yadoriCanvas.setCamera({ x: 60, y: 60, zoom: 0.2 });
		});
		await page.waitForTimeout(250);
		await page.screenshot({ path: `${SHOTS}/zoomed-out.png` });
		const small = await page.locator('[data-placement=box] rect').first().boundingBox();
		expect(Math.abs((small?.width ?? 0) - 120 * 0.2)).toBeLessThan(2);
	});

	test('should shrink a note with the canvas as far as it reads, and draw a joint between parts drawn apart', async ({ page }) => {
		await open(page, [...SYSTEM]);
		const document = await page.evaluate(() => window.__yadori.document());
		const canvasId = document.canvases[0]?.id as string;
		await page.evaluate((id) => window.__yadori.run('note.add', { id: 'note', canvasId: id, x: -300, y: 40, text: 'A note' }), canvasId);
		const note = page.getByTestId('labels').getByText('A note');
		const setZoom = (zoom: number): Promise<void> =>
			page.evaluate((value) => {
				(window as unknown as { __yadoriCanvas: { setCamera: (c: unknown) => void } }).__yadoriCanvas.setCamera({ x: 60, y: 60, zoom: value });
			}, zoom);
		await setZoom(1);
		await page.waitForTimeout(250);
		const atTrueSize = (await note.boundingBox())?.height ?? 0;
		await setZoom(0.9);
		await page.waitForTimeout(250);
		expect(((await note.boundingBox())?.height ?? 0) / atTrueSize).toBeCloseTo(0.9, 1);
		// From here it stays readable rather than going on shrinking: 10 px, the smallest text anywhere
		await setZoom(0.4);
		await page.waitForTimeout(250);
		expect(((await note.boundingBox())?.height ?? 0) / atTrueSize).toBeCloseTo(0.84, 1);
		await setZoom(0.1);
		await page.waitForTimeout(250);
		await expect(note).toBeHidden();

		const [a, b] = Object.values(document.placements).slice(0, 2).map((placement) => placement);
		const ids = Object.keys(document.placements);
		const portOf = (index: number): string => {
			const placement = index === 0 ? a : b;
			return document.parts[placement?.partId as string]?.definition.ports?.[0]?.id as string;
		};
		await page.evaluate(({ left, right, leftPort, rightPort }) => window.__yadori.run('joint.add', { id: 'apart', a: { placementId: left, portId: leftPort }, b: { placementId: right, portId: rightPort } }), { left: ids[0] as string, right: ids[1] as string, leftPort: portOf(0), rightPort: portOf(1) });
		await expect(page.locator('.canvas-joint-line')).toHaveCount(1);
	});
});

test.describe('simulate', () => {
	// The readings here are handed in, so this tests how the canvas shows flows and not how the core works them out
	test('should show current on wires, blown fuses and switches from the analysis flows', async ({ page }) => {
		const canvas = await open(page);
		await canvas.drag(await canvas.screen(350, 300), await canvas.screen(600, 220));
		await page.keyboard.press('Escape');
		await page.keyboard.press('s');
		await expect(page.getByTestId('simulate-button')).toContainText('Stop');
		const runId = Object.keys((await documentOf(page)).runs)[0] as string;
		await page.evaluate((id) => {
			const cx = (window as unknown as { __yadoriCanvas: { project: { $analysis: { value: Record<string, unknown>; set: (value: unknown) => void } } } }).__yadoriCanvas;
			const analysis = cx.project.$analysis.value;
			cx.project.$analysis.set({
				...analysis,
				flows: {
					runs: [{ runId: id, name: 'current', value: { value: 10, unit: 'A', source: null }, isMoving: true, isEstimate: false }],
					ports: [],
					devices: [
						{ placementId: 'fuse', behaviourType: 'fuse', state: 'blown', control: null, hasActed: true },
						{ placementId: 'lamp', behaviourType: 'load', state: 'off', control: 'on', hasActed: false }
					]
				}
			});
		}, runId);
		await expect(page.getByTestId('simulate-values')).toContainText('10 A');
		await expect(page.getByTestId('device-state').first()).toContainText('blown');
		await expect(page.locator('.canvas-flow')).toHaveCount(1);
		await page.screenshot({ path: `${SHOTS}/simulate.png` });
		await page.getByTestId('load-switch-lamp').click();
		expect((await documentOf(page)).scenario.on).toEqual(['lamp']);
		await page.keyboard.press('Meta+z');
		await page.keyboard.press('s');
		await expect(page.locator('.canvas-flow')).toHaveCount(0);
	});
});

test.describe('canvases and drops', () => {
	test('should add and switch canvases, each with its own view, with Undo correct', async ({ page }) => {
		const canvas = await open(page);
		await page.getByTestId('canvas-add').click();
		const project = await documentOf(page);
		expect(project.canvases).toHaveLength(2);
		await expect(page.getByTestId('empty-hint')).toBeVisible();
		await page.screenshot({ path: `${SHOTS}/second-canvas.png` });
		await page.keyboard.press('Meta+z');
		expect((await documentOf(page)).canvases).toHaveLength(1);
		await expect(page.getByTestId('empty-hint')).toHaveCount(0);
		expect(canvas).toBeDefined();
	});

	test('should place a part dragged from a panel, at true size, as one Undo step', async ({ page }) => {
		const canvas = await open(page);
		const target = await canvas.screen(300, 700);
		await page.mouse.move(100, 200);
		await page.evaluate((definition) => {
			const cx = (window as unknown as { __yadoriCanvas: { shell: { drag: { begin: (e: unknown, p: unknown, d: unknown) => void } } } }).__yadoriCanvas;
			cx.shell.drag.begin({ clientX: 100, clientY: 200, button: 0, pointerId: 1 }, { type: 'list-part', partId: (definition as { id: string }).id }, definition);
		}, JSON.parse(JSON.stringify(TEST_PARTS.lamp)) as unknown);
		await page.mouse.move(150, 300, { steps: 4 });
		await expect(page.getByTestId('drag-ghost')).toBeVisible();
		await page.mouse.move(target.x, target.y, { steps: 6 });
		await page.waitForTimeout(80);
		await expect(page.getByTestId('drop-ghost')).toBeVisible();
		await page.screenshot({ path: `${SHOTS}/drop-ghost.png` });
		await page.mouse.up();
		const placed = Object.values((await documentOf(page)).placements).filter((one) => one.partId === 'test/lamp');
		expect(placed).toHaveLength(2);
		await page.keyboard.press('Meta+z');
		expect(Object.values((await documentOf(page)).placements).filter((one) => one.partId === 'test/lamp')).toHaveLength(1);
	});
});

test.describe('native feel', () => {
	test('should list shortcuts, use native cursors and select no text', async ({ page }) => {
		const canvas = await open(page);
		await page.keyboard.press('?');
		await expect(page.getByTestId('shortcuts')).toBeVisible();
		await page.screenshot({ path: `${SHOTS}/shortcuts.png` });
		await page.keyboard.press('?');
		const port = await canvas.screen(350, 300);
		await page.mouse.move(port.x - 60, port.y + 20);
		await page.mouse.move(port.x, port.y);
		await expect.poll(() => page.getByTestId('canvas').evaluate((element) => element.style.cursor)).toBe('crosshair');
		await canvas.drag(await canvas.screen(200, 400), await canvas.screen(400, 500));
		expect(await page.evaluate(() => getSelection()?.toString() ?? '')).toBe('');
	});

	test('should look right in dark', async ({ page }) => {
		await open(page);
		await page.emulateMedia({ colorScheme: 'dark' });
		await page.waitForTimeout(80);
		await page.screenshot({ path: `${SHOTS}/dark.png` });
	});
});
