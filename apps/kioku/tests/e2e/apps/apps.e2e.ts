import type { FrameLocator, Locator, Page } from '@playwright/test';
import {
	block,
	editor,
	expect,
	openDatabase,
	openPage,
	sidebarTab,
	test,
	toasts,
	type TWorkspace
} from '../test';

/*
 * Apps in a workspace, from the playground's `.kioku/apps/`: their blocks on a page and their layouts in a view, each
 * waiting for the person's OK on this device, given on the app's page in Settings › Apps, before it runs in a
 * sandboxed frame that reaches the workspace only through Kioku.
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

/** The app's page inside the frame Kioku shows it in, the shell's frame around it; the `nth` of its kind on the page */
function appFrame(page: Page, title: string, nth = 0): FrameLocator {
	return page.locator(`iframe[title="${title}"]`).nth(nth).contentFrame().frameLocator('iframe');
}

/** A block or view of `app` waiting for the person's OK in its place */
function waiting(page: Page, app: string): Locator {
	return page.getByRole('group', { name: `${app} waits` });
}

/** The app's page in Settings › Apps, by its header */
function appPage(page: Page, id: string): Locator {
	return page.locator(`[data-app-page="${id}"]`);
}

/**
 * Allows the app from the first of its blocks or views waiting on the page: Review app opens the app's page in
 * Settings › Apps, Allow there allows it for every block, and Pages goes back to where the block is
 */
async function allow(page: Page, app: string): Promise<void> {
	const cards = waiting(page, app);
	await cards.first().getByRole('button', { name: 'Review app' }).click();
	await page.getByRole('button', { name: 'Allow on this device' }).click();
	await expect(page.locator('[data-app-state="on"]')).toBeVisible();
	await sidebarTab(page, 'Pages').click();
	await expect(cards).toHaveCount(0);
}

/** Opens the app list, Workspace settings › Apps */
async function openApps(page: Page): Promise<void> {
	await sidebarTab(page, 'Workspace settings').click();
	await page
		.getByRole('navigation', { name: 'Settings sections' })
		.getByRole('button', { name: 'Apps' })
		.click();
}

async function openWorkouts(page: Page, playground: TWorkspace): Promise<void> {
	await page.clock.setFixedTime(TODAY);
	await openPage(page, playground, 'Workouts', HEATMAP);
}

test.describe('apps', () => {
	test("should wait for the OK given on the app's page in Settings, and remember it on this device only @smoke", async ({
		page,
		playground
	}) => {
		await openWorkouts(page, playground);
		// Differs from Notion, whose block asks in place: the block only says so and leads to where the app is managed
		const card = waiting(page, 'Habits');
		await expect(card).toContainText('Needs your OK on this device');
		await expect(card.getByRole('button', { name: /^Allow/ })).toHaveCount(0);
		await expect(page.locator('iframe[title="Habits: Habit heatmap"]')).toHaveCount(0);

		// The app's page: what it adds, what it can do on the block's database and why, then Allow
		await card.getByRole('button', { name: 'Review app' }).click();
		const header = appPage(page, 'example.habits');
		await expect(header).toContainText('Habits');
		await expect(header).toContainText('example.habits · Version 1.0.0 · Kioku');
		await expect(page.locator('[data-app-state="asks"]')).toContainText('Needs your OK');
		const adds = page.getByRole('region', { name: 'Adds' });
		await expect(adds).toContainText('Habit heatmap');
		await expect(adds).toContainText('/habit heatmap');
		await expect(adds).toContainText('Year');
		const can = page.getByRole('region', { name: 'Can' });
		await expect(can).toContainText('Reads, changes and adds rows in Daily Tracking');
		await expect(can).toContainText('Shows the days you checked a habit');
		await page.getByRole('button', { name: 'Allow on this device' }).click();
		await expect(page.locator('[data-app-state="on"]')).toContainText(
			'You allowed it on this device'
		);

		await sidebarTab(page, 'Pages').click();
		await expect(appFrame(page, 'Habits: Habit heatmap').getByLabel('Days')).toBeVisible();

		// Kept for this device, outside the workspace's files: the page opens straight to the app
		await page.reload();
		await expect(appFrame(page, 'Habits: Habit heatmap').getByLabel('Days')).toBeVisible();
		await expect(waiting(page, 'Habits')).toHaveCount(0);

		// Turned off, it keeps the Allow and waits in its place; on again, it runs without asking
		await openApps(page);
		const row = page.locator('[data-app="example.habits"]');
		await expect(row).toContainText('On');
		await row.click();
		await page.getByRole('button', { name: 'Turn off' }).click();
		await expect(page.locator('[data-app-state="off"]')).toBeVisible();
		await sidebarTab(page, 'Pages').click();
		await expect(waiting(page, 'Habits')).toContainText('Turned off on this device');
		await waiting(page, 'Habits').getByRole('button', { name: 'Review app' }).click();
		await page.getByRole('button', { name: 'Turn on' }).click();
		await expect(page.locator('[data-app-state="on"]')).toBeVisible();
		await sidebarTab(page, 'Pages').click();
		await expect(appFrame(page, 'Habits: Habit heatmap').getByLabel('Days')).toBeVisible();
	});

	test("should ask to connect a database a block names that the app wasn't connected to here", async ({
		page,
		playground
	}) => {
		// Allowed from Settings alone, then a block an agent wrote names a database: connecting it is the person's click
		await page.clock.setFixedTime(TODAY);
		await playground.open(page);
		await openApps(page);
		await page.locator('[data-app="example.habits"]').click();
		await page.getByRole('button', { name: 'Allow on this device' }).click();
		await expect(page.locator('[data-app-state="on"]')).toBeVisible();
		await openPage(page, playground, 'Workouts', HEATMAP);
		const card = page.getByRole('group', { name: 'Connect Habits' });
		await expect(card).toContainText('Connect Habits to Daily Tracking?');
		await card.getByRole('button', { name: 'Connect', exact: true }).click();
		await expect(appFrame(page, 'Habits: Habit heatmap').getByLabel('Days')).toBeVisible();
	});

	test("should list the workspace's apps with their icons and how each stands on this device", async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openApps(page);
		const habits = page.locator('[data-app="example.habits"]');
		const weather = page.locator('[data-app="example.weather"]');
		await expect(habits).toContainText('Needs your OK');
		await expect(habits).toContainText("A habit's days as a heatmap on a page");
		// An emoji, or an image from the app's folder
		await expect(habits.locator('[data-app-mark="emoji"]')).toHaveText('🔥');
		await expect(weather.locator('img[data-app-mark="image"]')).toHaveAttribute(
			'src',
			/^data:image\/svg\+xml;base64,/
		);

		// An app arriving, such as an agent's or a sync's, says so once, with the way to its page; its problems show there
		await playground.write(
			'.kioku/apps/test.notes/app.yaml',
			[
				'id: test.notes',
				'name: Notes',
				'version: 0.1.0',
				'description: Keeps a note.',
				'api: 1',
				'blocks:',
				'  - name: note',
				'    label: Note',
				'    description: A note.',
				'    entry: note.html',
				'    examples:',
				'      - "```test.notes.note@1\\n```\\n"',
				''
			].join('\n')
		);
		const arrived = toasts(page).filter({ hasText: 'Notes was added to this workspace' });
		await expect(arrived).toHaveCount(1);
		const notes = page.locator('[data-app="test.notes"]');
		await expect(notes).toContainText('Has problems');
		// Without an icon, its initial
		await expect(notes).toContainText('N');
		await arrived.getByRole('button', { name: 'Review' }).click();
		await expect(appPage(page, 'test.notes')).toBeVisible();
		await expect(page.locator('[data-app-state="problems"]')).toBeVisible();
		await expect(page.getByText("The app's folder has no note.html")).toBeVisible();
		// The app's row under Apps in the sidebar is the one selected, and Apps leads back to the list
		const nav = page.getByRole('navigation', { name: 'Settings sections' });
		await expect(nav.getByRole('button', { name: 'Notes' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await expect(page.getByRole('button', { name: /^Back to / })).toHaveCount(0);
		await nav.getByRole('button', { name: 'Apps', exact: true }).click();
		await expect(notes).toBeVisible();
		await expect(toasts(page).filter({ hasText: 'Notes was added' })).toHaveCount(0);
	});

	test("should show an app's icon beside its blocks in the / menu", async ({
		page,
		playground
	}) => {
		await openPage(page, playground, 'Blank', '---\ntitle: Blank\n---\n');
		await editor(page).click();
		await page.keyboard.type('/habit heat');
		const row = page.getByRole('option', { name: 'Habit heatmap' });
		await expect(row.locator('[data-app-mark="emoji"]')).toHaveText('🔥');
		await page.keyboard.press('Escape');
	});

	test('should ask again when an update widens what the app can do, and mark what is new', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openApps(page);
		await page.locator('[data-app="example.weather"]').click();
		await page.getByRole('button', { name: 'Allow on this device' }).click();
		await expect(page.locator('[data-app-state="on"]')).toBeVisible();

		// A sync brings a version that reaches one more site
		const manifest = await playground.read('.kioku/apps/example.weather/app.yaml');
		await playground.write(
			'.kioku/apps/example.weather/app.yaml',
			manifest.replace(
				'permissions:\n',
				'permissions:\n  - network: https://api.example.org\n    reason: Asks for the pollen count.\n'
			)
		);
		const asks = toasts(page).filter({ hasText: 'Weather was updated and asks for more' });
		await expect(asks).toHaveCount(1);
		await asks.getByRole('button', { name: 'Review' }).click();
		await expect(page.locator('[data-app-state="asks"]')).toContainText(
			'Updated, and asks for more'
		);
		const fresh = page
			.locator('[data-permission="network"]')
			.filter({ hasText: 'api.example.org' });
		await expect(fresh).toContainText('New');
		await expect(
			page.locator('[data-permission="network"]').filter({ hasText: 'api.open-meteo.com' })
		).not.toContainText('New');
		await page.getByRole('button', { name: 'Allow on this device' }).click();
		await expect(page.locator('[data-app-state="on"]')).toBeVisible();
	});

	test('should remove an app from its page, after asking, as a change Changes can take back', async ({
		page,
		playground
	}) => {
		await openPage(
			page,
			playground,
			'Forecast',
			'---\ntitle: Forecast\n---\n```example.weather.forecast@1\nplace: Berlin\n```\n'
		);
		await waiting(page, 'Weather').getByRole('button', { name: 'Review app' }).click();
		await page.getByRole('button', { name: 'Remove app…' }).click();
		const dialog = page.getByRole('dialog', { name: 'Remove Weather?' });
		await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
		await expect(page.locator('[data-app="example.weather"]')).toHaveCount(0);
		await expect(page.locator('[data-app="example.habits"]')).toBeVisible();
		await expect.poll(() => playground.exists('.kioku/apps/example.weather/app.yaml')).toBe(false);

		// The page keeps the block as written, which now says what it needs
		await sidebarTab(page, 'Pages').click();
		await expect(page.getByText('Needs the Weather app')).toBeVisible();
		expect(await playground.read('Forecast.md')).toContain('```example.weather.forecast@1');

		// A change of the person's, which Changes lists
		await sidebarTab(page, 'Versions').click();
		const changed = page.getByRole('tree', { name: 'Changed files' });
		await expect(
			changed.getByRole('treeitem', { name: '.kioku / apps / example.weather' })
		).toBeVisible();
		await expect(changed.getByRole('treeitem', { name: /^app\.yaml .*Deleted$/ })).toBeVisible();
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

	test("should keep an app block's YAML out of sight until Edit YAML opens it under the block, which Undo takes back", async ({
		page,
		playground
	}) => {
		// Differs from Notion, whose embeds have no source: the block is the app's UI, and its data is text only when asked
		await page.clock.setFixedTime(TODAY);
		await openPage(page, playground, 'Workouts', HEATMAP.replace('---\n```', '---\nBefore\n\n```'));
		await allow(page, 'Habits');
		const heatmap = block(page, 'example.habits.heatmap');
		const source = heatmap.locator('pre.kioku-source-code');
		await expect(appFrame(page, 'Habits: Habit heatmap').getByLabel('Days')).toBeVisible();
		await expect(source).toBeHidden();

		// ↓ selects it on the way past, as an embed, without opening its YAML
		await editor(page).getByText('Before').click();
		await page.keyboard.press('End');
		await page.keyboard.press('ArrowDown');
		await expect(heatmap).toHaveClass(/kioku-block-selected/);
		await expect(source).toBeHidden();

		// The block menu's Edit YAML opens it in the popover, where Enter is Done
		await page.keyboard.press('Meta+/');
		await page
			.getByRole('dialog', { name: 'Block actions' })
			.getByRole('option', { name: 'Edit YAML' })
			.click();
		await expect(source).toBeVisible();
		await expect(source).toContainText('habit: Workout');
		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('Shift+Enter');
		await page.keyboard.type('weeks: 4');
		await page.keyboard.press('Enter');
		await expect(source).toBeHidden();
		await expect(heatmap).toHaveClass(/kioku-block-selected/);
		await expect
			.poll(() => playground.read('Workouts.md'))
			.toContain('habit: Workout\nweeks: 4\n```');

		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.read('Workouts.md')).not.toContain('weeks: 4');
	});

	test("should add a focus timer's minutes to its task when the time is up, each timer on a page running apart", async ({
		page,
		playground
	}) => {
		// The Focus example keeps its running timer in the app's storage on this device, keyed by the block's id, and
		// writes the row when it ends
		const timer = '```example.focus.timer@1\ndatabase: actions\nminutes: 25\n```\n';
		await page.clock.install({ time: TODAY });
		await openPage(page, playground, 'Focus', `---\ntitle: Focus\n---\n${timer}\n${timer}`);
		await allow(page, 'Focus');
		const first = appFrame(page, 'Focus: Focus timer', 0);
		const second = appFrame(page, 'Focus: Focus timer', 1);
		await expect(second.getByRole('button', { name: 'Start' })).toBeVisible();
		// The picker offers the tasks not done, by the status's groups
		const tasks = first.getByRole('combobox', { name: 'Task' });
		await expect(tasks.getByRole('option', { name: 'Buy tax folder 18' })).toHaveCount(1);
		await expect(tasks.getByRole('option', { name: 'Book gym bag 7' })).toHaveCount(0);
		await tasks.selectOption({ label: 'Buy tax folder 18' });
		await first.getByRole('button', { name: 'Start' }).click();
		await expect(first.getByRole('button', { name: 'Stop' })).toBeVisible();
		// The started block got an anchor of its own on its fence; the other, which keeps nothing, none
		await expect
			.poll(
				async () =>
					(await playground.read('Focus.md')).match(/^```example\.focus\.timer@1 \^/gm)?.length ?? 0
			)
			.toBe(1);

		await page.reload();
		await expect(first.getByRole('button', { name: 'Stop' })).toBeVisible();
		await expect(second.getByRole('button', { name: 'Start' })).toBeVisible();
		await page.clock.fastForward('25:00');
		await expect
			.poll(() => playground.read('actions/buy-tax-folder-18.md'))
			.toContain('Focus minutes: 25');
		await expect(first.getByRole('button', { name: 'Start' })).toBeVisible();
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
