import path from 'node:path';
import { expect, invoke, rowTitles, sidebar, test } from './test';

test.describe('import from Notion', () => {
	test('should bring pages, databases and relations into the workspace', async ({
		page,
		workspace
	}) => {
		// The app picks the zip with a file dialog, which the browser build doesn't have
		const summary = await invoke<{ report: string; databases: number; rows: number }>(
			'import_notion',
			{
				rootPath: workspace.root,
				sourcePath: path.join(import.meta.dirname, 'fixtures', 'notion-export')
			}
		);
		expect(summary).toMatchObject({ report: 'Imported from Notion.md', databases: 3, rows: 7 });
		expect(workspace.versions()[0]).toBe('Import from Notion');

		await workspace.open(page);
		const nav = sidebar(page);
		await expect(nav.getByText('Imported from Notion')).toBeVisible();
		await expect(nav.getByText('LifeOS', { exact: true }).first()).toBeVisible();

		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });
		await page.keyboard.press('Meta+k');
		await search.fill('Goals');
		await palette
			.getByRole('button', { name: /^Goals/ })
			.first()
			.click();
		await expect
			.poll(async () => (await rowTitles(page)).sort())
			.toEqual(['Read 20 books', 'Run a marathon', 'Ship Kioku']);

		// The reverse side of the goals' Pillar relation, worked out by the index
		const pillars = await invoke<{
			rows: { title: string; properties: Record<string, unknown> }[];
		}>('query_rows', { rootPath: workspace.root, query: { folder: 'LifeOS/Pillars', limit: 10 } });
		const health = pillars.rows.find((row) => row.title === 'Health');
		expect(health?.properties['Goals']).toEqual([
			{ path: 'LifeOS/Goals/Read 20 books.md', title: 'Read 20 books' },
			{ path: 'LifeOS/Goals/Run a marathon.md', title: 'Run a marathon' }
		]);
	});
});
