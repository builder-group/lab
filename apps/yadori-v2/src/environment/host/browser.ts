import { Err, Ok, t, tAsync, type TResult } from 'tuple-result';
import { buildPack, settlePackLoads, type TCore } from '@/environment/core';
import type { THost, THostError, TRecoveryBridge, TRecoveryOffer } from './types';

const PROJECT_KEY = 'yadori.project';
const BROWSER_PATH = 'browser-storage.yadori';

/**
 * The real app in a plain browser: the project lives in memory and in localStorage, and packs are fetched from
 * `/packs`. It has no file dialogs, so open reads what save stored.
 */
export function createBrowserHost(options: TBrowserHostOptions = {}): THost {
	const fetchFile = options.fetch ?? globalThis.fetch.bind(globalThis);
	const storage = options.storage === undefined ? browserStorage() : options.storage;
	let inMemory: string | null = null;

	return {
		kind: 'browser',
		recovery: createBrowserRecovery(storage),
		openWebLink(url) {
			globalThis.open(url, '_blank', 'noopener,noreferrer');
		},
		async openProject() {
			const text = inMemory ?? readStorage(storage);
			return Ok(text != null ? { path: BROWSER_PATH, text } : null);
		},
		async saveProject(_path, text) {
			inMemory = text;
			// Private windows can refuse storage. The project stays in memory.
			t(() => storage?.setItem(PROJECT_KEY, text));
			return Ok(BROWSER_PATH);
		},
		async loadPacks() {
			return loadPacksOverFetch(fetchFile);
		},
		// A browser has no menu bar, so the file shortcuts come from the keyboard
		onMenuCommand(listener) {
			const onKeyDown = (event: KeyboardEvent): void => {
				if ((event.metaKey || event.ctrlKey) && !event.altKey) {
					const key = event.key.toLowerCase();
					const id = key === 's' ? (event.shiftKey ? 'project.save-as' : 'project.save') : key === 'o' && !event.shiftKey ? 'project.open' : null;
					if (id != null) {
						event.preventDefault();
						listener(id);
					}
				}
			};
			globalThis.addEventListener('keydown', onKeyDown);
			return () => {
				globalThis.removeEventListener('keydown', onKeyDown);
			};
		}
	};
}

export interface TBrowserHostOptions {
	fetch?: typeof globalThis.fetch;
	storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

const RECOVERY_PREFIX = 'yadori.recovery.';
const LOCK_PREFIX = 'yadori-recovery-';

/**
 * The same promise as the desktop app's: each page holds a lock for as long as it lives, which the browser lets go of however
 * it ends, so a copy whose lock nobody holds is one nobody is working on. Only where storage and locks exist.
 */
function createBrowserRecovery(storage: TBrowserHostOptions['storage']): TRecoveryBridge | undefined {
	const store = storage != null && 'removeItem' in storage && 'key' in storage ? (storage as Storage) : null;
	const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
	if (store == null || locks == null) {
		return undefined;
	}
	const id = crypto.randomUUID();
	void locks.request(`${LOCK_PREFIX}${id}`, () => new Promise(() => undefined));
	const parse = (copyId: string): (TRecoveryOffer & { text: string }) | null => {
		const [isParsedOk, , copy] = t(() => JSON.parse(store.getItem(`${RECOVERY_PREFIX}${copyId}`) ?? 'null') as (TRecoveryOffer & { text: string }) | null);
		return isParsedOk ? copy : null;
	};
	return {
		async write(name, path, text) {
			t(() => {
				store.setItem(`${RECOVERY_PREFIX}${id}`, JSON.stringify({ id, name, path, savedAt: Date.now(), text }));
			});
		},
		async clear() {
			store.removeItem(`${RECOVERY_PREFIX}${id}`);
		},
		async offers() {
			const held = new Set((await locks.query()).held?.map((lock) => lock.name) ?? []);
			const copies: TRecoveryOffer[] = [];
			for (let index = 0; index < store.length; index++) {
				const copyId = store.key(index)?.startsWith(RECOVERY_PREFIX) ? (store.key(index) ?? '').slice(RECOVERY_PREFIX.length) : null;
				const copy = copyId != null && copyId !== id && !held.has(`${LOCK_PREFIX}${copyId}`) ? parse(copyId) : null;
				if (copy != null) {
					copies.push({ id: copy.id, name: copy.name, path: copy.path, savedAt: copy.savedAt });
				}
			}
			return copies.sort((a, b) => b.savedAt - a.savedAt);
		},
		async read(copyId) {
			return parse(copyId)?.text ?? null;
		},
		async discard(copyId) {
			store.removeItem(`${RECOVERY_PREFIX}${copyId}`);
		}
	};
}

function browserStorage(): Storage | null {
	const [isStorageOk, , storage] = t(() => globalThis.localStorage);
	return isStorageOk ? (storage ?? null) : null;
}

function readStorage(storage: TBrowserHostOptions['storage']): string | null {
	const [isReadOk, , text] = t(() => storage?.getItem(PROJECT_KEY) ?? null);
	return isReadOk ? text : null;
}

interface TPackIndex {
	packs: { folder: string; files: string[] }[];
}

async function loadPacksOverFetch(fetchFile: typeof globalThis.fetch): Promise<TResult<TCore.PackLoad[], THostError>> {
	const [isIndexOk, indexErr, index] = await tAsync(fetchText(fetchFile, '/packs/index.json'));
	if (!isIndexOk) {
		return Err({ code: 'packs-unavailable', message: String(indexErr) });
	}

	const { packs } = JSON.parse(index) as TPackIndex;
	const loads: TCore.PackLoad[] = await Promise.all(
		packs.map(async ({ folder, files }) => {
			const location = `/packs/${folder}`;
			const [isFilesOk, filesErr, packFiles] = await tAsync(fetchPackFiles(fetchFile, location, files));
			if (!isFilesOk) {
				const issue: TCore.ValidationIssue = { code: 'missing-file', path: location, message: String(filesErr) };
				return { origin: 'bundled' as const, location, pack: null, issues: [issue] };
			}
			const [isPackOk, packErr, pack] = buildPack(packFiles);
			return isPackOk
				? { origin: 'bundled' as const, location, pack, issues: [] }
				: { origin: 'bundled' as const, location, pack: null, issues: packErr };
		})
	);

	const [isSettledOk, settledErr, settled] = settlePackLoads(loads);
	return isSettledOk ? Ok(settled) : Err({ code: 'packs-unavailable', message: JSON.stringify(settledErr) });
}

async function fetchPackFiles(fetchFile: typeof globalThis.fetch, location: string, files: string[]): Promise<TCore.PackFiles> {
	const read = (file: string): Promise<string> => fetchText(fetchFile, `${location}/${file}`);
	const inFolder = async (folder: string, extension: string): Promise<TCore.PackFile[]> =>
		Promise.all(
			files
				.filter((file) => file.startsWith(`${folder}/`) && file.endsWith(extension))
				.map(async (path) => ({ path, text: await read(path) }))
		);
	return {
		pack: await read('pack.json'),
		portKinds: await read('port-kinds.json'),
		parts: await inFolder('parts', '.json'),
		art: await inFolder('art', '.svg'),
		tables: await inFolder('tables', '.json'),
		rules: await inFolder('rules', '.json'),
		guide: await inFolder('guide', '.md')
	};
}

async function fetchText(fetchFile: typeof globalThis.fetch, url: string): Promise<string> {
	const response = await fetchFile(url);
	if (!response.ok) {
		throw new Error(`${url}: HTTP ${response.status}`);
	}
	return response.text();
}
