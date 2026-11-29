import { editor, expect, isKernel, sidebar, test } from './test';

/*
 * Performance budgets for long pages on the editor kernel, run on demand since timings are noisy while other work
 * runs: `KIOKU_PERF=1 VITE_KIOKU_EDITOR=kernel pnpm e2e perf`. It prints what it measured. The budgets are the
 * measurements on the dev build with about 1.5× headroom; a run above one fails.
 */

// eslint-disable-next-line turbo/no-undeclared-env-vars
const isPerf = process.env['KIOKU_PERF'] === '1';
test.skip(!isPerf || !isKernel, 'Run with KIOKU_PERF=1 and VITE_KIOKU_EDITOR=kernel');

const BLOCKS = 5000;

/** Milliseconds, on the Vite dev build in WebKit */
const BUDGET = {
	firstPaint: 1500,
	interactive: 1500,
	keyP50: 16,
	keyP95: 33,
	save: 60
};

/**
 * A page of `BLOCKS` top-level blocks as a long journal or project page has them: text with marks, headings, lists,
 * to-dos, quotes, code, a page link and a date in one block of twenty, and a table now and then
 */
function longPage(): string {
	const blocks: string[] = [];
	for (let i = 0; blocks.length < BLOCKS; i++) {
		const n = String(i);
		switch (i % 20) {
			case 0:
				blocks.push(`## Section ${n}`);
				break;
			case 5:
				blocks.push(`- [ ] Follow up on item ${n}`);
				break;
			case 6:
				blocks.push(`- Point ${n} with **bold** words`);
				break;
			case 9:
				blocks.push(`> A quote to remember, number ${n}`);
				break;
			case 13:
				blocks.push('```ts\n' + `const value${n} = ${n};\n` + '```');
				break;
			case 17:
				blocks.push(
					i % 200 === 17 ? `| Day | Count |\n| --- | --- |\n| ${n} | ${n} |` : `1. Step ${n}`
				);
				break;
			case 3:
				blocks.push(
					`Paragraph ${n} talks about the [[Garden plan]] and *the* weather on @2026-12-02.`
				);
				break;
			default:
				blocks.push(`Paragraph ${n} talks about the garden, the beds and *the* weather today.`);
		}
	}
	return `${blocks.join('\n\n')}\n`;
}

function percentile(values: readonly number[], p: number): number {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))] ?? 0;
}

test.describe('performance', () => {
	test('should open, type in and save a 5,000-block page within its budgets', async ({
		page,
		workspace
	}) => {
		test.slow();
		const text = longPage();
		await workspace.write('Long.md', text);
		workspace.commit();
		await workspace.open(page);
		const button = sidebar(page).getByRole('button', { name: 'Long', exact: true });
		await expect(button).toBeVisible();

		// Open: from the click to the first block shown, and to an editable page holding every block
		const open = await button.evaluate(async (element, count) => {
			const start = performance.now();
			let firstPaint = 0;
			(element as HTMLElement).click();
			return new Promise<{ firstPaint: number; interactive: number }>((resolve) => {
				const check = (): void => {
					const root = document.querySelector('.kioku-kernel .ProseMirror');
					if (firstPaint === 0 && root?.querySelector('.kk-block') != null) {
						firstPaint = performance.now() - start;
					}
					const isReady =
						root?.getAttribute('contenteditable') === 'true' && root.childElementCount >= count;
					if (isReady) {
						resolve({ firstPaint, interactive: performance.now() - start });
					} else {
						requestAnimationFrame(check);
					}
				};
				requestAnimationFrame(check);
			});
		}, BLOCKS);

		// Typing in the middle of the page: each key's time to the frame showing it
		// Block 2,501 is a plain paragraph, see `longPage`
		const middle = editor(page).getByText('Paragraph 2501 talks');
		await middle.scrollIntoViewIfNeeded();
		await middle.click();
		await page.keyboard.press('End');
		await page.evaluate(() => {
			const times: number[] = [];
			const saves: number[] = [];
			Object.assign(window, { kiokuPerf: { times, saves } });
			new PerformanceObserver((list) => {
				for (const entry of list.getEntriesByName('kioku-kernel-save')) {
					saves.push(entry.duration);
				}
			}).observe({ type: 'measure', buffered: false });
			document.addEventListener(
				'keydown',
				(event) => {
					const start = event.timeStamp;
					requestAnimationFrame(() => times.push(performance.now() - start));
				},
				true
			);
		});
		const typed = ' and the soil is warm today';
		for (const key of typed) {
			await page.keyboard.type(key);
			// About a fast typist's pace, so saves run between keys as they would
			await page.waitForTimeout(60);
		}
		await expect
			.poll(() => workspace.read('Long.md'), { timeout: 10_000 })
			.toContain(`weather today.${typed}`);
		const { times, saves } = await page.evaluate(
			() => (window as unknown as { kiokuPerf: { times: number[]; saves: number[] } }).kiokuPerf
		);

		const measured = {
			firstPaint: Math.round(open.firstPaint),
			interactive: Math.round(open.interactive),
			keyP50: Math.round(percentile(times, 50) * 10) / 10,
			keyP95: Math.round(percentile(times, 95) * 10) / 10,
			save: Math.round(percentile(saves, 50) * 10) / 10,
			saves: saves.length
		};
		console.log(
			`kioku perf, ${String(BLOCKS)} blocks:`,
			JSON.stringify(measured),
			'budget',
			JSON.stringify(BUDGET)
		);
		expect(saves.length).toBeGreaterThan(0);
		expect(measured.firstPaint).toBeLessThanOrEqual(BUDGET.firstPaint);
		expect(measured.interactive).toBeLessThanOrEqual(BUDGET.interactive);
		expect(measured.keyP50).toBeLessThanOrEqual(BUDGET.keyP50);
		expect(measured.keyP95).toBeLessThanOrEqual(BUDGET.keyP95);
		expect(measured.save).toBeLessThanOrEqual(BUDGET.save);
	});
});
