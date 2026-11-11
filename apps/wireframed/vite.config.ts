import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { nitro } from 'nitro/vite';
import { defineConfig, type Plugin } from 'vite';
import { renderServiceWorker } from './scripts/sw-render';

// Writes /sw.js into the browser build, listing that build's code files. Absent from `vite dev`.
function offlineWorker(): Plugin {
	return {
		name: 'wireframe:offline-worker',
		apply: 'build',
		applyToEnvironment: (environment) => environment.name === 'client',
		generateBundle(_options, bundle) {
			const files = Object.keys(bundle)
				.filter((file) => !file.endsWith('.map'))
				.map((file) => `/${file}`)
				.sort();
			const buildId = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
			const template = fs.readFileSync(path.resolve(import.meta.dirname, 'scripts/sw-template.js'), 'utf8');
			this.emitFile({
				type: 'asset',
				fileName: 'sw.js',
				source: renderServiceWorker(template, { id: buildId, files })
			});
		}
	};
}

// https://vite.dev/config/
export default defineConfig(async () => ({
	resolve: {
		tsconfigPaths: true
	},
	server: {
		port: 3000
	},
	plugins: [
		tanstackStart({
			srcDirectory: 'src',
			router: {
				routeFileIgnorePattern: '^(components|hooks|lib)$'
			}
		}),
		nitro(),
		viteReact(),
		tailwindcss(),
		offlineWorker()
	]
}));
