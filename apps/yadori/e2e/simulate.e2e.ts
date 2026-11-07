import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openManyFindings } from './helpers/many-findings';

/** Readings in Simulate, and what it takes to see them */

async function atZoom(page: Page, zoom: number): Promise<void> {
	await page.evaluate((value) => {
		window.__yadoriCanvas.setCamera({ x: 30, y: 30, zoom: value });
	}, zoom);
	await page.waitForTimeout(250);
}

async function start(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
}

async function openExample(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
	await page.evaluate((text) => window.__yadori.load(text, null), readFileSync('fixtures/example-van.yadori', 'utf8'));
	await page.waitForFunction(() => (window.__yadori.analysis()?.findings.length ?? 0) > 0);
}

test.describe('simulate on the canvas', () => {
	test('should show readings only on what is live, or under the pointer, and keep switches off the values', async ({ page }) => {
		await openManyFindings(page);
		await atZoom(page, 0.45);
		await page.getByTestId('simulate-button').click();
		await expect(page.getByTestId('simulate-panel')).toBeVisible();
		await expect(page.getByTestId('simulate-value')).toHaveCount(0);

		await page.getByTestId('load-switch-pump').click();
		await expect(page.getByTestId('simulate-value').first()).toBeVisible();
		await expect(page.getByTestId('simulate-values')).not.toContainText(/(^|\s)~?0 A/);

		const overlaps = await page.evaluate(() => {
			const switches = [...document.querySelectorAll('[data-testid^=load-switch-]')].map((one) => one.getBoundingClientRect());
			const values = [...document.querySelectorAll('[data-testid=simulate-value]')].map((one) => one.getBoundingClientRect());
			return switches.filter((one) => values.some((value) => one.left < value.right && one.right > value.left && one.top < value.bottom && one.bottom > value.top)).length;
		});
		expect(overlaps).toBe(0);

		// Readings give way to each other and to names, as any label on the board does
		const collisions = await page.evaluate(() => {
			const boxes = (selector: string): DOMRect[] => [...document.querySelectorAll(selector)].map((one) => one.getBoundingClientRect());
			const touch = (a: DOMRect, b: DOMRect): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
			const values = boxes('[data-testid=simulate-value]');
			const names = boxes('[data-testid=part-name],[data-testid=tiny-part-name]');
			return values.filter((one, index) => values.slice(index + 1).some((other) => touch(one, other)) || names.some((name) => touch(one, name))).length;
		});
		expect(collisions).toBe(0);
	});
});

test.describe('simulate on a small system', () => {
	test('should say in one line what is needed to see readings, with the way to it', async ({ page }) => {
		await start(page);
		await page.evaluate(() => {
			const hook = window.__yadori;
			const canvasId = hook.document().canvases[0]?.id as string;
			const found = hook.catalog().flatMap((pack) => pack.parts.map((part) => ({ part, pack }))).find((one) => one.part.id === 'electrical-eu/victron-phoenix-12-800');
			if (found == null) {
				throw new Error('No inverter');
			}
			hook.runAll([
				{ name: 'part.add', input: { id: found.part.id, definition: found.part, origin: { packId: found.pack.manifest.id, version: found.pack.manifest.version } } },
				{ name: 'placement.add', input: { id: 'inverter', canvasId, partId: found.part.id, x: 400, y: 300 } }
			]);
			window.__yadoriCanvas.shell.unfoldAll();
			window.__yadoriCanvas.shell.toggleSimulate();
		});
		const panel = page.getByTestId('simulate-panel');
		await expect(panel.getByRole('heading', { name: 'Simulate' })).toBeVisible();
		await expect(panel.getByRole('heading', { name: 'Loads' })).toHaveCount(0);
		const needs = panel.getByTestId('simulate-needs');
		await expect(needs).toContainText('Switch something on');
		await needs.getByRole('button', { name: 'All on' }).click();
		await expect(panel.getByTestId('simulate-count')).toContainText('1 of 1 on');
		await expect(needs).toContainText('Readings need');
		await needs.getByTestId('simulate-needs-open').click();
		await expect(page.getByTestId('right-slot')).toHaveAttribute('data-panel', 'checks');
	});
});

test.describe('switches in Simulate', () => {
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
});
