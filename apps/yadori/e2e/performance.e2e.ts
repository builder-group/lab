import { expect, test } from '@playwright/test';
import { buildStressProject, measureFrames, type TFrameStats } from './helpers/stress';

// The target: 60 fps panning with 500 placements and 1,000 runs, with real drawings
test('should pan and zoom a large project smoothly', async ({ page }) => {
	test.setTimeout(180_000);
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori != null && window.__yadori.catalog().length > 0);
	await page.waitForFunction(() => (window as unknown as { __yadoriCanvas?: unknown }).__yadoriCanvas != null);

	const timings = await page.evaluate(
		async ({ source }) => {
			const build = new Function(`return (${source})`)() as (options: { placements: number; runs: number }) => string;
			const text = build({ placements: 500, runs: 1000 });
			const startedAt = performance.now();
			const isLoaded = window.__yadori.load(text);
			const loadMs = performance.now() - startedAt;
			await new Promise((resolve) => setTimeout(resolve, 1500));
			return { isLoaded, loadMs: Math.round(loadMs), elements: document.querySelectorAll('[data-testid=canvas] *').length };
		},
		{ source: buildStressProject.toString() }
	);
	expect(timings.isLoaded).toBe(true);

	const measure = (mode: string, zoom: number, kind: 'pan' | 'zoom'): Promise<TFrameStats> =>
		page.evaluate(
			async ({ source, zoom: wanted, kind: motion }) => {
				const run = new Function(`return (${source})`)() as (duration: number, step: (frame: number) => void) => Promise<TFrameStats>;
				const cx = (window as unknown as { __yadoriCanvas: { setCamera: (camera: unknown) => void; panBy: (x: number, y: number) => void; zoomAt: (p: unknown, f: number) => void; $viewport: { value: { width: number; height: number } } } }).__yadoriCanvas;
				cx.setCamera({ x: -2000 * wanted, y: -2000 * wanted, zoom: wanted });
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
			{ source: measureFrames.toString(), zoom, kind }
		).then((stats) => {
			console.log(`${mode}: ${JSON.stringify(stats)}`);
			return stats;
		});

	console.log(`load: ${JSON.stringify(timings)}`);
	const fit = await measure('pan at fit (0.06)', 0.06, 'pan');
	const mid = await measure('pan at 0.25', 0.25, 'pan');
	const close = await measure('pan at 1.0', 1, 'pan');
	const zooming = await measure('zoom around 0.25', 0.25, 'zoom');
	await page.screenshot({ path: '.local/e2e/performance.png' });

	// Real pointer events while the rest of the project stays put
	const dragStats = async (mode: string, selectAll: boolean, zoom: number): Promise<TFrameStats> => {
		await page.evaluate((wanted) => {
			const cx = (window as unknown as { __yadoriCanvas: { setCamera: (camera: unknown) => void; select: (refs: unknown[]) => void; selectAll: () => void } }).__yadoriCanvas;
			cx.select([]);
			cx.setCamera({ x: 40, y: 40, zoom: wanted });
		}, zoom);
		await page.waitForTimeout(500);
		const box = await page.getByTestId('canvas').boundingBox();
		// The biggest parts in view first, pressed away from the top-right corner where a check pin sits, until a press takes a part and not a wire
		const parts = await page.evaluate(
			({ wanted, width, height }) => {
				const cx = (window as unknown as { __yadoriCanvas: { scene: { placements: { id: string; placement: { x: number; y: number }; shape: { width: number; height: number } }[] } } }).__yadoriCanvas;
				return [...cx.scene.placements]
					.map((item) => ({ id: item.id, area: item.shape.width * item.shape.height, x: item.placement.x + item.shape.width * 0.25, y: item.placement.y + item.shape.height * 0.75, startX: item.placement.x }))
					.filter((item) => 40 + item.x * wanted < width && 40 + item.y * wanted < height)
					.sort((a, c) => c.area - a.area)
					.slice(0, 40);
			},
			{ wanted: zoom, width: box?.width ?? 0, height: box?.height ?? 0 }
		);
		if (selectAll) {
			await page.keyboard.press('Meta+a');
		}
		let start = { x: 0, y: 0 };
		for (const part of parts) {
			start = { x: (box?.x ?? 0) + 40 + part.x * zoom, y: (box?.y ?? 0) + 40 + part.y * zoom };
			await page.mouse.move(start.x, start.y);
			await page.mouse.down();
			const gesture = await page.evaluate(() => (window as unknown as { __yadoriCanvas: { $gesture: { value: string } } }).__yadoriCanvas.$gesture.value);
			if (gesture === 'move') {
				break;
			}
			await page.mouse.up();
			// A wire took the press and opened its panel, which would cover the next candidate
			await page.keyboard.press('Escape');
			await page.waitForTimeout(100);
			if (selectAll) {
				await page.keyboard.press('Meta+a');
			}
			await page.waitForTimeout(400);
		}
		expect(await page.evaluate(() => (window as unknown as { __yadoriCanvas: { $gesture: { value: string } } }).__yadoriCanvas.$gesture.value)).toBe('move');
		// Parts overlap in this grid, so the one that moves is the one the press took
		const held = await page.evaluate(() => {
			const [ref] = (window as unknown as { __yadoriCanvas: { $selection: { value: { id: string }[] } } }).__yadoriCanvas.$selection.value;
			return { id: ref?.id as string, startX: window.__yadori.document().placements[ref?.id as string]?.x };
		});
		const recording = page.evaluate(`(${measureFrames.toString()})(2000, () => {})`) as Promise<TFrameStats>;
		for (let step = 0; step < 90; step++) {
			const offset = step * 2;
			await page.mouse.move(start.x + offset, start.y + offset / 2);
			await page.waitForTimeout(8);
		}
		const stats = await recording;
		const commitMs = await page.evaluate(async () => {
			const startedAt = performance.now();
			await new Promise((resolve) => setTimeout(resolve, 0));
			return performance.now() - startedAt;
		});
		const before = Date.now();
		await page.mouse.up();
		await page.waitForTimeout(50);
		const moved = await page.evaluate((id) => window.__yadori.document().placements[id]?.x, held.id);
		expect(moved).not.toBe(held.startX);
		console.log(`${mode}: ${JSON.stringify(stats)} commit about ${Date.now() - before - 50} ms (idle ${Math.round(commitMs)})`);
		await page.keyboard.press('Meta+z');
		await page.keyboard.press('Escape');
		return stats;
	};
	await dragStats('drag one part at 0.06', false, 0.06);
	await dragStats('drag one part at 0.25', false, 0.25);
	await dragStats('drag all at 0.06', true, 0.06);

	const editMs = await page.evaluate(() => {
		const startedAt = performance.now();
		window.__yadori.run('placement.move', { id: 'p0000', x: 5, y: 5 });
		return Math.round(performance.now() - startedAt);
	});
	console.log(`one edit with analysis: ${editMs} ms`);

	// Headless and test machines vary, so this guards against collapse. The numbers above are what to read.
	for (const stats of [fit, mid, close, zooming]) {
		expect(stats.fps).toBeGreaterThan(30);
	}
});
