import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * Playwright's `test` with a fresh workspace per test: a temporary copy of `e2e/fixtures/basic`, made
 * a git repository with one version. The test plays an agent by writing files in it directly.
 */
export const test = base.extend<{ workspace: TWorkspace }>({
	workspace: async ({ page }, provide) => {
		const workspace = await createWorkspace('basic');
		await provide(workspace);
		await page.close();
		await fs.rm(workspace.root, { recursive: true, force: true });
	}
});

export { expect };

export function sidebar(page: Page): Locator {
	return page.getByRole('navigation', { name: 'Sidebar' });
}

/** The open page's Milkdown editor */
export function editor(page: Page): Locator {
	return page.getByRole('textbox', { name: 'Page text' });
}

/** Titles of the database rows in the table, top to bottom */
export async function rowTitles(page: Page): Promise<string[]> {
	const firstCells = page.getByRole('table').getByRole('row').locator('td:first-child');
	const texts = await firstCells.allInnerTexts();
	return texts.map((text) => text.trim()).filter((text) => text !== '');
}

export interface TWorkspace {
	root: string;
	/** Opens the app on this workspace */
	open: (page: Page) => Promise<void>;
	read: (file: string) => Promise<string>;
	/** Writes a file like an agent or another app would, outside Kioku */
	write: (file: string, content: string) => Promise<void>;
	exists: (file: string) => Promise<boolean>;
	/** Version messages, newest first */
	versions: () => string[];
}

async function createWorkspace(fixture: string): Promise<TWorkspace> {
	// Real path, since macOS links the temp folder and the app shows paths as git reports them
	const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'kioku-e2e-')));
	await fs.cp(path.join(import.meta.dirname, 'fixtures', fixture), root, { recursive: true });
	const git = (...args: string[]): string =>
		execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
	git('init', '-q', '-b', 'main');
	git('config', 'user.name', 'Kioku Test');
	git('config', 'user.email', 'test@kioku.localhost');
	git('add', '-A');
	git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'Create workspace');

	const resolve = (file: string): string => path.join(root, file);
	return {
		root,
		open: async (page) => {
			await page.goto(`/?workspace=${encodeURIComponent(root)}`);
			await expect(page.getByRole('navigation', { name: 'Sidebar' })).toBeVisible();
		},
		read: (file) => fs.readFile(resolve(file), 'utf8'),
		write: (file, content) => fs.writeFile(resolve(file), content),
		exists: (file) =>
			fs.access(resolve(file)).then(
				() => true,
				() => false
			),
		versions: () => git('log', '--format=%s').trim().split('\n')
	};
}
