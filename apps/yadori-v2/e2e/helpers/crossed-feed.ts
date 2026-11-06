import type { Page } from '@playwright/test';

/** One feed crossed between a battery and its busbars, from real catalog parts. Each fan behind it is wired right on its own. */
export async function openCrossedFeed(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
	await page.evaluate(() => {
		const hook = window.__yadori;
		const canvasId = hook.document().canvases[0]?.id as string;
		const definitions = new Map(hook.catalog().flatMap((pack) => pack.parts.map((part) => [part.id, { part, pack }] as const)));
		const placed: [string, string, number, number][] = [
			['battery', 'electrical-eu/liontron-lx-150', 80, 300],
			['fuse', 'electrical-eu/mega-fuse-60a', 520, 120],
			['bus-pos', 'electrical-eu/victron-busbar-150a-4p', 820, 120],
			['bus-neg', 'electrical-eu/victron-busbar-150a-4p', 820, 620],
			['fan-1', 'electrical-eu/maxxair-maxxfan', 1240, 60],
			['fan-2', 'electrical-eu/maxxair-maxxfan', 1240, 420],
			['fan-3', 'electrical-eu/maxxair-maxxfan', 1240, 780]
		];
		const THICK = 'electrical-eu/h07v-k-10';
		const THIN = 'electrical-eu/h07v-k-1-5';
		const wires: [string, string, [string, string], [string, string]][] = [
			['crossed-pos', THICK, ['fuse', 'b'], ['bus-neg', 't1']],
			['crossed-neg', THICK, ['battery', 'b-neg'], ['bus-pos', 't1']],
			['battery-fuse', THICK, ['battery', 'b-pos'], ['fuse', 'a']],
			...[1, 2, 3].flatMap((index): [string, string, [string, string], [string, string]][] => [
				[`fan-${String(index)}-pos`, THIN, ['bus-pos', `t${String(index + 1)}`], [`fan-${String(index)}`, 'pos']],
				[`fan-${String(index)}-neg`, THIN, [`fan-${String(index)}`, 'neg'], ['bus-neg', `t${String(index + 1)}`]]
			])
		];
		const partIds = new Set([...placed.map(([, partId]) => partId), THICK, THIN]);
		const parts = [...partIds].map((id) => {
			const found = definitions.get(id);
			if (found == null) {
				throw new Error(`No part ${id}`);
			}
			return { name: 'part.add', input: { id, definition: found.part, origin: { packId: found.pack.manifest.id, version: found.pack.manifest.version } } };
		});
		const [isOk, error] = hook.runAll([
			...parts,
			...placed.map(([id, partId, x, y]) => ({ name: 'placement.add', input: { id, canvasId, partId, x, y } })),
			...wires.map(([id, materialId, a, b]) => ({ name: 'run.add', input: { id, canvasId, materialId, conductors: [{ a: { placementId: a[0], portId: a[1] }, b: { placementId: b[0], portId: b[1] } }] } }))
		]);
		if (!isOk) {
			throw new Error(JSON.stringify(error));
		}
		window.__yadoriCanvas.shell.unfoldAll();
		window.__yadoriCanvas.zoomToFit(false);
	});
	await page.waitForFunction(() => (window.__yadori.analysis()?.findings.length ?? 0) > 0);
}
