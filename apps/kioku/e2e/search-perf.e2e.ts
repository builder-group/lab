import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, invoke, test } from './test';

/*
 * ⌘K on a workspace the size of a real Notion import, run on demand with the other budgets: `KIOKU_PERF=1 pnpm e2e
 * perf`. It prints what it measured. 7,000 pages in 200 folders, three levels deep, each with a heading and a few
 * hundred words.
 *
 * - Key: the longest the window can't paint while a key's results are worked out, from the gaps between animation
 *   frames. Matching titles runs in the window on every key, so this holds the window's part.
 * - Text: from the key to the "In page text" results, after the window's pause in typing and the index's answer
 *   from the debug build behind the dev bridge.
 */

// eslint-disable-next-line turbo/no-undeclared-env-vars
const isPerf = process.env['KIOKU_PERF'] === '1';
test.skip(!isPerf, 'Run with KIOKU_PERF=1');

const PAGES = 7000;

/** Milliseconds, on the Vite dev build in WebKit */
const BUDGET = { key: 60, text: 300 };

const WORDS = [
	'week',
	'weekly',
	'review',
	'dopamine',
	'habit',
	'sleep',
	'project',
	'goal',
	'routine',
	'reading',
	'notes',
	'meeting',
	'plan',
	'health',
	'training',
	'journal',
	'ideas',
	'focus',
	'energy',
	'morning',
	'evening',
	'budget',
	'travel',
	'garden',
	'kitchen',
	'music'
];

async function writePages(root: string): Promise<void> {
	const word = (i: number, n: number): string =>
		WORDS[(i * 7 + n * 5 + Math.floor((n * n) / 3)) % WORDS.length] ?? '';
	for (let start = 0; start < PAGES; start += 500) {
		await Promise.all(
			Array.from({ length: Math.min(500, PAGES - start) }, async (_, k) => {
				const i = start + k;
				const folder = path.join(root, `Area ${String(i % 20)}`, `Topic ${String(i % 200)}`);
				const body = Array.from({ length: 300 }, (_, n) => word(i, n)).join(' ');
				await fs.mkdir(folder, { recursive: true });
				await fs.writeFile(
					path.join(folder, `${word(i, 3)} ${word(i, 4)} ${String(i)}.md`),
					`---\nTags: [${word(i, 5)}, ${word(i, 6)}]\n---\n## ${word(i, 1)} ${word(i, 2)}\n\n${body}\n`
				);
			})
		);
	}
}

test.describe('performance', () => {
	test('should show ⌘K results within a frame budget on 7,000 pages', async ({
		page,
		workspace
	}) => {
		test.slow();
		await writePages(workspace.root);
		workspace.commit();
		// The first query builds the index, which the app does once per workspace
		await invoke('search', { rootPath: workspace.root, text: 'warm', limit: 1 });
		await workspace.open(page);
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });
		await page.keyboard.press('Meta+k');
		await expect(search).toBeFocused();
		await page.evaluate(() => {
			const gaps: number[] = [];
			Object.assign(window, { kiokuGaps: gaps });
			let last = performance.now();
			const tick = (time: number): void => {
				gaps.push(time - last);
				last = time;
				requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
		});

		const keys: number[] = [];
		const texts: number[] = [];
		for (const key of 'weekly') {
			await page.evaluate(() => {
				(window as unknown as { kiokuGaps: number[] }).kiokuGaps.length = 0;
			});
			const start = Date.now();
			await page.keyboard.type(key);
			await expect(search).toHaveValue(new RegExp(`${key}$`));
			// The text search starts from two letters
			if ((await search.inputValue()).length >= 2) {
				await expect(palette.getByRole('group', { name: 'In page text' })).toBeVisible();
				texts.push(Date.now() - start);
			}
			await page.waitForTimeout(200);
			const gaps = await page.evaluate(
				() => (window as unknown as { kiokuGaps: number[] }).kiokuGaps
			);
			keys.push(Math.round(Math.max(...gaps)));
		}
		await expect(
			palette.getByRole('group', { name: 'Pages' }).getByRole('button').first()
		).toHaveAccessibleName(/^weekly/i);

		const measured = { key: Math.max(...keys), text: Math.max(...texts) };
		console.log(
			`kioku perf, ⌘K on ${String(PAGES)} pages:`,
			JSON.stringify({ ...measured, keys, texts }),
			'budget',
			JSON.stringify(BUDGET)
		);
		for (const name of Object.keys(BUDGET) as (keyof typeof BUDGET)[]) {
			expect(measured[name], name).toBeLessThanOrEqual(BUDGET[name]);
		}
	});
});
