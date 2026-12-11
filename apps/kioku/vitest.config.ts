import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
	test: {
		environment: 'node',
		// Node's own `localStorage`, which the tests don't use, else warns in every worker
		execArgv: ['--no-experimental-webstorage'],
		include: ['src/**/*.test.ts', 'tests/playground/**/*.test.ts'],
		globalSetup: ['src/modules/editor/testing/build-crate.ts']
	}
});
