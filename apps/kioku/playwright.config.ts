import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Parallel checkouts each need their own ports. The defaults stay clear of `dev:web` on 1460 and 1461.
// eslint-disable-next-line turbo/no-undeclared-env-vars
const port = Number(process.env['KIOKU_E2E_PORT'] ?? '1462');
const bridgePort = port + 1;

export default defineConfig({
	testDir: 'e2e',
	testMatch: '*.e2e.ts',
	outputDir: '.local/e2e/results',
	reporter: 'line',
	fullyParallel: true,
	// Each worker runs its own WebKit, two keep the machine responsive
	workers: 2,
	use: {
		baseURL: `http://localhost:${port}`,
		trace: 'retain-on-failure'
	},
	// The app runs in WKWebView on macOS
	projects: [{ name: 'webkit', use: { ...devices['Desktop Safari'] } }],
	webServer: [
		{
			// The real Rust commands; the first build takes a few minutes
			command: `cargo build --manifest-path src-tauri/Cargo.toml && target/debug/kioku serve --port ${bridgePort} --origin http://localhost:${port}`,
			url: `http://127.0.0.1:${bridgePort}/`,
			timeout: 10 * 60_000,
			stdout: 'pipe',
			env: {
				// e2e/notion-api.e2e.ts serves a stand-in for Notion's API there
				KIOKU_NOTION_API_URL: `http://127.0.0.1:${port + 2}`,
				KIOKU_NOTION_RATE: '50',
				// The workspaces the tests open are remembered here, never where `kioku mcp` looks for the app's
				KIOKU_STATE_DIR: path.join(import.meta.dirname, '.local/e2e/state')
			}
		},
		{
			command: `pnpm exec vite dev --port ${port}`,
			url: `http://localhost:${port}`,
			env: { VITE_KIOKU_BRIDGE: `http://127.0.0.1:${bridgePort}` }
		}
	]
});
