import { Err, Ok, t, tAsync, type TResult } from 'tuple-result';
import { buildPack, settlePackLoads, type TCore } from '@/environment/core';
import type { THost, THostError } from './types';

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
