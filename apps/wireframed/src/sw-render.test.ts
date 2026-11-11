import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { renderServiceWorker } from '../scripts/sw-render';

const root = path.resolve(import.meta.dirname, '..');
const template = fs.readFileSync(path.join(root, 'scripts/sw-template.js'), 'utf8');

/** Runs the worker's top level the way a browser would, so a stray placeholder throws here too. */
function startWorker(source: string) {
	const listeners = new Map<string, unknown>();
	const opened: string[] = [];
	const self = {
		addEventListener: (name: string, listener: unknown) => listeners.set(name, listener),
		location: { origin: 'http://localhost' },
		clients: { claim: async () => undefined }
	};
	const caches = {
		open: async (name: string) => {
			opened.push(name);
			return { addAll: async () => undefined, match: async () => undefined, put: async () => undefined };
		},
		keys: async () => [],
		delete: async () => true
	};
	vm.runInNewContext(source, { self, caches, fetch: () => undefined, Request: class {}, Response: class {}, URL, AbortController, setTimeout, clearTimeout });
	return { listeners, opened };
}

describe('the offline worker', () => {
	const files = ['/assets/a-1.js', '/assets/b$&-2.css', "/assets/$'c.js"];

	it('fills in every placeholder and starts', () => {
		const worker = renderServiceWorker(template, { id: 'abc123', files });
		expect(worker).not.toMatch(/__BUILD_/);
		const { listeners } = startWorker(worker);
		expect([...listeners.keys()].sort()).toEqual(['activate', 'fetch', 'install']);
	});

	it('keeps $ in file names as written', () => {
		const worker = renderServiceWorker(template, { id: 'abc123', files });
		expect(worker).toContain(`const BUILD_FILES = ${JSON.stringify(files)};`);
		expect(worker).toContain('const BUILD_ID = "abc123";');
	});

	it('leaves the build cache named after the build', async () => {
		const worker = renderServiceWorker(template, { id: 'abc123', files });
		const { listeners, opened } = startWorker(worker);
		const install = listeners.get('install') as (event: { waitUntil: (work: Promise<unknown>) => void }) => void;
		let installing: Promise<unknown> = Promise.resolve();
		install({ waitUntil: (work) => (installing = work) });
		await installing;
		expect(opened).toEqual(['wireframe-build-abc123']);
	});

	it('fills every mention, in comments too', () => {
		const worker = renderServiceWorker(`/* '__BUILD_FILES__' */\nconst BUILD_ID = '__BUILD_ID__';\nconst a = '__BUILD_ID__';\nconst b = '__BUILD_FILES__';`, {
			id: 'x',
			files: []
		});
		expect(worker).not.toMatch(/__BUILD_/);
	});

	it('refuses a placeholder it cannot fill', () => {
		expect(() => renderServiceWorker('/* global __BUILD_FILES__ */\nconst a = __BUILD_FILES__;', { id: 'x', files: [] })).toThrow(
			/__BUILD_FILES__/
		);
		expect(() => renderServiceWorker("const a = '__BUILD_OTHER__';", { id: 'x', files: [] })).toThrow(/__BUILD_OTHER__/);
	});

	it('is what the production build writes', () => {
		const config = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
		expect(config).toContain('renderServiceWorker(template');
		expect(config).not.toMatch(/\.replace\('__BUILD_/);
	});
});
