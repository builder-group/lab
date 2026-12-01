import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, sidebar, test } from './test';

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

	test('should never remember a test’s workspace where the app’s agents look for it', async ({
		page,
		workspace
	}) => {
		// Where the release app and debug builds remember the last workspace for `kioku mcp`, read only
		const support = path.join(os.homedir(), 'Library', 'Application Support');
		const remembered = (): Promise<(string | null)[]> =>
			Promise.all(
				['com.buildergroup.kioku', 'com.buildergroup.kioku.dev'].map((id) =>
					fs.readFile(path.join(support, id, 'last-workspace'), 'utf8').catch(() => null)
				)
			);
		const before = await remembered();

		await workspace.open(page);
		await expect(sidebar(page).getByRole('treeitem', { name: 'Garden plan' })).toBeVisible();

		expect(await remembered()).toEqual(before);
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
		await expect(page.getByRole('button', { name: 'Open or create a workspace' })).toBeVisible();
	});

	test('should show the open screen, without an error, when the last workspace is gone', async ({
		page
	}) => {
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

		await expect(page.getByRole('button', { name: 'Open or create a workspace' })).toBeVisible();
		await expect(page.getByRole('alert')).toHaveCount(0);
		// The gone folder leaves the recent ones, and a recent one that isn't a folder says so instead of opening
		await expect(page.getByRole('button', { name: 'Notes', exact: true })).toHaveCount(0);
		await page.getByRole('button', { name: 'serve', exact: true }).click();
		await expect(page.getByText("serve isn't there any more")).toBeVisible();
		await expect(page.getByRole('button', { name: 'serve', exact: true })).toHaveCount(0);
		await expect(fs.access(gone)).rejects.toThrow();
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
});
