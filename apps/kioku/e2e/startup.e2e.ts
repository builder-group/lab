import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, sidebar, test } from './test';

test.describe('startup', () => {
	test('should open an empty folder as the example workspace in one version', async ({ page }) => {
		const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'kioku-e2e-new-')));
		try {
			await page.goto(`/?workspace=${encodeURIComponent(root)}`);
			await expect(sidebar(page).getByRole('button', { name: 'Welcome to Kioku' })).toBeVisible();
			await expect(sidebar(page).getByRole('button', { name: 'Reading list' })).toBeVisible();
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
		await expect(page.getByRole('button', { name: 'Open or create a workspace' })).toBeVisible();
	});

	test('should say why a workspace couldn’t open', async ({ page, workspace }) => {
		// A file where the folder should be
		const blocked = path.join(workspace.root, 'Welcome.md', 'Notes');
		await fs.access(path.dirname(blocked));
		await page.goto(`/?workspace=${encodeURIComponent(blocked)}`);

		const alert = page.getByRole('alert');
		await expect(alert).toContainText('Couldn’t open “Notes”');
		await expect(alert.getByRole('button', { name: 'Choose another folder' })).toBeVisible();
	});
});
