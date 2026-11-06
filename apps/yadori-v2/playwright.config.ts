import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

const hasChrome = existsSync('/Applications/Google Chrome.app');
// Parallel checkouts each need their own port
// eslint-disable-next-line turbo/no-undeclared-env-vars
const port = process.env['YADORI_E2E_PORT'] ?? '1440';

export default defineConfig({
	testDir: 'e2e',
	testMatch: '*.e2e.ts',
	outputDir: '.local/e2e/results',
	reporter: 'line',
	use: {
		baseURL: `http://localhost:${port}`,
		// Wide enough to give the canvas 1036 px beside the sidebar, the rail and the right column
		viewport: { width: 1600, height: 800 },
		...(hasChrome ? { channel: 'chrome' } : {})
	},
	webServer: {
		command: `pnpm exec vite dev --port ${port}`,
		url: `http://localhost:${port}`,
		reuseExistingServer: true
	}
});
