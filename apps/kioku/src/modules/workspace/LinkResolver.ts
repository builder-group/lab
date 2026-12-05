import { createState } from 'feature-state';
import { commands, type Icon, type LinkTarget } from '@/environment';
import type { FileTree } from './FileTree';

/** What a `[[link]]` names, and that page's icon, see `LinkResolver.watch` */
export interface TWatchedLink {
	target: LinkTarget;
	icon: Icon | null;
	/** Whose icon it is: the page, or the database it introduces */
	iconOwner: string | null;
	/** Whether the link names a database, by its folder or the page that introduces it */
	isDatabase: boolean;
}

/**
 * What `[[links]]` name, through Rust's one resolver: by path, then by title among the rows of the linking page's
 * database, then by title anywhere, as names compare (`commands.resolveLinks`). Answers are kept until pages
 * or databases come, go or move, and links asked for in the same moment go in one call per linking page.
 */
export class LinkResolver {
	/** Bumped when pages or databases came, went or moved, so links resolve again */
	readonly $revision = createState(0);

	// What links name, by the linking page and the link, until pages or databases change
	private readonly targets = new Map<string, Promise<LinkTarget>>();
	// The pages and databases the kept answers were resolved among
	private listed = '';
	// Links asked for in the same moment, resolved in one call per linking page
	private queue: TLinkRequest[] = [];

	constructor(
		private readonly root: string,
		private readonly tree: FileTree
	) {}

	/**
	 * What a `[[link]]` in the page at `from` names, see the class: a link's target as the engine read it, or a
	 * property's value holding a link, `"[[Pillars/Health]]"`, as Rust reads both
	 */
	resolve(from: string, value: string): Promise<LinkTarget> {
		const key = `${from}\u0000${value}`;
		const known = this.targets.get(key);
		if (known != null) {
			return known;
		}
		const answer = new Promise<LinkTarget>((resolve, reject) => {
			this.queue.push({ from, value, resolve, reject });
			if (this.queue.length === 1) {
				queueMicrotask(() => void this.resolveQueued());
			}
		});
		this.targets.set(key, answer);
		answer.catch(() => this.targets.delete(key));
		return answer;
	}

	/**
	 * Calls `onLink` with what a `[[link]]` in the page at `from` names and that page's icon, now and whenever
	 * either changes, until the returned function is called
	 */
	watch(from: string, value: string, onLink: (link: TWatchedLink) => void): () => void {
		let isWatching = true;
		let last = '';
		const emit = async (): Promise<void> => {
			const target = await this.resolve(from, value).catch((): LinkTarget => ({
				kind: 'missing',
				target: value
			}));
			const path = target.kind === 'page' ? target.path : null;
			// A database's page, such as `Daily.md` beside `Daily/`, takes the database's icon unless it has its own
			const database = path == null ? null : this.databaseOf(path);
			const icons = this.tree.$icons.get();
			const owner = path == null ? null : icons[path] != null || database == null ? path : database;
			const icon = owner == null ? null : (icons[owner] ?? null);
			const link = { target, icon, iconOwner: owner, isDatabase: database != null };
			const key = JSON.stringify(link);
			if (isWatching && key !== last) {
				last = key;
				onLink(link);
			}
		};
		void emit();
		const unlistenIcons = this.tree.$icons.listen(() => void emit());
		const unlistenLinks = this.$revision.listen(() => void emit());
		const unlistenFiles = this.tree.$files.listen(() => void emit());
		return () => {
			isWatching = false;
			unlistenIcons();
			unlistenLinks();
			unlistenFiles();
		};
	}

	/** Drops the kept answers once the tree's pages and databases differ from those they were resolved among */
	filesListed(): void {
		// What links name changes only with pages and databases that come, go or move
		const listed = this.tree.$files
			.get()
			.filter((f) => f.kind === 'page' || f.kind === 'database')
			.map((f) => f.path)
			.join('\n');
		if (listed !== this.listed) {
			this.listed = listed;
			this.targets.clear();
			this.$revision.set((n) => n + 1);
		}
	}

	private async resolveQueued(): Promise<void> {
		const queue = this.queue;
		this.queue = [];
		const byPage = new Map<string, TLinkRequest[]>();
		for (const request of queue) {
			byPage.set(request.from, [...(byPage.get(request.from) ?? []), request]);
		}
		await Promise.all(
			[...byPage].map(async ([from, requests]) => {
				try {
					const values = requests.map((request) => request.value);
					const targets = await commands.resolveLinks(this.root, from, values);
					requests.forEach((request, i) =>
						request.resolve(targets[i] ?? { kind: 'missing', target: request.value })
					);
				} catch (error) {
					requests.forEach((request) => request.reject(error));
				}
			})
		);
	}

	// The database a link's target is, by its folder or the page beside it of its name, else `null`
	private databaseOf(path: string): string | null {
		const entry = this.tree.entry(path);
		const folder = entry?.kind === 'page' ? entry.companion : path;
		return folder != null && this.tree.$databases.get().has(folder) ? folder : null;
	}
}

interface TLinkRequest {
	from: string;
	value: string;
	resolve: (target: LinkTarget) => void;
	reject: (error: unknown) => void;
}

/**
 * A link's target and the anchor of the block it names, `page#^id` as a link to a block opens, `null` for a link to a
 * page
 */
export function splitBlockLink(value: string): { target: string; anchor: string | null } {
	const at = value.indexOf('#^');
	return at < 0
		? { target: value, anchor: null }
		: { target: value.slice(0, at), anchor: value.slice(at + 2) || null };
}
