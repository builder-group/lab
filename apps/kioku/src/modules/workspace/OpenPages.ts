import { createState } from 'feature-state';
import type { PageRead } from '@/environment';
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
	// The last read of pages that aren't open, by path, see `lastRead`; the oldest forgotten first
	private readonly reads = new Map<string, PageRead>();
	// Counts the forgetting of reads, so a read ahead that a write overtook isn't kept, see `readAhead`
	private forgotten = 0;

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

	/**
	 * The file at `path` as a page last read it, or a read ahead of an open, while no write or outside change touched it
	 * since, so a page opened again shows at once and reads its file again behind it. `null` for none.
	 */
	lastRead(path: string): PageRead | null {
		return this.reads.get(path) ?? null;
	}

	/** Keeps `read`, the file at `path` as a page closing read it last, see `lastRead` */
	keepRead(path: string, read: PageRead): void {
		this.reads.delete(path);
		this.reads.set(path, read);
		for (const oldest of this.reads.keys()) {
			if (this.reads.size <= KEPT_READS) {
				break;
			}
			this.reads.delete(oldest);
		}
	}

	/**
	 * Keeps what `read` answers for the file at `path`, read before the page opens, such as as the pointer goes down on
	 * its row, so the open shows it at once. An answer a write or an outside change overtook isn't kept.
	 */
	readAhead(path: string, read: () => Promise<PageRead>): void {
		if (this.reads.has(path) || this.$pages.get().some((page) => page.path === path)) {
			return;
		}
		const asked = this.forgotten;
		void read().then(
			(answer) => {
				if (this.forgotten === asked) {
					this.keepRead(path, answer);
				}
			},
			() => undefined
		);
	}

	private forgetReads(paths: readonly string[]): void {
		this.forgotten += 1;
		for (const path of [...this.reads.keys()]) {
			if (isNamed(path, paths)) {
				this.reads.delete(path);
			}
		}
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
	 * repeats made. A change from outside the app, `isOutside`, shows for a moment where it arrives. A page closing
	 * reads nothing, but forgets its last read, which it would otherwise keep for its next open.
	 */
	reload(paths: readonly string[], by: PageCx | null = null, isOutside = false): void {
		this.forgetReads(paths);
		const isChanged = (page: PageCx): boolean => page !== by && isNamed(page.path, paths);
		for (const page of this.$pages.get()) {
			if (isChanged(page)) {
				page.reload(isOutside);
			}
		}
		for (const page of this.closing.keys()) {
			if (isChanged(page)) {
				page.forgetRead();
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
		this.forgetReads(paths);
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
		this.forgetReads(moves.map((move) => move.from));
	}
}

// Whether one of `paths` names the file at `path`, as itself or a folder above it, `''` naming every file
function isNamed(path: string, paths: readonly string[]): boolean {
	return paths.some((p) => p === '' || p === path || path.startsWith(`${p}/`));
}

// Reads of closed pages kept at most, a few tabs' worth of going back and forth
const KEPT_READS = 30;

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
