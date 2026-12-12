import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, sidebar, test } from '../test';

test.describe('startup', () => {
	test('should open an empty folder as the example workspace in one version @smoke', async ({
		page
	}) => {
		const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'kioku-e2e-new-')));
		try {
			await page.goto(`/?workspace=${encodeURIComponent(root)}`);
			await expect(sidebar(page).getByRole('treeitem', { name: 'Welcome to Kioku' })).toBeVisible();
			await expect(sidebar(page).getByRole('treeitem', { name: 'Reading list' })).toBeVisible();
			const log = execFileSync('git', ['-C', root, 'log', '--format=%s'], { encoding: 'utf8' });
			expect(log.trim()).toBe('Create workspace');
			expect(await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8')).toContain('## Layout');
		} finally {
			await page.close();
			await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
		}
	});

	test('should say when opening a workspace takes long and offer another folder', async ({
		page,
		workspace
	}) => {
		await page.clock.install();
		// Git never answers, like one waiting for macOS to allow reading the folder
		await page.route('**/invoke/open_workspace', () => undefined);
		await page.goto(`/?workspace=${encodeURIComponent(workspace.root)}`);

		const name = path.basename(workspace.root);
		await expect(page.getByRole('status')).toHaveText(`Opening ${name}…`);
		await page.clock.fastForward(10_000);
		const alert = page.getByRole('alert');
		await expect(alert).toContainText(`Opening “${name}” is taking long`);
		await expect(alert.getByRole('button', { name: 'Choose another folder' })).toBeVisible();
		await alert.getByRole('button', { name: 'Back' }).click();
		await expect(sidebar(page).getByRole('button', { name: 'Open folder…' })).toBeVisible();
	});

	test('should show Home, without an error, when the last workspace is gone', async ({ page }) => {
		const gone = path.join(os.tmpdir(), 'kioku-e2e-gone', 'Notes');
		// A folder moved away since, and a word a command line once left there
		await page.addInitScript((folder) => {
			localStorage.setItem(
				'kioku:last-workspace',
				JSON.stringify({ $schema: 'last-workspace@1', value: folder })
			);
			localStorage.setItem(
				'kioku:recent-workspaces',
				JSON.stringify({ $schema: 'recent-workspaces@1', value: [folder, 'serve'] })
			);
		}, gone);
		await page.goto('/');

		await expect(sidebar(page).getByRole('button', { name: 'Open folder…' })).toBeVisible();
		await expect(page.getByRole('alert')).toHaveCount(0);
		// The gone folder leaves the recent ones, and a recent one that isn't a folder says so instead of opening
		await expect(page.getByRole('button', { name: 'Notes', exact: true })).toHaveCount(0);
		await page.getByRole('button', { name: 'serve', exact: true }).click();
		await expect(page.getByText("serve isn't there any more")).toBeVisible();
		await expect(page.getByRole('button', { name: 'serve', exact: true })).toHaveCount(0);
		await expect(fs.access(gone)).rejects.toThrow();
		// With none left it is a first start: a welcome in the card, and the ways to start in the sidebar in the order the
		// New tab lists them
		await expect(page.getByRole('heading', { name: 'Welcome to Kioku' })).toBeVisible();
		const start = page.getByRole('group', { name: 'Start a workspace' }).getByRole('button');
		for (const [i, name] of [
			'New workspace…',
			'Open folder…',
			'Import from Notion…',
			'Take the tour'
		].entries()) {
			await expect(start.nth(i)).toHaveAccessibleName(name);
		}
		// The first steps in the card too, where the eye lands on an empty first screen: the main ways as cards, then
		// Open folder… as a row, each running its action
		const steps = page.getByRole('group', { name: 'First steps' }).getByRole('button');
		// Three rows; Open folder… stays in the sidebar alone
		await expect(steps).toHaveCount(3);
		for (const [i, name] of ['New workspace…', 'Import from Notion…', 'Take the tour'].entries()) {
			await expect(steps.nth(i)).toHaveAccessibleName(name);
		}
		await steps.filter({ hasText: 'Take the tour' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Welcome to Kioku');
	});

	test('should say why a workspace couldn’t open', async ({ page, workspace }) => {
		// A file where the folder should be
		const blocked = path.join(workspace.root, 'welcome.md', 'Notes');
		await fs.access(path.dirname(blocked));
		await page.goto(`/?workspace=${encodeURIComponent(blocked)}`);

		const alert = page.getByRole('alert');
		await expect(alert).toContainText("Couldn't open “Notes”");
		await expect(alert.getByRole('button', { name: 'Choose another folder' })).toBeVisible();
	});

	test('should note an error no code caught in Kioku’s log', async ({ browser, baseURL }) => {
		// A window of its own, since every test's window fails on an error no code caught
		const page = await browser.newPage();
		try {
			await page.goto(new URL('/', baseURL).toString());
			await expect(sidebar(page).getByRole('button', { name: 'Open folder…' })).toBeVisible();
			const marker = `Nobody caught this ${Date.now()}`;
			await page.evaluate((marker) => {
				void Promise.reject(new Error(marker));
			}, marker);
			// The bridge's log, under the run's KIOKU_STATE_DIR, see playwright.config.ts
			// eslint-disable-next-line turbo/no-undeclared-env-vars
			const log = path.join(process.env['KIOKU_E2E_STATE_DIR'] ?? '', 'logs', 'kioku.log');
			await expect.poll(() => fs.readFile(log, 'utf8').catch(() => '')).toContain(marker);
		} finally {
			await page.close();
		}
	});
});
