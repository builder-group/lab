import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { changesList, expect, showChanges, test, type TWorkspace } from '../test';
import { openApps } from './support';

/*
 * An app shared as a `.kiokuapp` file, a zip of its folder that `kioku app pack` makes: picked with Add from file… in
 * Settings › Apps, or dropped on the window, it opens one Add app sheet with what the app adds and can do, and Add and
 * allow writes its folder as the person's change and allows it in one step.
 */

const KIOKU = path.join(import.meta.dirname, '..', '..', '..', 'target', 'debug', 'kioku');

/** `kioku app pack` of the app `id` in `from`, into a file of the test's own */
async function pack(from: TWorkspace, id: string): Promise<string> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kioku-e2e-pack-'));
	const out = path.join(dir, `${id}.kiokuapp`);
	execFileSync(KIOKU, ['app', 'pack', id, '--workspace', from.root, '--out', out], {
		// eslint-disable-next-line turbo/no-undeclared-env-vars
		env: { ...process.env, KIOKU_STATE_DIR: process.env['KIOKU_E2E_STATE_DIR'] }
	});
	return out;
}

/** Picks the file with Add from file… in Settings › Apps */
async function addFromFile(page: Page, file: string): Promise<void> {
	await openApps(page);
	await page.locator('[data-add-app-file]').setInputFiles(file);
}

test.describe('app files', () => {
	test('should add an app from a .kiokuapp file in one step, as a change, and update it showing what is new', async ({
		page,
		workspace,
		playground
	}) => {
		const file = await pack(playground, 'example.github');
		await workspace.open(page);
		await addFromFile(page, file);
		const sheet = page.getByRole('dialog', { name: 'Add GitHub?' });
		await expect(sheet).toContainText('Version 1.0.0 · by Kioku');
		await expect(sheet).toContainText('Your open pull requests on GitHub');
		await expect(sheet).toContainText('Pull requests');
		await expect(sheet.locator('[data-permission="network"]')).toContainText('api.github.com');

		// Cancel adds nothing
		await sheet.getByRole('button', { name: 'Cancel' }).click();
		await expect(sheet).toHaveCount(0);
		expect(await workspace.exists('.kioku/apps/example.github/app.yaml')).toBe(false);

		await addFromFile(page, file);
		await page.getByRole('button', { name: 'Add and allow' }).click();
		await expect(page.locator('[data-app-page="example.github"]')).toBeVisible();
		await expect(page.locator('[data-app-state="on"]')).toBeVisible();
		expect(await workspace.read('.kioku/apps/example.github/app.yaml')).toContain(
			'id: example.github'
		);
		// The person's change, which Changes can take back
		await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'app.yaml', exact: true })
		).toBeVisible();

		// A newer version of the same app is an update, its new permission marked
		const manifest = '.kioku/apps/example.github/app.yaml';
		await playground.write(
			manifest,
			(await playground.read(manifest))
				.replace('version: 1.0.0', 'version: 1.1.0')
				.replace(
					'permissions:\n',
					'permissions:\n  - network: https://github.com\n    reason: Opens a pull request on GitHub.\n'
				)
		);
		await addFromFile(page, await pack(playground, 'example.github'));
		const update = page.getByRole('dialog', { name: 'Update GitHub?' });
		await expect(update).toContainText('Version 1.0.0 → 1.1.0');
		const network = update.locator('[data-permission="network"]');
		await expect(
			network.filter({ hasText: 'Connects to github.com' }).getByText('New')
		).toBeVisible();
		await expect(network.filter({ hasText: 'api.github.com' }).getByText('New')).toHaveCount(0);
		await update.getByRole('button', { name: 'Update and allow' }).click();
		await expect.poll(() => workspace.read(manifest)).toContain('version: 1.1.0');
	});

	test("should refuse a file that isn't an app, saying why", async ({ page, workspace }) => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kioku-e2e-pack-'));
		const file = path.join(dir, 'notes.kiokuapp');
		await fs.writeFile(file, 'Not a zip at all');
		await workspace.open(page);
		await addFromFile(page, file);
		const sheet = page.getByRole('dialog', { name: "Can't add this app" });
		await expect(sheet).toContainText('notes.kiokuapp');
		await sheet.getByRole('button', { name: 'OK' }).click();
		await expect(sheet).toHaveCount(0);
	});
});
