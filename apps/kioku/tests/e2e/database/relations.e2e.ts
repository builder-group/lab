import type { RowPage, RowQuery } from '../../../src/environment';
import { expect, invoke, sidebar, test, type TWorkspace } from '../test';

/** Rows of a playground database as the index returns them, on a fixed day inside the fixture's dates */
function query(
	workspace: TWorkspace,
	query: Partial<RowQuery> & { folder: string }
): Promise<RowPage> {
	const full: RowQuery = {
		filters: [],
		sorts: [],
		groupBy: null,
		limit: 100,
		this: null,
		today: '2026-10-14',
		...query
	};
	return invoke<RowPage>('query_rows', { rootPath: workspace.root, query: full });
}

function row(page: RowPage, title: string): Record<string, unknown> {
	const found = page.rows.find((r) => r.title === title);
	expect(found, title).toBeDefined();
	return found?.properties ?? {};
}

test.describe('relations', () => {
	test('should show rollups and date-matched relations in the table', async ({
		page,
		playground
	}) => {
		// The Recent view shows weeks of the past 30 days, so the browser's day is inside the fixture
		await page.clock.setFixedTime(new Date('2026-10-14T12:00:00'));
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Weekly reviews' }).click();
		await expect(page.getByRole('heading', { name: 'Weekly reviews' })).toBeVisible();
		await expect(page.getByLabel('5 of 9 pages', { exact: true })).toBeVisible();
		// A row named by its week shows as the week, as its page does
		const week = page.getByRole('row').filter({ hasText: 'Week 40, 2026' });
		// The week starting 28 September finds its month by date
		await expect(week).toContainText('2026-09');
		const weeks = await query(playground, { folder: 'weekly-reviews' });
		const steps = row(weeks, '2026-W40')['Average steps'] as number;
		await expect(week).toContainText(String(Math.round(steps * 100) / 100));
	});

	test('should show related pages as chips that open the page', async ({ page, playground }) => {
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Life Hub', exact: true }).click();
		// The pillar cards roll up their habits by name, as pages
		const health = page.getByRole('link', { name: 'Health' });
		await expect(health.getByRole('button', { name: 'Meditate' })).toBeVisible();
		await health.getByRole('button', { name: 'Workout' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Workout');

		// In a table, a relation's chip opens its page rather than the picker
		await sidebar(page).getByRole('treeitem', { name: 'Goal Outcomes' }).click();
		await page.getByRole('button', { name: 'Planning' }).click();
		const squat = page.getByRole('row').filter({ hasText: 'Squat 100 kg' });
		await squat.getByRole('button', { name: 'Health' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Health');
	});
});
