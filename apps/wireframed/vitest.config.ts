import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Kept apart from vite.config.ts so unit tests don't boot the TanStack Start and Nitro plugins.
export default defineConfig({
	resolve: {
		alias: { '@': path.resolve(import.meta.dirname, 'src') }
	},
	test: {
		include: ['src/**/*.test.ts'],
		setupFiles: ['src/modules/engine/test-setup.ts']
	}
});
