import type { FrameLocator, Page } from '@playwright/test';
import { expect, openDatabase, openPage, sidebarTab, test, type TWorkspace } from '../test';

/*
 * Apps in a workspace, from the playground's `.kioku/apps/`: their blocks on a page and their layouts in a view, each
 * asking once on this device before it runs, in a sandboxed frame that reaches the workspace only through Kioku.
 */

// The day the playground's daily tracking log runs to, which `kioku.context.today` then is
const TODAY = new Date('2026-11-05T10:00:00');

const HEATMAP = [
	'---',
	'title: Workouts',
	'---',
	'```example.habits.heatmap@1',
	'database: daily-tracking',
	'habit: Workout',
	'```',
	''
].join('\n');

/** The app's page inside the frame Kioku shows it in, the shell's frame around it */
function appFrame(page: Page, title: string): FrameLocator {
	return page.frameLocator(`iframe[title="${title}"]`).frameLocator('iframe');
}

async function allow(page: Page, app: string): Promise<void> {
	const card = page.getByRole('group', { name: `Allow ${app}` });
	await expect(card).toBeVisible();
	await card.getByRole('button', { name: 'Allow', exact: true }).click();
	await expect(card).toHaveCount(0);
}

async function openWorkouts(page: Page, playground: TWorkspace): Promise<void> {
	await page.clock.setFixedTime(TODAY);
	await openPage(page, playground, 'Workouts', HEATMAP);
}

test.describe('apps', () => {
	test('should ask before an app runs, and remember Allow on this device only @smoke', async ({
		page,
		playground
	}) => {
		await openWorkouts(page, playground);
		// Matches Notion's and Chrome's asks: what it will do, on which database, and why, before any of its code runs
		const card = page.getByRole('group', { name: 'Allow Habits' });
		await expect(card).toContainText('Allow Habits on this device?');
		await expect(card).toContainText('Reads, changes and adds rows in');
		await expect(card).toContainText('Daily Tracking');
		await expect(card).toContainText('Shows the days you checked a habit');
		await expect(page.locator('iframe[title="Habits: Habit heatmap"]')).toHaveCount(0);

		// Not now leaves it waiting, with a way back to the card
		await card.getByRole('button', { name: 'Not now' }).click();
		await expect(page.getByText("Habits isn't allowed on this device")).toBeVisible();
		await page.getByRole('button', { name: 'Review…' }).click();
		await allow(page, 'Habits');
		await expect(appFrame(page, 'Habits: Habit heatmap').getByLabel('Days')).toBeVisible();

		// Kept for this device, outside the workspace's files: the page opens straight to the app
		await page.reload();
		await expect(appFrame(page, 'Habits: Habit heatmap').getByLabel('Days')).toBeVisible();
		await expect(page.getByRole('group', { name: 'Allow Habits' })).toHaveCount(0);
		await sidebarTab(page, 'Workspace settings').click();
		await page.getByRole('button', { name: 'Apps' }).click();
		const row = page.locator('[data-app="example.habits"]');
		await expect(row).toContainText('Allowed on this device');
		await row.getByRole('button', { name: 'Revoke' }).click();
		await expect(row).toContainText('Waits for your OK');
	});

	test("should show a habit's days and check the day clicked, through the database's own writes", async ({
		page,
		playground
	}) => {
		await openWorkouts(page, playground);
		await allow(page, 'Habits');
		const app = appFrame(page, 'Habits: Habit heatmap');
		await expect(app.getByRole('button', { name: '2026-09-07: done' })).toBeVisible();
		await expect(app.getByRole('button', { name: '2026-09-08: not done' })).toBeVisible();

		// A day with a row: its checkbox, written as the person's own edit would be
		await app.getByRole('button', { name: '2026-09-08: not done' }).click();
		await expect
			.poll(() => playground.read('daily-tracking/2026-09-08.md'))
			.toContain('Workout: true');
		// A day without one: a new row with the day and the habit
		await app.getByRole('button', { name: '2026-09-06: not done' }).click();
		await expect
			.poll(async () =>
				(await playground.exists('daily-tracking/2026-09-06.md'))
					? await playground.read('daily-tracking/2026-09-06.md')
					: ''
			)
			.toMatch(/Date: 2026-09-06[\s\S]*Workout: true/);

		// The habit is the block's own data, kept in its fence
		await app.getByRole('combobox', { name: 'Habit' }).selectOption('Read');
		await expect.poll(() => playground.read('Workouts.md')).toContain('habit: Read');
		await expect(app.getByRole('button', { name: '2026-09-07: done' })).toBeVisible();
	});

	test("should add a focus timer's minutes to its task when the time is up, running on across a reload", async ({
		page,
		playground
	}) => {
		// The Focus example keeps its running timer in the app's storage on this device and writes the row when it ends
		await page.clock.install({ time: TODAY });
		await openPage(
			page,
			playground,
			'Focus',
			'---\ntitle: Focus\n---\n```example.focus.timer@1\ndatabase: actions\nminutes: 25\n```\n'
		);
		await allow(page, 'Focus');
		const app = appFrame(page, 'Focus: Focus timer');
		await app.getByRole('combobox', { name: 'Task' }).selectOption({ label: 'Buy tax folder 18' });
		await app.getByRole('button', { name: 'Start' }).click();
		await expect(app.getByRole('button', { name: 'Stop' })).toBeVisible();

		await page.reload();
		await expect(app.getByRole('button', { name: 'Stop' })).toBeVisible();
		await page.clock.fastForward('25:00');
		await expect
			.poll(() => playground.read('actions/buy-tax-folder-18.md'))
			.toContain('Focus minutes: 25');
		await expect(app.getByRole('button', { name: 'Start' })).toBeVisible();
	});

	test("should say which app a block needs when the workspace doesn't have it", async ({
		page,
		playground
	}) => {
		await openPage(
			page,
			playground,
			'Plans',
			'---\ntitle: Plans\n---\n```example.tasks.board@1\ndatabase: projects\n```\n'
		);
		await expect(page.getByText('Needs the Tasks app')).toBeVisible();
		await expect(page.getByText('.kioku/apps/example.tasks/')).toBeVisible();
		// Kept as written, so a device with the app shows it
		expect(await playground.read('Plans.md')).toContain(
			'```example.tasks.board@1\ndatabase: projects\n```'
		);
	});

	test("should show an app's layout over the view's filtered rows", async ({
		page,
		playground
	}) => {
		await page.clock.setFixedTime(TODAY);
		await playground.open(page);
		await openDatabase(page, 'Daily Tracking');
		await page.getByRole('button', { name: 'Year', exact: true }).click();
		await allow(page, 'Habits');
		// The view keeps days from October on: 36 of the log's rows
		const app = appFrame(page, 'Habits: Year');
		await expect(app.getByText('36 days')).toBeVisible();
		await expect(app.getByLabel('Workout')).toBeVisible();
	});

	test('should refuse a request to an origin the app does not declare', async ({
		page,
		playground
	}) => {
		const app = '.kioku/apps/test.reach';
		await playground.write(
			`${app}/app.yaml`,
			[
				'id: test.reach',
				'name: Reach',
				'version: 1.0.0',
				'description: Asks a site it may and one it may not.',
				'api: 1',
				'blocks:',
				'  - name: probe',
				'    label: Probe',
				'    description: Shows what Kioku answered.',
				'    entry: probe.html',
				'    examples:',
				'      - "```test.reach.probe@1\\n```\\n"',
				'permissions:',
				'  - network: https://api.example.org',
				'    reason: Asks the example API.',
				''
			].join('\n')
		);
		await playground.write(
			`${app}/probe.html`,
			'<!doctype html><html><head><script type="module" src="probe.js"></script></head><body><p id="out">…</p></body></html>\n'
		);
		await playground.write(
			`${app}/probe.js`,
			[
				'await kioku.ready();',
				"const answer = await kioku.fetch('https://example.com/');",
				"let direct = 'none';",
				"try { await fetch('https://example.com/'); direct = 'reached'; } catch { direct = 'blocked'; }",
				"document.getElementById('out').textContent = `${answer.ok ? 'ok' : answer.code} ${direct}`;",
				''
			].join('\n')
		);
		await openPage(
			page,
			playground,
			'Probe',
			'---\ntitle: Probe\n---\n```test.reach.probe@1\n```\n'
		);
		await allow(page, 'Reach');
		// Through Kioku it is refused for the origin; the page's own fetch is refused by its policy
		await expect(appFrame(page, 'Reach: Probe').locator('#out')).toHaveText('not_allowed blocked');
	});
});
