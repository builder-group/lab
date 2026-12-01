import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
	test as base,
	editor,
	expect,
	settled,
	sidebar,
	sidebarTab,
	versionsPart,
	type TWorkspace
} from './test';

/**
 * A backup in a bare repository in a temporary folder, and a clone of it that plays another device: it changes
 * files and pushes with git, as Kioku on another Mac would
 */
const test = base.extend<{ backup: TBackup }>({
	// eslint-disable-next-line no-empty-pattern -- Playwright reads a fixture's dependencies from this pattern, and a backup needs none
	backup: async ({}, provide) => {
		const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'kioku-e2e-backup-')));
		const remote = path.join(dir, 'backup.git');
		execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote]);
		const clone = path.join(dir, 'other');
		const git = (...args: string[]): string =>
			execFileSync('git', ['-C', clone, ...args], { encoding: 'utf8' });
		await provide({
			remote,
			log: () =>
				execFileSync('git', ['--git-dir', remote, 'log', '--format=%s', 'main'], {
					encoding: 'utf8'
				})
					.trim()
					.split('\n'),
			parents: () =>
				execFileSync('git', ['--git-dir', remote, 'log', '-1', '--format=%P', 'main'], {
					encoding: 'utf8'
				})
					.trim()
					.split(' ').length,
			other: {
				join: () => {
					execFileSync('git', ['clone', '-q', remote, clone]);
					git('config', 'user.name', 'Other Device');
					git('config', 'user.email', 'other@kioku.localhost');
				},
				save: async (file, text) => {
					await fs.mkdir(path.dirname(path.join(clone, file)), { recursive: true });
					await fs.writeFile(path.join(clone, file), text);
					git('add', '-A');
					git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', `Edited ${file}`);
					git('push', '-q', 'origin', 'main');
				},
				read: (file) => {
					git('pull', '-q', '--ff-only', 'origin', 'main');
					return fs.readFile(path.join(clone, file), 'utf8');
				}
			}
		});
		await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
	}
});

interface TBackup {
	/** The bare repository's path, which Kioku connects like any address */
	remote: string;
	/** The backup's version messages, newest first */
	log: () => string[];
	/** How many versions the backup's newest version follows, 2 for one that brought two devices together */
	parents: () => number;
	other: {
		/** Clones the backup, as setting up another device does */
		join: () => void;
		/** Saves `text` as `file` in a version and pushes it */
		save: (file: string, text: string) => Promise<void>;
		/** Pulls, then reads `file` */
		read: (file: string) => Promise<string>;
	};
}

/** Shows Versions and returns the backup badge on the right of History's header */
async function backupBadge(page: Page, name: RegExp): Promise<Locator> {
	await sidebarTab(page, 'Versions').click();
	return versionsPart(page, 'History').getByRole('button', { name });
}

/** Opens Settings › Backup from History's badge and clicks its action, Sync now or what the backup needs */
async function actOnBackup(page: Page, badge: RegExp, action: string | RegExp): Promise<void> {
	const settings = page.getByRole('main', { name: 'Settings: Backup' });
	// History draws its header again as versions are made, which can take the badge from under the click
	await expect(async () => {
		await (await backupBadge(page, badge)).click({ timeout: 2000 });
		await expect(settings).toBeVisible({ timeout: 2000 });
	}).toPass();
	await settings.getByRole('button', { name: action }).click();
}

/** Connects the backup through the workspace menu's Back up…, which opens Settings at Backup, and waits for it */
async function connect(page: Page, workspace: TWorkspace, backup: TBackup): Promise<void> {
	await workspace.open(page);
	await openBackUp(page);
	const dialog = page.getByRole('main', { name: 'Settings: Backup' });
	await dialog.getByRole('textbox', { name: 'Repository address' }).fill(backup.remote);
	await dialog.getByRole('button', { name: 'Connect' }).click();
	await expect(dialog.getByText(/Backed up/)).toBeVisible();
	await expect(await backupBadge(page, /Backed up/)).toBeVisible();
}

/** The workspace menu's Back up…, shown while the workspace has no backup */
async function openBackUp(page: Page): Promise<void> {
	await sidebar(page).locator('footer').getByRole('button').first().click();
	await page.getByRole('menuitem', { name: 'Back up…' }).click();
}

/** Types at the end of a page's text and saves a version with ⌘S, which backs it up */
async function editAndSave(page: Page, title: string, first: string, text: string): Promise<void> {
	await sidebarTab(page, 'Home').click();
	await sidebar(page).getByRole('treeitem', { name: title, exact: true }).click();
	await editor(page).getByText(first).click();
	await page.keyboard.press('End');
	await page.keyboard.type(text);
	await page.keyboard.press('Meta+s');
}

test.describe('sync', () => {
	test('should keep the address typed into Backup while Settings is drawn again or opened again', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openBackUp(page);
		const address = page
			.getByRole('main', { name: 'Settings: Backup' })
			.getByRole('textbox', { name: 'Repository address' });
		await expect(address).toBeFocused();
		await address.fill('https://example.com/notes.git');
		await settled(page);
		await expect(address).toHaveValue('https://example.com/notes.git');

		await sidebarTab(page, 'Home').click();
		await openBackUp(page);
		await expect(address).toHaveValue('https://example.com/notes.git');
	});

	test('should connect a backup, refusing an address it can’t reach', async ({
		page,
		workspace,
		backup
	}) => {
		await workspace.open(page);
		// No badge without a backup; the workspace menu offers one
		await sidebarTab(page, 'Versions').click();
		await expect(
			versionsPart(page, 'History').getByRole('button', { name: /^Backup/ })
		).toHaveCount(0);
		await openBackUp(page);
		const dialog = page.getByRole('main', { name: 'Settings: Backup' });
		const address = dialog.getByRole('textbox', { name: 'Repository address' });
		await address.fill(path.join(path.dirname(backup.remote), 'missing.git'));
		await dialog.getByRole('button', { name: 'Connect' }).click();
		await expect(dialog.getByRole('alert')).toContainText('no repository');

		await address.fill(backup.remote);
		await dialog.getByRole('button', { name: 'Connect' }).click();

		await expect(dialog.getByText('Backed up just now')).toBeVisible();
		await expect(await backupBadge(page, /Backed up just now/)).toBeVisible();
		expect(backup.log()).toEqual(['Create workspace']);
	});

	test('should back up a saved version in the background @smoke', async ({
		page,
		workspace,
		backup
	}) => {
		await connect(page, workspace, backup);

		await editAndSave(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');

		await expect.poll(() => backup.log()[0]).toBe('Edited Garden plan');
		await expect(await backupBadge(page, /Backed up/)).toBeVisible();
	});

	test('should bring in another device’s change and show it in the open page', async ({
		page,
		workspace,
		backup
	}) => {
		await connect(page, workspace, backup);
		backup.other.join();
		await sidebarTab(page, 'Home').click();
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true }).click();
		await backup.other.save(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nPeas from the other device.\n'
		);

		await actOnBackup(page, /Backed up/, 'Sync now');

		await sidebarTab(page, 'Home').click();
		await expect(editor(page)).toContainText('Peas from the other device.');
		expect(await workspace.read('garden-plan.md')).toContain('Peas from the other device.');
	});

	test('should merge changes to different pages without asking', async ({
		page,
		workspace,
		backup
	}) => {
		await connect(page, workspace, backup);
		backup.other.join();
		await backup.other.save(
			'welcome.md',
			'---\ntitle: Welcome\n---\nWelcome from the other device.\n'
		);

		await editAndSave(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');

		await expect.poll(() => backup.parents()).toBe(2);
		expect(await workspace.read('welcome.md')).toBe(
			'---\ntitle: Welcome\n---\nWelcome from the other device.\n'
		);
		expect(await backup.other.read('garden-plan.md')).toContain('Beans by the shed.');
		await expect(await backupBadge(page, /Backed up/)).toBeVisible();
	});

	const ways = [
		{ choice: 'Keep this Mac’s', here: true, there: false, copy: false },
		{ choice: 'Keep the other device’s', here: false, there: true, copy: false },
		{ choice: 'Keep both', here: true, there: false, copy: true }
	];
	for (const way of ways) {
		test(`should show a page changed on both devices side by side and ${way.choice.toLowerCase()}`, async ({
			page,
			workspace,
			backup
		}) => {
			await connect(page, workspace, backup);
			backup.other.join();
			await backup.other.save(
				'garden-plan.md',
				'---\ntitle: Garden plan\n---\nTomatoes along the fence, and peas.\n'
			);
			await editAndSave(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');

			await actOnBackup(page, /Needs you/, 'Choose');
			await expect(page.getByRole('region', { name: 'This Mac' })).toContainText('Beans');
			await expect(page.getByRole('region', { name: 'Other device' })).toContainText('peas');
			await page
				.getByRole('group', { name: 'Choose what to keep' })
				.getByRole('button', { name: way.choice.replace('’', "'") })
				.click();

			await expect(await backupBadge(page, /Backed up/)).toBeVisible();
			const text = await workspace.read('garden-plan.md');
			expect(text.includes('Beans by the shed.')).toBe(way.here);
			expect(text.includes('and peas')).toBe(way.there);
			expect(await workspace.exists('garden-plan-other-device.md')).toBe(way.copy);
			if (way.copy) {
				// Titled apart from the page it copies
				expect(await workspace.read('garden-plan-other-device.md')).toBe(
					'---\ntitle: Garden plan (other device)\n---\nTomatoes along the fence, and peas.\n'
				);
			}
			expect(backup.parents()).toBe(2);
		});
	}

	test('should say where Keep both put the other device’s copy of a daily, titled like the daily', async ({
		page,
		workspace,
		backup
	}) => {
		await workspace.write('2026-11-30.md', 'Morning pages.\n');
		workspace.commit('Add the day');
		await connect(page, workspace, backup);
		backup.other.join();
		await backup.other.save('2026-11-30.md', 'Morning pages, on the train.\n');
		await editAndSave(page, 'Monday, 30 November 2026', 'Morning pages.', ' At home.');

		await actOnBackup(page, /Needs you/, 'Choose');
		await page
			.getByRole('group', { name: 'Choose what to keep' })
			.getByRole('button', { name: 'Keep both' })
			.click();

		// The screen says the choices are saved, and where the copy went
		const done = page.getByRole('region', { name: 'All chosen' });
		await expect(done).toContainText('All chosen · Saved');
		await expect(done).toContainText('Monday, 30 November 2026 (other device)');
		await expect(page.getByText('Nothing to choose')).toHaveCount(0);
		await done.getByRole('button', { name: 'Open' }).click();
		await expect(editor(page)).toContainText('on the train');
		await expect(
			page.getByRole('heading', { name: 'Monday, 30 November 2026 (other device)' })
		).toBeVisible();
		expect(await workspace.read('2026-11-30-other-device.md')).toBe(
			'---\ntitle: 2026-11-30 (other device)\n---\nMorning pages, on the train.\n'
		);
	});

	test('should resolve a page changed on both devices by editing both into one', async ({
		page,
		workspace,
		backup
	}) => {
		await connect(page, workspace, backup);
		backup.other.join();
		await backup.other.save(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes along the fence, and peas.\n'
		);
		await editAndSave(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await expect(await backupBadge(page, /Needs you/)).toBeVisible();

		// The page says so in its floating bar, whose Choose opens both sides
		await sidebarTab(page, 'Home').click();
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true }).click();
		const bar = page.getByRole('toolbar', { name: 'Changed on both devices' });
		await bar.getByRole('button', { name: 'Choose' }).click();
		await page
			.getByRole('group', { name: 'Choose what to keep' })
			.getByRole('button', { name: 'Edit' })
			.click();
		const both = page.getByRole('region', { name: 'Edit both versions into one' });
		await expect(both).toContainText('Beans by the shed.');
		await expect(both).toContainText('and peas.');
		await both.getByRole('textbox').click();
		await page.keyboard.press('Meta+a');
		await page.keyboard.type('---\ntitle: Garden plan\n---\nTomatoes, beans and peas.\n');
		await both.getByRole('button', { name: 'Use this text' }).click();

		await expect(await backupBadge(page, /Backed up/)).toBeVisible();
		expect(await workspace.read('garden-plan.md')).toBe(
			'---\ntitle: Garden plan\n---\nTomatoes, beans and peas.\n'
		);
		expect(await backup.other.read('garden-plan.md')).toBe(
			'---\ntitle: Garden plan\n---\nTomatoes, beans and peas.\n'
		);
	});

	test('should say it is offline, keep the version, and back it up once it can', async ({
		page,
		workspace,
		backup
	}) => {
		await page.addInitScript(() => {
			(window as { kiokuSyncRetryMs?: number }).kiokuSyncRetryMs = 500;
		});
		await connect(page, workspace, backup);
		const git = (...args: string[]): string =>
			execFileSync('git', ['-C', workspace.root, ...args], { encoding: 'utf8' });
		git('remote', 'set-url', 'origin', 'http://127.0.0.1:9/backup.git');

		await editAndSave(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');

		await expect(await backupBadge(page, /Offline, will retry/)).toBeVisible();
		expect(backup.log()).toEqual(['Create workspace']);
		git('remote', 'set-url', 'origin', backup.remote);
		await expect(await backupBadge(page, /Backed up/)).toBeVisible();
		expect(backup.log()[0]).toBe('Edited Garden plan');
	});

	test('should save a version of edits to a page the other device changed, then merge both', async ({
		page,
		workspace,
		backup
	}) => {
		await connect(page, workspace, backup);
		backup.other.join();
		await backup.other.save(
			'welcome.md',
			(await workspace.read('welcome.md')) + '\nA note from the other device.\n'
		);
		await sidebarTab(page, 'Home').click();
		await sidebar(page).getByRole('treeitem', { name: 'Welcome', exact: true }).click();
		await editor(page).getByText('Everything here is a plain file').click();
		await page.keyboard.press('Home');
		await page.keyboard.type('Hello. ');
		await expect.poll(() => workspace.read('welcome.md')).toContain('Hello. ');

		await actOnBackup(page, /Backed up/, 'Sync now');

		await expect.poll(() => backup.parents()).toBe(2);
		const text = await workspace.read('welcome.md');
		expect(text).toContain('Hello. Everything here');
		expect(text).toContain('A note from the other device.');
		await expect(await backupBadge(page, /Backed up/)).toBeVisible();
	});

	test('should wait for a version of unsaved edits to a page the other device changed', async ({
		page,
		workspace,
		backup
	}) => {
		await workspace.saveVersionsByHand(page);
		await connect(page, workspace, backup);
		backup.other.join();
		await backup.other.save(
			'welcome.md',
			'---\ntitle: Welcome\n---\nEverything here is a plain file in a folder you own.\n\n- Pages save as you type\n- Versions are commits\n\nThe pantry still has one jar of marmalade.\n\nA note from the other device.\n'
		);
		await sidebarTab(page, 'Home').click();
		await sidebar(page).getByRole('treeitem', { name: 'Welcome', exact: true }).click();
		await editor(page).getByText('Everything here is a plain file').click();
		await page.keyboard.press('Home');
		await page.keyboard.type('Hello. ');
		await expect.poll(() => workspace.read('welcome.md')).toContain('Hello. ');

		await actOnBackup(page, /Backed up/, 'Sync now');

		await expect(await backupBadge(page, /Needs you/)).toBeVisible();
		expect(await workspace.read('welcome.md')).not.toContain('A note from the other device.');
		await actOnBackup(page, /Needs you/, 'Save version');
		await expect(await backupBadge(page, /Backed up/)).toBeVisible();
		const text = await workspace.read('welcome.md');
		expect(text).toContain('Hello. Everything here');
		expect(text).toContain('A note from the other device.');
	});

	test('should show a backup that takes a while in the background-work line, and leave once done', async ({
		page,
		workspace,
		backup
	}) => {
		await connect(page, workspace, backup);
		// The backup takes a few seconds to take the versions, as a slow network would
		await fs.writeFile(path.join(backup.remote, 'hooks', 'pre-receive'), '#!/bin/sh\nsleep 3\n', {
			mode: 0o755
		});

		await editAndSave(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');

		const line = sidebar(page).getByRole('status', { name: /^Backing up/ });
		await expect(line).toBeVisible();
		await expect.poll(() => backup.log()[0]).toBe('Edited Garden plan');
		await expect(line).toBeHidden();
	});
});
