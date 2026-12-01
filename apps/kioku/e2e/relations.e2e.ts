import type { RowPage, RowQuery } from '../src/environment';
import { expect, invoke, sidebar, test, type TWorkspace } from './test';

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
		const weeks = await query(playground, { folder: 'Weekly reviews' });
		const steps = row(weeks, '2026-W40')['Average steps'] as number;
		await expect(week).toContainText(String(Math.round(steps * 100) / 100));
	});

	test('should show related pages as chips that open the page', async ({ page, playground }) => {
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'LifeOS', exact: true }).click();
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

	test('should compute both sides of relations, rollups and formulas', async ({ playground }) => {
		const pillars = await query(playground, { folder: 'Pillars' });
		expect(row(pillars, 'Health')['Goal Outcomes']).toEqual([
			{ path: 'Goal Outcomes/Squat 100 kg.md', title: 'Squat 100 kg' },
			{ path: 'Goal Outcomes/Sub-four marathon.md', title: 'Sub-four marathon' }
		]);
		expect(row(pillars, 'Health')['Outcomes']).toBe(2);
		expect(row(pillars, 'Health')['Routines']).toEqual([
			{ path: 'Habits/Meditate.md', title: 'Meditate' },
			{ path: 'Habits/Workout.md', title: 'Workout' }
		]);

		const tracking = await query(playground, {
			folder: 'Daily Tracking',
			filters: [{ property: 'Week', op: 'contains', value: 'this' }],
			this: 'Weekly reviews/2026-W37.md'
		});
		expect(tracking.matching).toBe(7);
		const average =
			tracking.rows.reduce((sum, r) => sum + (r.properties['Steps'] as number), 0) / 7;
		const weeks = await query(playground, { folder: 'Weekly reviews' });
		expect(row(weeks, '2026-W37')['Average steps']).toBeCloseTo(average, 9);
		expect(row(tracking, '2026-09-07')['Weekday']).toBe('Monday');

		const outcomes = await query(playground, {
			folder: 'Goal Outcomes',
			sorts: [{ property: 'Progress', descending: true }]
		});
		expect(outcomes.rows.slice(0, 2).map((r) => r.title)).toEqual([
			'Save 5000',
			'Sub-four marathon'
		]);
		expect(row(outcomes, 'Squat 100 kg')['Progress']).toBe(0.8);
	});

	test('should filter with nested groups and group by option order', async ({ playground }) => {
		const inbox = await query(playground, {
			folder: 'Notes',
			filters: [
				{
					any: [
						{ property: 'Status', op: 'is_empty', value: null },
						{ property: 'Knowledge Lab', op: 'is_empty', value: null },
						{ property: null, op: 'contains', value: '<<' }
					]
				}
			]
		});
		expect(inbox.rows.map((r) => r.title)).toEqual([
			'Idea for a short story <<',
			'Stretching routine'
		]);

		const habits = await query(playground, {
			folder: 'Habits',
			filters: [{ property: 'Situation', op: 'contains', value: 'Home' }],
			groupBy: { property: 'Bundle', hideEmpty: true }
		});
		expect(habits.groups).toEqual([
			{ value: 'Wake up', count: 1 },
			{ value: 'Deep work', count: 1 },
			{ value: 'Wind down', count: 2 },
			{ value: 'Weekend', count: 1 }
		]);

		const thisWeek = await query(playground, {
			folder: 'Daily',
			filters: [{ property: 'Date', op: 'within', value: 'this_week' }]
		});
		expect(thisWeek.matching).toBe(7);
		const doing = await query(playground, {
			folder: 'Projects',
			filters: [{ property: 'Stage', op: 'in_group', value: 'doing' }]
		});
		expect(doing.rows.map((r) => r.title).sort()).toEqual([
			'Chapter outline',
			'Gym routine v2',
			'Newsletter'
		]);
	});

	test('should link from the reverse side and follow renames', async ({ playground }) => {
		// Linking a habit from its pillar writes the link into the habit, which holds the relation
		const written = await invoke<string>('link_row', {
			rootPath: playground.root,
			args: {
				database: 'Pillars',
				path: 'Pillars/Career.md',
				property: 'Habits',
				target: 'Habits/Read.md',
				linked: true
			}
		});
		expect(written).toBe('Habits/Read.md');
		expect(await playground.read('Habits/Read.md')).toContain(
			'Pillar:\n  - "[[Creativity]]"\n  - "[[Career]]"\n'
		);
		const pillars = await query(playground, { folder: 'Pillars' });
		expect(row(pillars, 'Career')['Habits']).toContainEqual({
			path: 'Habits/Read.md',
			title: 'Read'
		});

		await invoke('rename_path', {
			rootPath: playground.root,
			from: 'Pillars/Health.md',
			to: 'Pillars/Wellbeing.md'
		});
		expect(await playground.read('Goal Outcomes/Squat 100 kg.md')).toContain(
			'Pillar: "[[Wellbeing]]"'
		);
		const renamed = await query(playground, { folder: 'Pillars' });
		expect(row(renamed, 'Wellbeing')['Outcomes']).toBe(2);
	});
});
