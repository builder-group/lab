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

	// Headless and test machines vary, so this guards against collapse. The numbers above are what to read.
	for (const stats of [fit, mid, close, zooming]) {
		expect(stats.fps).toBeGreaterThan(30);
	}
});
