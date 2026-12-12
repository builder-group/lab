import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Parallel checkouts each need their own ports. The defaults stay clear of `dev:web` on 1460 and 1461.
// eslint-disable-next-line turbo/no-undeclared-env-vars
const port = Number(process.env['KIOKU_E2E_PORT'] ?? '1462');
const bridgePort = port + 1;

// Kioku's records on this Mac, `KIOKU_STATE_DIR`, such as the agents seen through `kioku mcp` and the bridge's settings
// files, one per test's browser context, go to a folder of this run's, never the developer's Application Support. The bridge gets it here and `kioku mcp` in
// tests/e2e/support/mcp.ts. Workers load this config again and inherit the runner's folder, so only the runner makes
// and removes it.
// eslint-disable-next-line turbo/no-undeclared-env-vars
process.env['KIOKU_E2E_STATE_DIR'] ??= newStateDir();
// eslint-disable-next-line turbo/no-undeclared-env-vars
const stateDir = process.env['KIOKU_E2E_STATE_DIR'];

function newStateDir(): string {
	const dir = mkdtempSync(path.join(os.tmpdir(), 'kioku-e2e-state-'));
	process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
	return dir;
}

// The app runs in WKWebView on macOS
const webkit = { ...devices['Desktop Safari'] };

export default defineConfig({
	testDir: 'tests/e2e',
	testMatch: '*.e2e.ts',
	outputDir: '.local/e2e/results',
	// One set of images, whichever project takes them, since every project runs WebKit
	snapshotPathTemplate: '{testDir}/{testFilePath}-snapshots/{arg}-webkit-{platform}{ext}',
	reporter: 'line',
	fullyParallel: true,
	// Each worker runs its own WebKit. Three finish a run in about two thirds of the time two take and leave an 18 GB
	// Mac responsive; four gain little more. KIOKU_E2E_WORKERS sets another number, such as 2 beside heavy work.
	// eslint-disable-next-line turbo/no-undeclared-env-vars
	workers: Number(process.env['KIOKU_E2E_WORKERS'] ?? '3'),
	// Generous, since the suites share one debug build of the Rust side and Vite's unbundled dev build, and run
	// beside other work. A test that needs longer, such as one writing a thousand pages, says so with `test.slow()`.
	timeout: 60_000,
	expect: { timeout: 10_000 },
	use: {
		baseURL: `http://localhost:${port}`,
		trace: 'retain-on-failure'
	},
	projects: [
		// `pnpm e2e`: behavior, without timings and screenshots, which depend on the machine
		{ name: 'app', use: webkit, grepInvert: /@perf|@visual/ },
		// `pnpm e2e:perf`: the budgets, run on a quiet machine. Tests tagged `@budget` also run in `app`, without
		// their budget, see `budget()` in tests/e2e/support/fixtures.ts.
		{ name: 'perf', use: webkit, grep: /@perf|@budget/ },
		// `pnpm e2e:visual`: the screenshots, whose images belong to macOS and WebKit
		{ name: 'visual', use: webkit, grep: /@visual/ }
	],
	webServer: [
		{
			// The real Rust commands; the first build takes a few minutes
			command: `cargo build --manifest-path src-tauri/Cargo.toml && target/debug/kioku serve --port ${bridgePort} --origin http://localhost:${port}`,
			url: `http://127.0.0.1:${bridgePort}/`,
			timeout: 10 * 60_000,
			stdout: 'pipe',
			// tests/e2e/shell/notion-api.e2e.ts serves a stand-in for Notion's API there
			env: {
				KIOKU_STATE_DIR: stateDir,
				KIOKU_NOTION_API_URL: `http://127.0.0.1:${port + 2}`,
				// Apps' requests go to the stand-in for the web below, so no test reaches the real web
				KIOKU_APPS_WEB_URL: `http://127.0.0.1:${port + 3}`,
				// The sites the embed tests serve on this Mac count as the web, which the app's fetches are kept to
				KIOKU_LOCAL_SITES: '1',
				KIOKU_NOTION_RATE: '50',
				// The sidebar at the Mac's default size whatever this Mac is set to; a test switches it through the
				// window's dev hook, see tests/e2e/shell/sizes.e2e.ts
				KIOKU_SIDEBAR_SIZE: 'medium'
			}
		},
		{
			// The web as apps' tests see it, see tests/e2e/support/web-stand-in.ts
			command: `node tests/e2e/support/web-stand-in.ts ${port + 3}`,
			url: `http://127.0.0.1:${port + 3}/health`
		},
		{
			command: `pnpm exec vite dev --port ${port}`,
			url: `http://localhost:${port}`,
			env: { VITE_KIOKU_BRIDGE: `http://127.0.0.1:${bridgePort}` }
		}
	]
});
