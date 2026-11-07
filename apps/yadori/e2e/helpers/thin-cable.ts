import type { Page } from '@playwright/test';

async function start(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
}

/** A battery, a fuse and an inverter on a cable far too thin, from real catalog parts */
export async function seedThinCable(page: Page, materialId = 'electrical-eu/h07v-k-16'): Promise<void> {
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
