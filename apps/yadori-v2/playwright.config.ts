import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

const hasChrome = existsSync('/Applications/Google Chrome.app');
// eslint-disable-next-line turbo/no-undeclared-env-vars -- Lets parallel worktrees test on their own dev port
const port = process.env['YADORI_PORT'] ?? '1440';

export default defineConfig({
	testDir: 'e2e',
	testMatch: '*.e2e.ts',
	outputDir: '.local/e2e/results',
	reporter: 'line',
	use: {
		baseURL: `http://localhost:${port}`,
		viewport: { width: 1280, height: 800 },
		...(hasChrome ? { channel: 'chrome' } : {})
	},
	webServer: {
		command: `pnpm exec vite dev --port ${port}`,
		url: `http://localhost:${port}`,
		reuseExistingServer: true
	}
});
