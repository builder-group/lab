import { queryRows, searchPages } from './browser-index';
import type { TChange, TFileEntry, THost, TSyncStatus, TVersion } from './types';

/**
 * The app in a plain browser, for development and demos: one workspace in memory with the same rules as the Rust
 * host. Your writes are trusted, and `window.kiokuAgent.write(path, text)` plays an agent editing files outside the
 * app. Nothing is kept after a reload.
 */
export function createBrowserHost(): THost {
	const files = new Map<string, string>();
	const blobs = new Map<string, string>();
	const trusted = new Map<string, string>();
	const commits: TCommit[] = [];
	let remote: string | null = null;
	let pushed = 0;

	const head = (): Map<string, string> => commits[commits.length - 1]?.snapshot ?? new Map();
	const store = (content: string): string => {
		const id = blobId(content);
		blobs.set(id, content);
		return id;
	};
	const trust = (path: string): void => {
		const content = files.get(path);
		trusted.set(path, content == null ? DELETED : store(content));
	};

	const agent = {
		write: (path: string, content: string) => void files.set(path, content),
		remove: (path: string) => void files.delete(path)
	};
	(globalThis as { kiokuAgent?: typeof agent }).kiokuAgent = agent;

	return {
		launchWorkspace: async () => 'Browser workspace',
		openWorkspace: async (path) => ({ path, name: path, isNew: !commits.length }),
		listFiles: async () => listEntries([...files.keys()]),
		readText: async (_root, path) => {
			const content = files.get(path);
			if (content == null) {
				throw new Error(`Can't read ${path}`);
			}
			return content;
		},
		writeText: async (_root, path, content) => {
			files.set(path, content);
			trust(path);
		},
		removePath: async (_root, path) => {
			for (const key of [...files.keys()]) {
				if (key === path || key.startsWith(`${path}/`)) {
					files.delete(key);
					trust(key);
				}
			}
		},
		renamePath: async (_root, from, to) => {
			for (const key of [...files.keys()]) {
				if (key === from || key.startsWith(`${from}/`)) {
					const next = to + key.slice(from.length);
					files.set(next, files.get(key) ?? '');
					files.delete(key);
					trust(key);
					trust(next);
				}
			}
		},
		changes: async () => {
			const last = head();
			const paths = [...new Set([...files.keys(), ...last.keys()])].sort();
			return paths.flatMap((path): TChange[] => {
				const now = files.get(path);
				const before = last.get(path);
				if (now === before) {
					return [];
				}
				const current = now == null ? DELETED : blobId(now);
				const record = trusted.get(path);
				const origin = record === current ? 'you' : 'outside';
				const headSpec = before != null ? `HEAD:${path}` : null;
				const base =
					origin === 'outside' && record != null ? (record === DELETED ? null : record) : headSpec;
				const state = now == null ? 'deleted' : before == null ? 'added' : 'modified';
				return [{ path, state, origin, base, id: now == null ? null : current }];
			});
		},
		keepChanges: async (_root, paths) => paths.forEach(trust),
		undoChange: async (_root, path) => {
			const record = trusted.get(path);
			const restore =
				record == null ? head().get(path) : record === DELETED ? undefined : blobs.get(record);
			if (restore == null) {
				files.delete(path);
			} else {
				files.set(path, restore);
			}
			trust(path);
		},
		readBlob: async (_root, spec) => {
			const [rev, ...rest] = spec.split(':');
			if (!rest.length) {
				return blobs.get(spec) ?? null;
			}
			const path = rest.join(':');
			const commit =
				rev === 'HEAD' ? commits[commits.length - 1] : commits.find((c) => c.id === rev);
			return commit?.snapshot.get(path) ?? null;
		},
		saveVersion: async (_root, paths, message) => {
			const snapshot = new Map(head());
			for (const path of paths) {
				const content = files.get(path);
				if (content == null) {
					snapshot.delete(path);
				} else {
					snapshot.set(path, content);
				}
			}
			commits.push({
				id: `v${commits.length + 1}`,
				message,
				author: 'You',
				time: Date.now() / 1000,
				snapshot
			});
		},
		versions: async (_root, path) => {
			const list = commits.filter((commit, i) => {
				const previous = commits[i - 1]?.snapshot;
				return path == null || commit.snapshot.get(path) !== previous?.get(path);
			});
			return list
				.reverse()
				.map(({ id, message, author, time }): TVersion => ({ id, message, author, time }));
		},
		syncStatus: async (): Promise<TSyncStatus> => ({
			remote,
			ahead: remote == null ? 0 : commits.length - pushed,
			behind: 0
		}),
		setRemote: async (_root, url) => {
			remote = url;
		},
		sync: async () => {
			if (!navigator.onLine) {
				return { kind: 'offline', message: 'No network' };
			}
			pushed = commits.length;
			return { kind: 'synced', pulled: false };
		},
		queryRows: async (_root, query) => queryRows(files, query),
		search: async (_root, text, limit) => searchPages(files, text, limit)
	};
}

interface TCommit {
	id: string;
	message: string;
	author: string;
	time: number;
	snapshot: Map<string, string>;
}

const DELETED = 'deleted';

function blobId(content: string): string {
	let hash = 5381;
	for (let i = 0; i < content.length; i++) {
		hash = ((hash << 5) + hash + content.charCodeAt(i)) | 0;
	}
	return `b${(hash >>> 0).toString(16)}${content.length.toString(16)}`;
}

function listEntries(paths: string[]): TFileEntry[] {
	const dirs = new Set<string>();
	for (const path of paths) {
		const parts = path.split('/');
		for (let i = 1; i < parts.length; i++) {
			dirs.add(parts.slice(0, i).join('/'));
		}
	}
	const visible = (path: string): boolean => !path.split('/').some((part) => part.startsWith('.'));
	return [
		...[...dirs].map((path) => ({ path, isDir: true })),
		...paths.map((path) => ({ path, isDir: false }))
	]
		.filter((entry) => visible(entry.path))
		.sort((a, b) => a.path.toLowerCase().localeCompare(b.path.toLowerCase()));
}
