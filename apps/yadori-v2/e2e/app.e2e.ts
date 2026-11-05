import { expect, test } from '@playwright/test';

test('should open the real app, edit through a command and undo', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));

	await page.goto('/');
	await page.waitForFunction(() => window.__yadori != null);
	await page.waitForFunction(() => window.__yadori.catalog().length > 0);

	const result = await page.evaluate(() => {
		const hook = window.__yadori;
		const pack = hook.catalog()[0];
		const definition = pack?.parts.find((part) => part.ports?.length);
		if (pack == null || definition == null) throw new Error('The sample pack has no part with ports');
		const origin = { packId: pack.manifest.id, version: pack.manifest.version };
		const canvasId = hook.document().canvases[0]?.id;
		hook.run('part.add', { id: 'battery', definition, origin });
		hook.run('placement.add', { id: 'first', canvasId, partId: 'battery', x: 100, y: 100 });
		return { placed: Object.keys(hook.document().placements), look: hook.analysis()?.looks['battery'] };
	});
	expect(result.placed).toEqual(['first']);
	expect(result.look?.isTrueScale).toBe(true);
	await expect(page.getByTestId('project-status')).toContainText('1 placed');

	const canvas = page.getByTestId('canvas');
	const world = page.getByTestId('canvas-world');
	const before = await world.getAttribute('transform');
	await canvas.hover();
	await page.mouse.wheel(40, 30);
	await expect.poll(() => world.getAttribute('transform')).not.toBe(before);

	await page.screenshot({ path: '.local/e2e/app.png' });

	const undone = await page.evaluate(() => {
		window.__yadori.undo();
		return Object.keys(window.__yadori.document().placements);
	});
	expect(undone).toEqual([]);
	await expect(page.getByTestId('project-status')).toContainText('0 placed');
	expect(errors).toEqual([]);
});
