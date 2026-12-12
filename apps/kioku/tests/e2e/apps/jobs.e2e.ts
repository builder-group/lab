import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { changesList, expect, invoke, showChanges, test } from '../test';
import { allowFromSettings, openAppPage } from './support';

/*
 * Apps' jobs: code of an app that runs in the background while Kioku is open, on a schedule, after its database
 * changes or when the person runs it, each set up and watched on the app's page in Settings › Apps. Its writes are
 * the app's, waiting in Changes under its name. The web is the stand-in of tests/e2e/support/web-stand-in.ts.
 */

// The window's clock, which says when a schedule is due
const NOW = new Date('2026-11-05T10:00:00');
const MINUTE = 60 * 1000;

/** The job's row on its app's page */
function jobRow(page: Page, name: string): Locator {
	return page.locator(`[data-job="${name}"]`);
}

/** How the job's last run went, on its row */
function lastRun(page: Page, name: string): Locator {
	return jobRow(page, name).locator('[data-job-last]');
}

/** Connects the job's database to a new one from the app's template, on the app's page */
async function connectNewDatabase(page: Page, key: string): Promise<void> {
	const row = page.locator(`[data-job-database="${key}"]`);
	await row.getByRole('button', { name: 'New database' }).click();
	await expect(row).toHaveCount(0);
}

/** The folder the app's job `job` writes to on this device, as Rust has it */
async function jobFolder(root: string, id: string, job: string): Promise<string> {
	const apps = await invoke<
		{ id: string; jobs: { name: string; databases: { folder: string | null }[] }[] }[]
	>('list_apps', { rootPath: root });
	const folder = apps.find((app) => app.id === id)?.jobs.find((j) => j.name === job)
		?.databases[0]?.folder;
	if (folder == null) {
		throw new Error(`${id}'s ${job} has no database`);
	}
	return folder;
}

/** The next answer of the window's call to Rust's `command` whose arguments `matches` takes */
async function nextAnswer<T>(
	page: Page,
	command: string,
	matches: (args: Record<string, unknown>) => boolean = () => true
): Promise<T> {
	const response = await page.waitForResponse(
		(r) =>
			new URL(r.url()).pathname === `/invoke/${command}` &&
			matches(r.request().postDataJSON() as Record<string, unknown>)
	);
	return (await response.json()) as T;
}

test.describe('app jobs', () => {
	test('should run a job from its page, its writes credited to the app in Changes @smoke', async ({
		page,
		playground
	}) => {
		await page.clock.install({ time: NOW });
		await playground.open(page);
		await allowFromSettings(page, 'example.feeds');
		const row = jobRow(page, 'pull');
		await expect(row).toContainText('Pull feeds');
		await expect(row).toContainText('Runs every hour while Kioku is open and when you run it.');
		await expect(row).toContainText('It waits for reading list.');
		// The job is a line of what the app can do, which the person allowed
		await expect(page.locator('[data-permission="job"]')).toContainText(
			"Runs every hour while Kioku is open and when you run it: adds each feed's new items"
		);

		await connectNewDatabase(page, 'items');
		await expect(row).toHaveAttribute('data-job-state', 'ready');
		await expect(lastRun(page, 'pull')).toHaveText('It hasn’t run yet.');
		await row.getByRole('button', { name: 'Run now' }).click();
		await expect(lastRun(page, 'pull')).toContainText('Added 3 new items.');
		const folder = await jobFolder(playground.root, 'example.feeds', 'pull');
		const rows = await fs.readdir(path.join(playground.root, folder));
		expect(rows.filter((name) => name.endsWith('.md'))).toHaveLength(3);

		// The run's rows are the app's: Changes credits each to Feeds, with its icon
		await showChanges(page);
		const credited = changesList(page).locator('[data-app-credit="example.feeds"]');
		await expect(credited).toHaveCount(3);
		await expect(credited.first()).toHaveAccessibleName('Feeds');

		// Run again, it finds each item by its link and adds none
		await openAppPage(page, 'example.feeds');
		await jobRow(page, 'pull').getByRole('button', { name: 'Run now' }).click();
		await expect(lastRun(page, 'pull')).toContainText('Added 0 new items.');
	});

	test('should run a schedule missed while Kioku was closed once, as the workspace opens', async ({
		page,
		playground
	}) => {
		// Set up, and last run two hours before the window opens, as if Kioku was closed since
		const root = await playground.opened();
		await invoke('allow_app', { rootPath: root, id: 'example.feeds', databases: [] });
		const folder = await invoke<string>('create_app_database', {
			rootPath: root,
			id: 'example.feeds',
			key: 'items'
		});
		await invoke('set_up_app_job', {
			rootPath: root,
			id: 'example.feeds',
			job: 'pull',
			database: { key: 'items', folder },
			settings: null
		});
		const ticket = await invoke<{ run: string }>('start_app_job', {
			rootPath: root,
			id: 'example.feeds',
			job: 'pull',
			trigger: 'manual'
		});
		await invoke('finish_app_job', {
			rootPath: root,
			run: ticket.run,
			at: NOW.getTime() - 120 * MINUTE,
			error: null,
			message: 'Added 0 new items.'
		});

		await page.clock.install({ time: NOW });
		const due = nextAnswer<{ job: string; trigger: string }[]>(page, 'due_app_jobs');
		await playground.open(page);
		expect(await due).toEqual([expect.objectContaining({ job: 'pull', trigger: 'schedule' })]);
		await openAppPage(page, 'example.feeds');
		await expect(lastRun(page, 'pull')).toContainText('Added 3 new items.');

		// Half an hour on, the next look finds it not due: it ran once, as the workspace opened
		const later = nextAnswer<unknown[]>(page, 'due_app_jobs');
		await page.clock.fastForward(30 * MINUTE);
		expect(await later).toEqual([]);
	});

	test('should make the next task when a repeating one is done, and not run again for its own writes', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await allowFromSettings(page, 'example.repeat');
		const row = jobRow(page, 'next');
		await expect(row).toContainText('Runs when Tasks changes.');
		await expect(row.getByRole('button', { name: 'Run now' })).toHaveCount(0);
		await connectNewDatabase(page, 'tasks');
		await expect(row).toHaveAttribute('data-job-state', 'ready');
		const folder = await jobFolder(playground.root, 'example.repeat', 'next');
		const done = `${folder}/water-the-plants.md`;

		// Its own writes, the next task and the done one's Repeat taken off, change the database again, which runs nothing
		const own = nextAnswer<unknown[]>(page, 'app_jobs_for_change', (args) =>
			(args['paths'] as string[]).some(
				(p) => p.startsWith(`${folder}/`) && p.endsWith('.md') && p !== done
			)
		);
		// The person checks a weekly task done, here from outside Kioku
		await playground.write(
			done,
			'---\ntitle: Water the plants\nDue: 2026-11-05\nDone: true\nRepeat: Weekly\n---\n'
		);
		await expect(lastRun(page, 'next')).toContainText('Made 1 next task.');
		await expect.poll(() => playground.read(done)).not.toContain('Repeat');
		const made = (await fs.readdir(path.join(playground.root, folder))).filter(
			(name) => name.endsWith('.md') && `${folder}/${name}` !== done
		);
		expect(made).toHaveLength(1);
		const next = await playground.read(`${folder}/${made[0]}`);
		expect(next).toContain('title: Water the plants');
		expect(next).toMatch(/Due: 2026-11-12/);
		expect(next).toMatch(/Repeat: Weekly/);
		expect(await own).toEqual([]);
	});
});
