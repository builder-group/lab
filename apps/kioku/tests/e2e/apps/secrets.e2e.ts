import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, openPage, sidebarTab, test } from '../test';
import { allowFromSettings, appFrame } from './support';

/*
 * An app's secrets, such as an API token: settings the app's parts share, set on its page with a lock, kept on this
 * device outside the workspace, and put
 * into the app's requests to the secret's own site by Kioku, so the app's page never holds the value. The web is the
 * stand-in of tests/e2e/support/web-stand-in.ts, which takes only this made-up token.
 */

const TOKEN = 'kioku-e2e-made-up-token';
// eslint-disable-next-line turbo/no-undeclared-env-vars
const STAND_IN = `http://127.0.0.1:${Number(process.env['KIOKU_E2E_PORT'] ?? '1462') + 3}`;

test.describe('app secrets', () => {
	test("should send a secret set on the app's page with the app's request, never showing it to the app", async ({
		page,
		playground
	}) => {
		await openPage(
			page,
			playground,
			'Pull requests',
			'---\ntitle: Pull requests\n---\n```example.github.pulls@1\n```\n'
		);
		await allowFromSettings(page, 'example.github');
		const secret = page.locator('[data-secret="GITHUB_TOKEN"]');
		await expect(secret).toContainText('Personal access token');
		// What happens to it is behind its ?
		await secret.getByRole('button', { name: /Kept on this Mac only/ }).hover();
		await expect(page.locator('[data-slot="tooltip"]')).toContainText(
			'GitHub sends it to api.github.com'
		);

		// Without the token, the block says what it needs and leads to the app's page
		await sidebarTab(page, 'Pages').click();
		const setUp = page.getByRole('group', { name: 'Set up Pull requests' });
		await expect(setUp).toContainText("Set GitHub's personal access token on its page to show it.");
		await setUp.getByRole('button', { name: 'Set up' }).click();

		await secret.getByLabel('Personal access token').fill(TOKEN);
		await secret.getByRole('button', { name: 'Save' }).click();
		await expect(secret).toHaveAttribute('data-secret-set', '');
		// Kept, not shown again: only Clear
		await expect(secret.getByLabel('Personal access token')).toHaveCount(0);

		await sidebarTab(page, 'Pages').click();
		const pulls = appFrame(page, 'GitHub: Pull requests');
		await expect(pulls.getByText('Add a dark theme to the settings page')).toBeVisible();
		await expect(pulls.getByText('example/notes#42')).toBeVisible();
		// The request arrived with the token, which the app's page doesn't hold
		const seen = (await (await fetch(`${STAND_IN}/seen`)).json()) as { github: string };
		expect(seen.github).toBe('authorized');
		const html = await pulls.locator('html').evaluate((root) => root.outerHTML);
		expect(html).not.toContain(TOKEN);
		// Nor does any file of the workspace, git's own folder included
		const files = await fs.readdir(playground.root, { recursive: true, withFileTypes: true });
		for (const file of files.filter((entry) => entry.isFile())) {
			const bytes = await fs.readFile(path.join(file.parentPath, file.name));
			expect(bytes.includes(TOKEN), file.name).toBe(false);
		}
	});
});
