import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { invoke, presetDeviceSetting } from './calls';
import { callTool } from './mcp';

export interface TWorkspace {
	root: string;
	/** Opens the app on this workspace */
	open: (page: Page) => Promise<void>;
	/**
	 * Opens the workspace in Rust, as the app does before its first command, for a test that calls Rust before a
	 * window opens it; once is enough
	 */
	opened: () => Promise<string>;
	read: (file: string) => Promise<string>;
	/** Writes a file like an agent or another app would, outside Kioku, making the folders it is in */
	write: (file: string, content: string) => Promise<void>;
	exists: (file: string) => Promise<boolean>;
	/**
	 * The file of the page titled `title`, as Rust lists the workspace's titles, `null` while none has it, so a test
	 * finds a page by its title rather than by a copy of how its file is named
	 */
	pathOf: (title: string) => Promise<string | null>;
	/** Saves every file as it is now in a version, so pages written by the test open as the person's own */
	commit: (message?: string) => void;
	/** Makes versions only when saved by hand in this workspace, for the next page load */
	saveVersionsByHand: (page: Page) => Promise<void>;
	/** Version messages, newest first */
	versions: () => string[];
	/** The whole message of the last version, trailers included */
	lastVersion: () => string;
	/** The whole message of the version `skip` versions before the last */
	log: (skip: number) => string;
	/** An agent connected through `kioku mcp`, one session per name */
	agent: (name?: string) => TAgent;
	/** Deletes the folder, once the window on it is closed */
	remove: () => Promise<void>;
}

/** An agent's MCP tools, each call a short `kioku mcp` session as that agent */
export interface TAgent {
	call: (tool: string, args: Record<string, unknown>) => Promise<string>;
	/** Writes `text` as the page's whole new text, from the page as it is now */
	edit: (file: string, text: string, reason: string, summary?: string) => Promise<string>;
	/** Replaces `find`, which the page holds once, from the page as it is now */
	replace: (file: string, find: string, replace: string, reason: string) => Promise<string>;
}

const PLAYGROUND = path.join(import.meta.dirname, '..', '..', 'playground', 'workspace');
// The playground's database of 1,500 rows, which every test would otherwise copy, version and index
const INVENTORY = path.join(PLAYGROUND, 'inventory');

/**
 * A fresh workspace from `e2e/fixtures/<fixture>` or the playground, for a suite that shares one between its tests
 * or needs more than the fixtures give. The playground comes without `inventory/`, unless `inventory` asks for it.
 */
export async function createWorkspace(
	fixture: string,
	{ inventory = false }: { inventory?: boolean } = {}
): Promise<TWorkspace> {
	// Real path, since macOS links the temp folder and the app shows paths as git reports them
	const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'kioku-e2e-')));
	await fs.cp(await template(fixture, inventory), root, { recursive: true });
	const git = (...args: string[]): string =>
		execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
	// The version is made now, as the app shows when a page was edited
	git('-c', 'commit.gpgsign=false', 'commit', '-q', '--amend', '--no-edit', '--reset-author');

	const resolve = (file: string): string => path.join(root, file);
	let opening: Promise<unknown> | null = null;
	const opened = async (): Promise<string> => {
		opening ??= invoke('open_workspace', { path: root });
		await opening;
		return root;
	};
	return {
		root,
		opened,
		open: async (page) => {
			// The window hears Rust's events, such as an outside write's, on the bridge's `/events` stream, which can
			// connect after the sidebar shows on a loaded machine, and an event sent before then is lost. The app in
			// Tauri has no such gap, since its events stay in the process. The bridge has the stream once it sent its
			// headers.
			const events = page.waitForResponse(
				(response) => new URL(response.url()).pathname === '/events'
			);
			await page.goto(`/?workspace=${encodeURIComponent(root)}`);
			await expect(page.getByRole('navigation', { name: 'Sidebar' })).toBeVisible();
			await events;
		},
		read: (file) => fs.readFile(resolve(file), 'utf8'),
		write: async (file, content) => {
			await fs.mkdir(path.dirname(resolve(file)), { recursive: true });
			await fs.writeFile(resolve(file), content);
		},
		exists: (file) =>
			fs.access(resolve(file)).then(
				() => true,
				() => false
			),
		pathOf: async (title) => {
			// Titles in words, as the window shows them
			const titles = await invoke<{ shown: Record<string, string> }>('page_titles', {
				rootPath: await opened(),
				// This machine's day, `YYYY-MM-DD`, as the window passes its own
				today: new Date().toLocaleDateString('sv')
			});
			return Object.entries(titles.shown).find(([, named]) => named === title)?.[0] ?? null;
		},
		commit: (message = 'Set up test') => {
			git('add', '-A');
			git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message);
		},
		saveVersionsByHand: async (page) => {
			// The setting `VersionsCx` keeps for the workspace
			const value = { isAutomatic: false, idleMinutes: 15, isBackupAfterVersion: true };
			await presetDeviceSetting(page, 'versions', value, root);
		},
		versions: () => git('log', '--format=%s').trim().split('\n'),
		lastVersion: () => git('log', '-1', '--format=%B').trim(),
		log: (skip) => git('log', '-1', `--skip=${skip}`, '--format=%B').trim(),
		agent: (name = 'Claude Code') => {
			const session = `e2e-${path.basename(root)}-${name.replace(/\W/g, '-')}`;
			const call = (tool: string, args: Record<string, unknown>): Promise<string> =>
				callTool(root, { name, session }, tool, args);
			return {
				call,
				edit: async (file, text, reason, summary) => {
					const page = JSON.parse(await call('read_page', { path: file })) as { base_id: string };
					return call('edit_page', { path: file, base_id: page.base_id, text, reason, summary });
				},
				replace: async (file, find, replace, reason) => {
					const page = JSON.parse(await call('read_page', { path: file })) as { base_id: string };
					const edits = [{ find, replace }];
					return call('edit_page', { path: file, base_id: page.base_id, edits, reason });
				}
			};
		},
		// The bridge may still be writing its records in the folder, so the removal tries again
		remove: () => fs.rm(root, { recursive: true, force: true, maxRetries: 5 })
	};
}

// Each worker makes a fixture's repository once and copies it, .git included, for every test
const templates = new Map<string, Promise<string>>();

/** A git repository of the fixture with one version, made once per worker and never opened by the app */
function template(fixture: string, inventory: boolean): Promise<string> {
	const key = `${fixture}${inventory ? '+inventory' : ''}`;
	let made = templates.get(key);
	if (made == null) {
		made = makeTemplate(fixture, inventory);
		templates.set(key, made);
	}
	return made;
}

async function makeTemplate(fixture: string, inventory: boolean): Promise<string> {
	const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kioku-e2e-template-'));
	process.once('exit', () => rmSync(root, { recursive: true, force: true }));
	if (fixture === 'playground') {
		await fs.cp(PLAYGROUND, root, {
			recursive: true,
			filter: (source) => inventory || source !== INVENTORY
		});
	} else {
		await fs.cp(path.join(import.meta.dirname, '..', 'fixtures', fixture), root, {
			recursive: true
		});
	}
	const git = (...args: string[]): string =>
		execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
	git('init', '-q', '-b', 'main');
	git('config', 'user.name', 'Kioku Test');
	git('config', 'user.email', 'test@kioku.localhost');
	// No automatic maintenance in the background, whose lock files a copy of the template would race; each test's
	// workspace keeps this config, as a copy of the folder
	git('config', 'maintenance.auto', 'false');
	git('config', 'gc.auto', '0');
	git('add', '-A');
	git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'Create workspace');
	return root;
}
