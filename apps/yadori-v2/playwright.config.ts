import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

const hasChrome = existsSync('/Applications/Google Chrome.app');

export default defineConfig({
	testDir: 'e2e',
	testMatch: '*.e2e.ts',
	outputDir: '.local/e2e/results',
	reporter: 'line',
	use: {
		baseURL: 'http://localhost:1440',
		viewport: { width: 1280, height: 800 },
		...(hasChrome ? { channel: 'chrome' } : {})
	},
	webServer: {
		command: 'pnpm exec vite dev',
		url: 'http://localhost:1440',
		reuseExistingServer: true
	}
});
