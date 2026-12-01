import { execSync } from 'node:child_process';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import packageJson from './package.json';
import tauriConfig from './src-tauri/tauri.conf.json';

/**
 * The commit this build came from, read once, so a reviewer can tell which build they have. Uncommitted changes in
 * the app add "-dirty"; a build outside git says "unknown"
 */
function buildCommit(): string {
	try {
		const commit = execSync('git rev-parse --short=8 HEAD', { encoding: 'utf8' }).trim();
		const isDirty = execSync('git status --porcelain -- .', { encoding: 'utf8' }).trim() !== '';
		return isDirty ? `${commit}-dirty` : commit;
	} catch {
		return 'unknown';
	}
}

/**
 * Sends the window's development policy, `devCsp` in tauri.conf.json, with every page Vite serves. Tauri sets its
 * policy only on the pages it serves itself, so without this `tauri dev`, `dev:web` and the e2e tests would run
 * without one. See docs/decisions/content-security-policy.md.
 */
function devContentSecurityPolicy(): Plugin {
	const policy = Object.entries(tauriConfig.app.security.devCsp)
		.map(([directive, sources]) => `${directive} ${sources}`)
		.join('; ');
	return {
		name: 'kioku-dev-csp',
		apply: 'serve',
		configureServer(server) {
			server.middlewares.use((_request, response, next) => {
				response.setHeader('Content-Security-Policy', policy);
				next();
			});
		}
	};
}

// https://vite.dev/config/
export default defineConfig({
	resolve: {
		tsconfigPaths: true
	},
	define: {
		__APP_VERSION__: JSON.stringify(packageJson.version),
		__APP_COMMIT__: JSON.stringify(buildCommit())
	},
	plugins: [react(), tailwindcss(), devContentSecurityPolicy()],
	// Module workers split Shiki's grammars into chunks the code block's worker loads per language
	worker: { format: 'es' },
	// The dependency scan doesn't follow `new Worker(...)`, so Shiki would be found only when the first code block
	// starts the worker, and bundling it then fails that worker's first load
	optimizeDeps: { entries: ['index.html', 'src/**/*.worker.ts'] },
	clearScreen: false,
	server: {
		port: 1460,
		strictPort: true,
		watch: {
			// `.local/` holds the e2e results: Playwright's traces write HTML files there, and Vite reloads every open
			// page for a changed HTML file, which dropped a save in a test running beside the one tracing
			ignored: ['**/src-tauri/**', '**/target/**', '**/crates/**', '**/.local/**']
		}
	}
});
