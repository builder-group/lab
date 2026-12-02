import { test as base, expect, type Page } from '@playwright/test';
import { trackCalls } from './calls';
import { createWorkspace, type TWorkspace } from './workspace';

/**
 * Playwright's `test` with a fresh workspace per test: a temporary copy of `tests/e2e/fixtures/basic`, made a git
 * repository with one version. The test plays another app by writing files in it directly, and an agent through the
 * real `kioku mcp`. `playground` is the same for the [playground](../../../playground/README.md) without its big
 * database, and `visual` for `tests/e2e/fixtures/visual`, a page with one of each block and a database with every
 * layout.
 */
export const test = base.extend<{
	workspace: TWorkspace;
	playground: TWorkspace;
	visual: TWorkspace;
}>({
	page: async ({ page }, provide) => {
		const guarded = await guard(page);
		await provide(page);
		guarded.check();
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

/**
 * Watches a window as every test's is watched: its calls to Rust, which `settled` waits for, toasts that stay until a
 * test acts on them, and what the content security policy refuses and the window throws, which `check` fails on. The
 * `page` fixture guards its window; a window a suite opens itself, such as one shared by a worker's tests, is guarded
 * here too and checked after each test.
 */
export async function guard(page: Page): Promise<{ check: () => void }> {
	trackCalls(page);
	// Toasts stay until a test acts on them or dismisses them, see `TIMEOUT` in src/components/display/Toast.tsx
	await page.addInitScript(() => {
		(window as { kiokuToastTimeout?: number }).kiokuToastTimeout = 10 * 60_000;
	});
	const violations = await watchPolicy(page);
	const errors = await watchErrors(page);
	return {
		check: () => {
			const refused = violations.splice(0);
			const thrown = errors.splice(0);
			expect(refused, 'What the content security policy refused').toEqual([]);
			expect(thrown, 'What the window threw and no one caught').toEqual([]);
		}
	};
}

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
