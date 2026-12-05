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
 * own shorter timers such as the editor's 300 ms save, however loaded the machine, then every call to Rust answered.
 * For checks that something was not written, where a fixed wait would pass early on a slow run.
 */
export async function settled(page: Page, ms = 500): Promise<void> {
	await page.evaluate((delay) => new Promise((resolve) => setTimeout(resolve, delay)), ms);
	await expect.poll(() => pendingCalls.get(page)?.size ?? 0).toBe(0);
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
