import { execFileSync, spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { test as base, expect, type Locator, type Page, type Request } from '@playwright/test';
import { parse as parseYaml } from 'yaml';

/**
 * Playwright's `test` with a fresh workspace per test: a temporary copy of `e2e/fixtures/basic`, made
 * a git repository with one version. The test plays another app by writing files in it directly, and an agent
 * through the real `kioku mcp`. `playground` is the same for the [playground](../playground/README.md) without its
 * big database, and `visual` for `e2e/fixtures/visual`, a page with one of each block and a database with every layout.
 */
export const test = base.extend<{
	workspace: TWorkspace;
	playground: TWorkspace;
	visual: TWorkspace;
}>({
	page: async ({ page }, provide) => {
		trackCalls(page);
		// Toasts stay until a test acts on them or dismisses them, see `TIMEOUT` in src/components/display/Toast.tsx
		await page.addInitScript(() => {
			(window as { kiokuToastTimeout?: number }).kiokuToastTimeout = 10 * 60_000;
		});
		const violations = await watchPolicy(page);
		const errors = await watchErrors(page);
		await provide(page);
		expect(violations, 'What the content security policy refused').toEqual([]);
		expect(errors, 'What the window threw and no one caught').toEqual([]);
	},
	workspace: async ({ page }, provide) => {
		await withWorkspace('basic', page, provide);
	},
	playground: async ({ page }, provide) => {
		await withWorkspace('playground', page, provide);
	},
	visual: async ({ page }, provide) => {
		await withWorkspace('visual', page, provide);
	}
});

async function withWorkspace(
	fixture: string,
	page: Page,
	provide: (workspace: TWorkspace) => Promise<void>
): Promise<void> {
	const workspace = await createWorkspace(fixture);
	await provide(workspace);
	await page.close();
	await workspace.remove();
}

// Matches playwright.config.ts, which starts the bridge one port above Vite
// eslint-disable-next-line turbo/no-undeclared-env-vars
const BRIDGE = `http://127.0.0.1:${Number(process.env['KIOKU_E2E_PORT'] ?? '1462') + 1}`;

/** Calls a Rust command through the dev bridge, the way the web build does */
export async function invoke<T>(command: string, args: Record<string, unknown>): Promise<T> {
	const response = await fetch(`${BRIDGE}/invoke/${command}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(args)
	});
	const body = (await response.json()) as T | { error: { kind: string; message: string } };
	if (!response.ok) {
		const { error } = body as { error: { kind: string; message: string } };
		throw new Error(`${command}: ${error.kind}: ${error.message}`);
	}
	return body as T;
}

export { expect };

/**
 * A timing budget for `expect`, held only in the `perf` project: the default run checks that the thing happens, with
 * the usual timeout, since a loaded machine misses a budget of half a second. Tag the test `@budget`.
 */
export function budget(ms: number): { timeout?: number } {
	return test.info().project.name === 'perf' ? { timeout: ms } : {};
}

/**
 * Collects what the window's content security policy refuses, Vite's copy of `devCsp` in tauri.conf.json, so every
 * test fails on a block, a library or a load the policy doesn't allow. Frames keep their own policies.
 */
async function watchPolicy(page: Page): Promise<string[]> {
	const violations: string[] = [];
	await page.exposeFunction('__kiokuPolicyViolation', (violation: string) => {
		violations.push(violation);
	});
	await page.addInitScript(() => {
		if (window !== window.top) {
			return;
		}
		document.addEventListener('securitypolicyviolation', (event) => {
			const report = (window as unknown as { __kiokuPolicyViolation: (v: string) => void })
				.__kiokuPolicyViolation;
			report(`${event.effectiveDirective} refused ${event.blockedURI || 'inline'}`);
		});
	});
	return violations;
}

/**
 * Collects the errors the window throws and the promises it leaves rejected that nothing catches, so every test fails
 * on one, except those in `HARMLESS`. Once the window is leaving, such as for a reload, its calls to Rust through the
 * bridge are cut off and fail, which the app in Tauri never sees, so those are left out.
 */
async function watchErrors(page: Page): Promise<string[]> {
	const errors: string[] = [];
	await page.exposeFunction('__kiokuWindowError', (message: string) => {
		if (!HARMLESS.some((pattern) => pattern.test(message))) {
			errors.push(message);
		}
	});
	await page.addInitScript(() => {
		if (window !== window.top) {
			return;
		}
		const report = (window as unknown as { __kiokuWindowError: (message: string) => void })
			.__kiokuWindowError;
		let isLeaving = false;
		window.addEventListener('beforeunload', () => (isLeaving = true));
		window.addEventListener('pagehide', () => (isLeaving = true));
		window.addEventListener('error', (event) => {
			if (!isLeaving) {
				report(event.message);
			}
		});
		window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
			if (!isLeaving) {
				const reason: unknown = event.reason;
				report(reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason));
			}
		});
	});
	return errors;
}

/** Errors that say nothing is wrong, each with why */
const HARMLESS: RegExp[] = [
	// WebKit's word for a resize observer whose callback changed sizes again within a frame; it delivers the rest in
	// the next, so nothing is lost
	/ResizeObserver loop/
];

// The window's calls to Rust through the bridge not answered yet, per page
const pendingCalls = new WeakMap<Page, Set<Request>>();

function trackCalls(page: Page): void {
	const pending = new Set<Request>();
	pendingCalls.set(page, pending);
	page.on('request', (request) => {
		if (request.url().includes('/invoke/')) {
			pending.add(request);
		}
	});
	page.on('requestfinished', (request) => pending.delete(request));
	page.on('requestfailed', (request) => pending.delete(request));
}

/**
 * Waits until what the window was about to do has been done: a timer of `ms` in the window, which fires after its
 * own shorter timers such as the editor's 300 ms save, however loaded the machine, then every call to Rust answered.
 * For checks that something was not written, where a fixed wait would pass early on a slow run.
 */
export async function settled(page: Page, ms = 500): Promise<void> {
	await page.evaluate((delay) => new Promise((resolve) => setTimeout(resolve, delay)), ms);
	await expect.poll(() => pendingCalls.get(page)?.size ?? 0).toBe(0);
}

export { toggle } from '../src/modules/editor/testing/markdown';

/**
 * Clicks `control`, which shows while `hovered` is hovered, such as a row's More or a link's card. A redraw under
 * the pointer can hide it again before the click, as a save's answer or a re-sorted list does on a loaded run, so
 * it hovers again, coming from elsewhere, until the click lands. `options` are the click's, such as a right click.
 */
export async function clickOnHover(
	hovered: Locator,
	control: Locator,
	options: Parameters<Locator['click']>[0] = {}
): Promise<void> {
	await expect(async () => {
		// From elsewhere, since a pointer already resting there moves nowhere and shows nothing
		await hovered.page().mouse.move(0, 0);
		await hovered.hover();
		// eslint-disable-next-line no-restricted-syntax -- this is the one place a hover is followed by a click
		await control.click({ timeout: 2000, ...options });
	}).toPass();
}

export function sidebar(page: Page): Locator {
	return page.getByRole('navigation', { name: 'Sidebar' });
}

/** Opens Trash from the workspace menu at the sidebar's foot and returns its popover */
export async function openTrash(page: Page): Promise<Locator> {
	await sidebar(page).locator('footer').getByRole('button').first().click();
	await page.getByRole('menuitem', { name: 'Trash', exact: true }).click();
	const trash = page.getByRole('dialog', { name: 'Trash', exact: true });
	await expect(trash).toBeVisible();
	return trash;
}

/** Shows Versions with ⇧⌘G, its Changes expanded, and returns the sidebar */
export async function showChanges(page: Page): Promise<Locator> {
	await page.keyboard.press('Meta+Shift+g');
	await expect(sidebarTab(page, 'Versions')).toHaveAttribute('aria-selected', 'true');
	return sidebar(page);
}

/** One of the sidebar's tabs, one per mode: Home, Versions or Settings */
export function sidebarTab(page: Page, name: 'Home' | 'Versions' | 'Settings'): Locator {
	return sidebar(page).getByRole('tablist', { name: 'Sidebar tabs' }).getByRole('tab', { name });
}

/** The window's tabs, without the sidebar's */
export function windowTabs(page: Page): Locator {
	return page.getByRole('tablist', { name: 'Tabs', exact: true }).getByRole('tab');
}

/** A section of the Versions sidebar, Changes or History */
export function versionsPart(page: Page, name: 'Changes' | 'History'): Locator {
	return sidebar(page).getByRole('region', { name, exact: true });
}

/** Changes in the Versions sidebar: every file not in a version yet */
export function changesList(page: Page): Locator {
	return versionsPart(page, 'Changes');
}

/** Shows Versions and returns History's list of versions by day */
export async function showHistory(page: Page): Promise<Locator> {
	await showChanges(page);
	return historyList(page);
}

/** History's versions by day, newest first */
export function historyList(page: Page): Locator {
	return versionsPart(page, 'History').getByRole('list', { name: 'Versions', exact: true });
}

/** The open page's editor */
export function editor(page: Page): Locator {
	return page.getByRole('textbox', { name: 'Page text' });
}

/** A window tab by its title, not one of the sidebar's */
export function windowTab(page: Page, name: string): Locator {
	return page
		.getByRole('tablist', { name: 'Tabs', exact: true })
		.getByRole('tab', { name, exact: true });
}

/** Opens Welcome in the current tab and Garden plan in a tab behind it */
export async function openTwoTabs(page: Page): Promise<void> {
	await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
	await sidebar(page)
		.getByRole('treeitem', { name: 'Garden plan' })
		.click({ modifiers: ['Meta'] });
	await expect(windowTabs(page)).toHaveCount(2);
}

/** A changed file's row in Changes, by the title it shows */
export function changeRow(page: Page, title: string): Locator {
	return changesList(page)
		.getByRole('treeitem')
		.filter({ has: page.getByRole('button', { name: title, exact: true }) });
}

/** Moves the sidebar's row `title` to Trash from its More menu */
export async function moveToTrash(page: Page, title: string): Promise<void> {
	const item = sidebar(page).getByRole('treeitem', { name: title, exact: true }).first();
	await clickOnHover(item, item.getByRole('button', { name: 'More' }));
	await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
	await expect(item).toBeHidden();
}

/**
 * Opens the app on `workspace` and the page `title` in it. With `text`, it first writes the page's file, `file` or
 * `<title>.md`, and saves it in a version, so the page opens as the person's own.
 */
export async function openPage(
	page: Page,
	workspace: TWorkspace,
	title: string,
	text?: string,
	file = `${title}.md`
): Promise<void> {
	if (text != null) {
		await workspace.write(file, text);
		workspace.commit();
	}
	await workspace.open(page);
	await sidebar(page).getByRole('treeitem', { name: title, exact: true }).click();
	await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue(title);
	await expect(editor(page)).toBeVisible();
}

/** `openPage` on a page written as Kioku writes a new one: `title:` first, in a file named by the title's slug */
export async function openTitledPage(
	page: Page,
	workspace: TWorkspace,
	title: string,
	text: string
): Promise<void> {
	const file = `${title.toLowerCase().replace(/\s+/g, '-')}.md`;
	await openPage(page, workspace, title, titled(title, text), file);
}

/** A page's text with `title:` as its one property, as Kioku writes a new page */
export function titled(title: string, text: string): string {
	return `---\ntitle: ${title}\n---\n${text}`;
}

/** The open page's top-level or nested block of `kind`, such as `image` or `code` */
export function block(page: Page, kind: string): Locator {
	return editor(page).locator(`.kk-block[data-kind="${kind}"]`);
}

/** Puts the caret on a new empty line after the line reading `text` */
export async function newLine(page: Page, text: string): Promise<void> {
	await editor(page).getByText(text, { exact: true }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
}

/** Pastes as another app's copy would, since WebKit's clipboard can't be written in tests */
export async function paste(target: Locator, data: Record<string, string>): Promise<void> {
	await target.evaluate((element, entries) => {
		const transfer = new DataTransfer();
		for (const [type, value] of Object.entries(entries)) {
			transfer.setData(type, value);
		}
		element.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
		);
	}, data);
}

/** Opens the database `name` from the sidebar */
export async function openDatabase(page: Page, name: string): Promise<void> {
	await sidebar(page).getByRole('treeitem', { name, exact: true }).click();
	await expect(page.getByRole('heading', { name })).toBeVisible();
}

/** The table cell of a row's property, found by the column's header */
export async function cell(page: Page, title: string, column: string): Promise<Locator> {
	await expect(page.getByRole('columnheader', { name: column })).toBeVisible();
	const headers = (await page.getByRole('columnheader').allInnerTexts()).map((t) => t.trim());
	const index = headers.indexOf(column);
	expect(index, column).toBeGreaterThan(-1);
	return page.getByRole('row').filter({ hasText: title }).locator('td').nth(index);
}

/**
 * The window's calls to Rust from now on, each as its command and what it names: the path it reads or writes, such
 * as `read_text welcome.md`, or the database it queries, such as `query_rows Tasks`
 */
export function recordCalls(page: Page): () => string[] {
	const calls: string[] = [];
	page.on('request', (request) => {
		const command = /\/invoke\/(\w+)$/.exec(request.url())?.[1];
		if (command == null) {
			return;
		}
		const args = (request.postDataJSON() ?? {}) as { path?: unknown; query?: { folder?: unknown } };
		const named = command === 'query_rows' ? args.query?.folder : args.path;
		calls.push(typeof named === 'string' ? `${command} ${named}` : command);
	});
	return () => calls;
}

export interface TBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

/**
 * Where an element is on screen, failing when it isn't shown. A check of where things are reads it inside
 * `expect.poll`, so a layout still settling after a resize, an open or a scroll passes once it settles.
 */
export async function box(locator: Locator): Promise<TBox> {
	const found = await locator.boundingBox();
	if (found == null) {
		throw new Error('Not on screen');
	}
	return found;
}

export function overlaps(a: TBox, b: TBox): boolean {
	return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** A gray PNG of a size, for an image with room to resize or a preview a site serves */
export function png(width: number, height: number): Buffer {
	const row = Buffer.alloc(width * 3 + 1, 160);
	row[0] = 0;
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	// 8 bits per channel, RGB
	header[8] = 8;
	header[9] = 2;
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		pngChunk('IHDR', header),
		pngChunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
		pngChunk('IEND', Buffer.alloc(0))
	]);
}

function pngChunk(type: string, data: Buffer): Buffer {
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length);
	const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(body));
	return Buffer.concat([length, body, crc]);
}

function crc32(bytes: Buffer): number {
	let crc = -1;
	for (const byte of bytes) {
		crc ^= byte;
		for (let k = 0; k < 8; k++) {
			crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
		}
	}
	return ~crc >>> 0;
}

/** A page's file as a reader of the format reads it: its title, its other properties and its body */
export interface TPageRead {
	title?: string;
	properties: Record<string, unknown>;
	body: string;
}

/**
 * Waits until the page `file` reads as `expected`, comparing values rather than bytes: how frontmatter is written,
 * its quoting, key order and list layout, is `kioku-format`'s to test. A test whose subject is the bytes, such as a
 * page left untouched or another app's edit kept, compares the file instead.
 */
export async function expectPage(
	workspace: TWorkspace,
	file: string,
	expected: { title?: string; properties?: Record<string, unknown>; body: string }
): Promise<void> {
	const wanted: TPageRead = { properties: expected.properties ?? {}, body: expected.body };
	if (expected.title != null) {
		wanted.title = expected.title;
	}
	await expect.poll(() => readPage(workspace, file).catch(() => null)).toEqual(wanted);
}

/** The page `file` read as `expectPage` compares it */
export async function readPage(workspace: TWorkspace, file: string): Promise<TPageRead> {
	return pageOf(await workspace.read(file));
}

/** A page's text read as `expectPage` compares it, such as a page as a version saved it */
export function pageOf(text: string): TPageRead {
	const front = /^---\n([\s\S]*?)^---(?:\n|$)/m.exec(text);
	if (front == null) {
		return { properties: {}, body: text };
	}
	const { title, ...properties } = (parseYaml(front[1] ?? '') ?? {}) as Record<string, unknown>;
	const read: TPageRead = { properties, body: text.slice(front[0].length) };
	if (title != null) {
		read.title = String(title);
	}
	return read;
}

/** Titles of the database rows in the table, top to bottom */
export async function rowTitles(page: Page): Promise<string[]> {
	const firstCells = page
		.getByRole('grid', { name: 'Pages' })
		.getByRole('row')
		.locator('td:first-child');
	// The title, without the Open button beside it
	const texts = await firstCells.locator('[data-row-title]').allInnerTexts();
	return texts.map((text) => text.trim()).filter((text) => text !== '');
}

export interface TWorkspace {
	root: string;
	/** Opens the app on this workspace */
	open: (page: Page) => Promise<void>;
	read: (file: string) => Promise<string>;
	/** Writes a file like an agent or another app would, outside Kioku, making the folders it is in */
	write: (file: string, content: string) => Promise<void>;
	exists: (file: string) => Promise<boolean>;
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

const PLAYGROUND = path.join(import.meta.dirname, '..', 'playground', 'workspace');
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
	return {
		root,
		open: async (page) => {
			await page.goto(`/?workspace=${encodeURIComponent(root)}`);
			await expect(page.getByRole('navigation', { name: 'Sidebar' })).toBeVisible();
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
		commit: (message = 'Set up test') => {
			git('add', '-A');
			git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message);
		},
		saveVersionsByHand: async (page) => {
			// The record `VersionsCx` keeps, see src/environment/device-storage.ts
			await page.addInitScript((key) => {
				const value = { isAutomatic: false, idleMinutes: 15, isBackupAfterVersion: true };
				localStorage.setItem(key, JSON.stringify({ $schema: 'versions@1', value }));
			}, `kioku:versions:${root}`);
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
		await fs.cp(path.join(import.meta.dirname, 'fixtures', fixture), root, { recursive: true });
	}
	const git = (...args: string[]): string =>
		execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
	git('init', '-q', '-b', 'main');
	git('config', 'user.name', 'Kioku Test');
	git('config', 'user.email', 'test@kioku.localhost');
	git('add', '-A');
	git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'Create workspace');
	return root;
}

// Built by playwright.config.ts before the tests run
const KIOKU = path.join(import.meta.dirname, '..', 'target', 'debug', 'kioku');
// This run's folder for Kioku's records on this Mac, shared with the bridge, see playwright.config.ts
// eslint-disable-next-line turbo/no-undeclared-env-vars
const STATE_DIR = process.env['KIOKU_E2E_STATE_DIR'];

/**
 * Calls one MCP tool through `kioku mcp` on `root`, as the agent Claude Code's client names, in `session`. Resolves to
 * the tool's text, and rejects with it when the tool fails.
 */
async function callTool(
	root: string,
	agent: { name: string; session: string },
	tool: string,
	args: Record<string, unknown>
): Promise<string> {
	if (STATE_DIR == null) {
		throw new Error('KIOKU_E2E_STATE_DIR is unset: run the tests through playwright.config.ts');
	}
	const child = spawn(KIOKU, ['mcp'], {
		env: {
			...process.env,
			KIOKU_WORKSPACE: root,
			KIOKU_STATE_DIR: STATE_DIR,
			CLAUDE_CODE_SESSION_ID: agent.session
		},
		stdio: ['pipe', 'pipe', 'inherit']
	});
	const lines = readline.createInterface({ input: child.stdout });
	const waiting = new Map<number, (message: TRpcMessage) => void>();
	lines.on('line', (line) => {
		const message = JSON.parse(line) as TRpcMessage;
		if (message.id != null) {
			waiting.get(message.id)?.(message);
		}
	});
	// A server that fails to start or dies fails the call at once, rather than at the test's timeout
	const ended = new Promise<never>((_, reject) => {
		child.once('error', reject);
		child.once('exit', (code, signal) => {
			reject(new Error(`kioku mcp ended before answering ${tool} (${signal ?? `exit ${code}`})`));
		});
	});
	ended.catch(() => undefined);
	// Writing to a server that died is told by `ended`
	child.stdin.on('error', () => undefined);
	const request = (id: number, method: string, params: unknown): Promise<TRpcMessage> =>
		Promise.race([
			new Promise<TRpcMessage>((resolve) => {
				waiting.set(id, resolve);
				child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
			}),
			ended
		]);
	try {
		await request(1, 'initialize', {
			protocolVersion: '2025-06-18',
			capabilities: {},
			clientInfo: { name: 'claude-code', title: agent.name, version: '1.0.0' }
		});
		child.stdin.write(
			`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`
		);
		const answer = await request(2, 'tools/call', { name: tool, arguments: args });
		const text =
			answer.result?.content?.map((c) => c.text).join('\n') ?? answer.error?.message ?? '';
		if (answer.result?.isError === true || answer.error != null) {
			throw new Error(`${tool}: ${text}`);
		}
		return text;
	} finally {
		child.stdin.end();
		lines.close();
	}
}

interface TRpcMessage {
	id?: number;
	result?: { content?: { text: string }[]; isError?: boolean };
	error?: { message: string };
}
