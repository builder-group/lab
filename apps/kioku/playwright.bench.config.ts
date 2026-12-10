import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/*
 * `pnpm bench`: what a person waits for on a big workspace, timed in WebKit against the window's release bundle and
 * the Rust side built with the release build's optimizations, see docs/testing.md's benchmark. One window, one scenario
 * after another, on the generated workspace of tests/bench/workspace.ts.
 */

// eslint-disable-next-line turbo/no-undeclared-env-vars
const port = Number(process.env['KIOKU_BENCH_PORT'] ?? '9720');
const bridgePort = port + 1;
// The e2e helpers, such as `invoke`, find the bridge one port above this
// eslint-disable-next-line turbo/no-undeclared-env-vars
process.env['KIOKU_E2E_PORT'] = String(port);

// Kioku's records on this Mac go to a folder of this run's, as in playwright.config.ts
// eslint-disable-next-line turbo/no-undeclared-env-vars
process.env['KIOKU_BENCH_STATE_DIR'] ??= newStateDir();
// eslint-disable-next-line turbo/no-undeclared-env-vars
const stateDir = process.env['KIOKU_BENCH_STATE_DIR'];

function newStateDir(): string {
	const dir = mkdtempSync(path.join(os.tmpdir(), 'kioku-bench-state-'));
	process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
	return dir;
}

const dist = '.local/bench/dist';

export default defineConfig({
	testDir: 'tests/bench',
	testMatch: '*.bench.ts',
	outputDir: '.local/bench/results',
	reporter: 'line',
	// One window at a time, so scenarios don't share the machine with each other
	workers: 1,
	timeout: 15 * 60_000,
	expect: { timeout: 30_000 },
	use: {
		...devices['Desktop Safari'],
		viewport: { width: 1440, height: 900 },
		baseURL: `http://localhost:${String(port)}`,
		actionTimeout: 30_000
	},
	webServer: [
		{
			command: `cargo build --profile bench-bridge --manifest-path src-tauri/Cargo.toml && target/bench-bridge/kioku serve --port ${String(bridgePort)} --origin http://localhost:${String(port)}`,
			url: `http://127.0.0.1:${String(bridgePort)}/`,
			timeout: 15 * 60_000,
			stdout: 'pipe',
			env: { KIOKU_STATE_DIR: stateDir, KIOKU_SIDEBAR_SIZE: 'medium' }
		},
		{
			// The release bundle, with `whenIdle` kept so scenarios start on a quiet window, see src/lib/idle.ts
			command: `pnpm exec vite build --outDir ${dist} --emptyOutDir && pnpm exec vite preview --outDir ${dist} --port ${String(port)} --strictPort`,
			url: `http://localhost:${String(port)}`,
			timeout: 5 * 60_000,
			env: {
				VITE_KIOKU_BRIDGE: `http://127.0.0.1:${String(bridgePort)}`,
				VITE_KIOKU_BENCH: '1'
			}
		}
	]
});
