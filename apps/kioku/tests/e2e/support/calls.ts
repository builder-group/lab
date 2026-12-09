import { expect, type Page, type Request } from '@playwright/test';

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

/*
 * The person's settings in a test: the bridge keeps a settings file for each browser profile, named by an id in the
 * page's storage, see src/environment/host/bridge.ts, so each test's browser context has its own.
 */

/** The settings of `page`'s browser profile as its settings file holds them */
export async function deviceSettings(page: Page): Promise<Record<string, unknown>> {
	const profile = await page.evaluate(
		() =>
			(
				JSON.parse(localStorage.getItem('kioku:settings-profile') ?? 'null') as {
					value?: string;
				} | null
			)?.value
	);
	return invoke('device_settings', { profile });
}

/** Sets a setting, or one workspace's with `scope`, for the windows `page` opens from now on */
export async function presetDeviceSetting(
	page: Page,
	key: string,
	value: unknown,
	scope: string | null = null
): Promise<void> {
	let profile = PROFILES.get(page);
	if (profile == null) {
		profile = `e2e-${crypto.randomUUID()}`;
		PROFILES.set(page, profile);
		await page.addInitScript((id) => {
			const record = { $schema: 'settings-profile@1', value: id };
			localStorage.setItem('kioku:settings-profile', JSON.stringify(record));
		}, profile);
	}
	const change = { key, scope, value, source: 'e2e', serial: ++presets };
	await invoke('set_device_setting', { profile, change });
}

const PROFILES = new WeakMap<Page, string>();
let presets = 0;

// The window's calls to Rust through the bridge not answered yet, per page
const pendingCalls = new WeakMap<Page, Set<Request>>();

/** Keeps the calls to Rust `page` has not had answered yet, for `settled` */
export function trackCalls(page: Page): void {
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
 * own shorter timers, such as a database's reading again after a change, however loaded the machine; then the
 * window's `whenIdle`, see src/lib/idle.ts, which holds while a write, a save, a read again, the change list or an
 * editor's typing is on its way, and while an event Rust sent with an answer hasn't arrived, so it can't return
 * between two links of a chain; then every call to Rust answered. For checks that something was not written, and
 * steps that act after a write, where a fixed wait would pass early on a slow run.
 */
export async function settled(page: Page, ms = 500): Promise<void> {
	await page.evaluate((delay) => new Promise((resolve) => setTimeout(resolve, delay)), ms);
	await whenIdle(page);
	await expect.poll(() => pendingCalls.get(page)?.size ?? 0).toBe(0);
}

/** Waits for the window's `whenIdle`, failing with the parts still busy after `timeout` */
export async function whenIdle(page: Page, timeout = 30_000): Promise<void> {
	const busy = await page.evaluate(async (ms) => {
		const hooks = (window as unknown as { __kioku?: TIdleHooks }).__kioku;
		if (hooks?.whenIdle == null) {
			return [];
		}
		const timer = new Promise<'late'>((resolve) => setTimeout(() => resolve('late'), ms));
		return (await Promise.race([hooks.whenIdle(), timer])) === 'late' ? hooks.busyParts() : [];
	}, timeout);
	expect(busy, 'What the window still had on its way').toEqual([]);
}

interface TIdleHooks {
	whenIdle: () => Promise<void>;
	busyParts: () => string[];
}

/**
 * Holds the window's calls of `command` until the answered function is called, so a test can pin an order the app
 * leaves to timing, such as an agent's edit landing before the save of typing. Calls after the release go through.
 */
export async function holdCalls(page: Page, command: string): Promise<() => void> {
	let release = (): void => undefined;
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(`**/invoke/${command}`, async (route) => {
		await held;
		await route.continue();
	});
	return release;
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
