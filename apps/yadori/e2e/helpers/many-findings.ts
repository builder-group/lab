import type { Page } from '@playwright/test';

/**
 * A project with many findings, from real catalog parts: a battery feeding loads over thin cable with too large a fuse, most
 * lengths unconfirmed, and a water line. It's for what must stay readable when a lot is wrong.
 */
export async function openManyFindings(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
	await page.evaluate(() => {
		const hook = window.__yadori;
		const canvasId = hook.document().canvases[0]?.id as string;
		const definitions = new Map(hook.catalog().flatMap((pack) => pack.parts.map((part) => [part.id, { part, pack }] as const)));
		const add = new Set<string>();
		const commands: { name: string; input: unknown }[] = [];
		const place = (id: string, partId: string, x: number, y: number): void => {
			add.add(partId);
			commands.push({ name: 'placement.add', input: { id, canvasId, partId, x, y } });
		};
		const THIN = 'electrical-eu/h07v-k-2-5';
		const THICK = 'electrical-eu/h07v-k-25';
		const HOSE = 'water-eu/reliance-hose-12';
		add.add(THIN).add(THICK).add(HOSE);
		const wire = (id: string, materialId: string | null, a: [string, string], b: [string, string]): void => {
			commands.push({ name: 'run.add', input: { id, canvasId, materialId, conductors: [{ a: { placementId: a[0], portId: a[1] }, b: { placementId: b[0], portId: b[1] } }] } });
		};

		place('battery', 'electrical-eu/victron-lifepo4-12-100-smart', 80, 520);
		place('main-fuse', 'electrical-eu/mega-fuse-32v', 480, 360);
		place('bus-pos', 'electrical-eu/victron-busbar-150a-4p', 760, 340);
		place('bus-pos-2', 'electrical-eu/victron-busbar-150a-4p', 1060, 340);
		place('bus-neg', 'electrical-eu/victron-busbar-150a-4p', 760, 980);
		place('inverter', 'electrical-eu/victron-phoenix-12-800', 1460, 280);
		place('charger', 'electrical-eu/victron-smartsolar-100-30', 1460, 680);
		place('dcdc', 'electrical-eu/victron-orion-tr-smart-12-12-30', 1460, 960);
		place('pump', 'water-eu/shurflo-4008-101-e65', 760, 1320);
		place('pump-2', 'water-eu/shurflo-4008-101-e65', 1180, 1320);
		place('filter', 'water-eu/yachticon-inline-65340', 300, 1320);
		for (let index = 0; index < 6; index++) {
			place(`fuse-${String(index)}`, 'electrical-eu/ato-blade-fuse', 720 + index * 110, 120);
		}
		wire('w-main-a', THICK, ['battery', 'b-pos'], ['main-fuse', 'a']);
		wire('w-main-b', THICK, ['main-fuse', 'b'], ['bus-pos', 't1']);
		wire('w-link', THIN, ['bus-pos', 't4'], ['bus-pos-2', 't1']);
		wire('w-neg', THICK, ['battery', 'b-neg'], ['bus-neg', 't1']);
		wire('w-inv-pos', THIN, ['bus-pos-2', 't4'], ['inverter', 'dc-pos']);
		wire('w-inv-neg', THIN, ['bus-neg', 't4'], ['inverter', 'dc-neg']);
		wire('w-charger-pos', THIN, ['bus-pos-2', 't3'], ['charger', 'bat-pos']);
		wire('w-charger-neg', THIN, ['bus-neg', 't3'], ['charger', 'bat-neg']);
		wire('w-dcdc-pos', null, ['bus-pos-2', 't2'], ['dcdc', 'in-pos']);
		wire('w-dcdc-neg', null, ['bus-neg', 't2'], ['dcdc', 'in-neg']);
		for (let index = 0; index < 6; index++) {
			wire(`w-fuse-${String(index)}`, THIN, [index < 3 ? 'bus-pos' : 'bus-pos-2', index < 3 ? 't2' : 't1'], [`fuse-${String(index)}`, 'a']);
		}
		wire('w-pump-pos', THIN, ['fuse-1', 'b'], ['pump', 'pos']);
		wire('w-pump-neg', THIN, ['bus-neg', 't1'], ['pump', 'neg']);
		wire('w-pump-2-pos', THIN, ['fuse-4', 'b'], ['pump-2', 'pos']);
		wire('w-pump-2-neg', THIN, ['bus-neg', 't4'], ['pump-2', 'neg']);
		wire('h-in', HOSE, ['filter', 'out'], ['pump', 'in']);
		wire('h-out', HOSE, ['pump', 'out'], ['pump-2', 'in']);

		const parts = [...add].map((id) => {
			const found = definitions.get(id);
			if (found == null) {
				throw new Error(`No part ${id}`);
			}
			return { name: 'part.add', input: { id, definition: found.part, origin: { packId: found.pack.manifest.id, version: found.pack.manifest.version } } };
		});
		const [isOk, error] = hook.runAll([...parts, ...commands]);
		if (!isOk) {
			throw new Error(JSON.stringify(error));
		}
		window.__yadoriCanvas.shell.unfoldAll();
		window.__yadoriCanvas.zoomToFit(false);
	});
	await page.waitForFunction(() => (window.__yadori.analysis()?.findings.length ?? 0) > 0);
}
