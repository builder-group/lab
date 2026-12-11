import { createState } from 'feature-state';
import type { PageCx } from './PageCx';
import { movedPath } from './PathFollower';

/**
 * The pages open in a tab or the peek, each a `PageCx` while its view mounts it, and those just closed until their
 * last typing is written. A command writes the typing of the pages it changes first (`flushBelow`), so the two never
 * race, and the pages a write changed read their file again (`reload`).
 */
export class OpenPages {
	readonly $pages = createState<readonly PageCx[]>([]);
	// Pages just closed, with the flush writing their last typing, see `add`
	private readonly closing = new Map<PageCx, Promise<void>>();
	// Typing of closed pages that isn't in their files, by their paths, see `keepTyping`
	private readonly kept = new Map<string, TKeptTyping>();
	// What shows pages that aren't open, such as an embed showing a block of one, see `onWritten`
	private readonly writeListeners = new Set<(paths: readonly string[]) => void>();

	/**
	 * Adds a page to the open pages until the returned function is called with the flush that writes its last typing,
	 * see `PageCx.mount`. Until that flush is done, `flushBelow` waits for it too.
	 */
	add(page: PageCx): (flushing: Promise<void>) => void {
		this.$pages.set([...this.$pages.get(), page]);
		return (flushing) => {
			this.$pages.set(this.$pages.get().filter((p) => p !== page));
			this.closing.set(page, flushing);
			const done = (): void => {
				if (this.closing.get(page) === flushing) {
					this.closing.delete(page);
				}
			};
			void flushing.then(done, done);
		};
	}

	/** Keeps typing that isn't in the file at `path` yet as its page closes, for when it opens again */
	keepTyping(path: string, typing: TKeptTyping): void {
		this.kept.set(path, typing);
	}

	/** The typing kept for the file at `path`, once */
	takeTyping(path: string): TKeptTyping | null {
		const typing = this.kept.get(path) ?? null;
		this.kept.delete(path);
		return typing;
	}

	/** Waits for the reads on their way of the open pages at or below `path`, see `PageCx.whenRead` */
	async readsBelow(path: string): Promise<void> {
		const reads = this.$pages
			.get()
			.filter((page) => page.path === path || page.path.startsWith(`${path}/`))
			.map((page) => page.whenRead());
		await Promise.all(reads);
	}

	/** Writes the typing of the open pages at or below `path`, `''` the whole workspace, and of those just closed there */
	async flushBelow(path: string): Promise<void> {
		const isMatching = (page: PageCx): boolean =>
			path === '' || page.path === path || page.path.startsWith(`${path}/`);
		const open = this.$pages
			.get()
			.filter(isMatching)
			.map((page) => page.flush());
		const closing = [...this.closing]
			.filter(([page]) => isMatching(page))
			.map(([, flushing]) => flushing.catch(() => undefined));
		await Promise.all([...open, ...closing]);
	}

	/**
	 * Has the open pages whose file one of `paths` names read it again, but `by`, whose own write it was; `''` names
	 * every file. `WorkspaceCx` calls it after its writes and outside changes, and `RepeatsCx` for the pages a run of
	 * repeats made. A change from outside the app, `isOutside`, shows for a moment where it arrives.
	 */
	reload(paths: readonly string[], by: PageCx | null = null, isOutside = false): void {
		for (const page of this.$pages.get()) {
			const path = page.path;
			if (page !== by && paths.some((p) => p === '' || p === path || path.startsWith(`${p}/`))) {
				page.reload(isOutside);
			}
		}
	}

	/**
	 * Calls `listener` with the paths of every write of the window, its typing included, as `WriteGateway.refresh` sees
	 * them, for what shows a page without opening it, such as an embed of one of its blocks
	 */
	onWritten(listener: (paths: readonly string[]) => void): () => void {
		this.writeListeners.add(listener);
		return () => void this.writeListeners.delete(listener);
	}

	/** Tells the write's listeners of the paths a write of the window wrote */
	wrote(paths: readonly string[]): void {
		for (const listener of this.writeListeners) {
			listener(paths);
		}
	}

	/** Open pages keep their editor and go on saving and reading at their new path after `moves` */
	follow(moves: readonly { from: string; to: string }[]): void {
		for (const page of this.$pages.get()) {
			const moved = movedPath(page.path, moves);
			if (moved !== page.path) {
				page.follow(moved);
			}
		}
		for (const [path, typing] of [...this.kept]) {
			this.kept.delete(path);
			this.kept.set(movedPath(path, moves), typing);
		}
	}
}

/** Typing a file can't hold as it is, such as YAML that doesn't read */
export interface TKeptTyping {
	text: string;
	/** The file's text it was made from */
	base: string | null;
	/** Why it isn't in the file */
	problem: string;
	/** The toast that tells so, which closes once the file shows again */
	toast: string;
}
