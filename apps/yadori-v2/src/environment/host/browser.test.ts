import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createBrowserHost } from './browser';

/** Serves a pack folder, as the Vite plugin does */
const fetchPacks: typeof globalThis.fetch = async (input) => {
	const url = String(input);
	if (url === '/packs/index.json') {
		const files = ['pack.json', 'port-kinds.json', 'parts/battery.json', 'parts/cable.json', 'art/battery.svg', 'rules/port-kinds.json'];
		return new Response(JSON.stringify({ packs: [{ folder: 'core-sample', files }] }));
	}
	return new Response(readFileSync(`crates/core/tests${url}`, 'utf8'));
};

describe('createBrowserHost function', () => {
	it('should load packs from /packs through validation', async () => {
		const host = createBrowserHost({ fetch: fetchPacks, storage: null });
		const [isLoadOk, , loads] = await host.loadPacks();
		expect(isLoadOk).toBe(true);
		expect(loads?.[0]?.issues).toEqual([]);
		expect(loads?.[0]?.pack?.parts).toHaveLength(2);
	});

	it('should report a broken pack by name and not fail the load', async () => {
		const fetchBroken: typeof globalThis.fetch = async (input) => {
			return String(input) === '/packs/index.json'
				? new Response(JSON.stringify({ packs: [{ folder: 'missing', files: ['pack.json'] }] }))
				: new Response('', { status: 404 });
		};
		const host = createBrowserHost({ fetch: fetchBroken, storage: null });
		const [, , loads] = await host.loadPacks();
		expect(loads?.[0]?.pack).toBeNull();
		expect(loads?.[0]?.issues[0]?.code).toBe('missing-file');
	});

	it('should say when packs are unavailable', async () => {
		const host = createBrowserHost({ fetch: async () => new Response('', { status: 500 }), storage: null });
		const [isLoadOk, loadErr] = await host.loadPacks();
		expect(isLoadOk).toBe(false);
		expect(loadErr?.code).toBe('packs-unavailable');
	});

	it('should open what it saved, from memory and from storage', async () => {
		const stored = new Map<string, string>();
		const storage = {
			getItem: (key: string) => stored.get(key) ?? null,
			setItem: (key: string, value: string) => void stored.set(key, value)
		};
		const host = createBrowserHost({ fetch: fetchPacks, storage });
		const [, , nothing] = await host.openProject();
		expect(nothing).toBeNull();

		await host.saveProject(null, '{ "saved": true }');
		const [, , fromMemory] = await host.openProject();
		expect(fromMemory?.text).toBe('{ "saved": true }');

		const nextSession = createBrowserHost({ fetch: fetchPacks, storage });
		const [, , fromStorage] = await nextSession.openProject();
		expect(fromStorage?.text).toBe('{ "saved": true }');
	});

	it('should keep the project in memory when storage refuses it', async () => {
		const storage = {
			getItem: () => null,
			setItem: () => {
				throw new Error('Quota exceeded');
			}
		};
		const host = createBrowserHost({ fetch: fetchPacks, storage });
		const [isSaveOk] = await host.saveProject(null, 'text');
		expect(isSaveOk).toBe(true);
		const [, , file] = await host.openProject();
		expect(file?.text).toBe('text');
	});
});
