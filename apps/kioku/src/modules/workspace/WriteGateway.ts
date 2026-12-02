import { commands, isErrorKind, type Wrote } from '@/environment';
import type { TDataStep } from './DataHistory';
import type { PageCx } from './PageCx';
import type { WorkspaceCx } from './WorkspaceCx';

/**
 * The one way the window's writes reach Rust, shared by `WorkspaceCx`'s write groups. A write keeps one order
 * (`run`): the typing not saved yet of the open pages it changes is written first, and a page waiting in memory gets
 * its file, so neither races the op; then the op; then one refresh of what it wrote (`refresh`). Its ⌘Z step is
 * recorded as it is asked for (`record`). The few writes of another shape, such as a rename, take the same steps one
 * by one. The gateway also keeps the pages that wait in memory until their first write (`keepDraft`).
 */
export class WriteGateway {
	// Pages opened but not written yet, by path: today's page that ⌘J opens before its repeat made it stays in memory
	// until the first edit
	private readonly drafts = new Map<string, string>();

	constructor(private readonly workspace: TWriteParts) {}

	/** Runs `write` in the gateway's order, recording its ⌘Z step as it is asked for, and resolves to the op's answer */
	run<T>(write: TWrite<T>): Promise<T> {
		const run = this.send(write);
		if (write.undo != null) {
			this.record(run, write.undo(run));
		}
		return run;
	}

	// Nothing waits before an op that has nothing to write first, so it is sent at once, in the order it was asked
	private async send<T>(write: TWrite<T>): Promise<T> {
		const { after, flush = [], drafts = [] } = write;
		if (after != null) {
			await after;
		}
		if (flush.length > 0) {
			await this.flush(flush);
		}
		for (const path of drafts) {
			await this.writeDraft(path);
		}
		const answer = await write.send();
		const refresh = typeof write.refresh === 'function' ? write.refresh(answer) : write.refresh;
		await this.refresh(refresh.paths, refresh);
		return answer;
	}

	/** Writes the typing of the open pages at or below each of `paths`, `''` the whole workspace */
	async flush(paths: readonly string[]): Promise<void> {
		await Promise.all(paths.map((path) => this.workspace.openPages.flushBelow(path)));
	}

	/**
	 * Sends a write of `path`'s text from `base`, or as a new file for a page that waits in memory. When its file was
	 * made meanwhile, by its repeat, `kioku mcp` or a pull, the file takes the draft's place, and the write goes again
	 * from the draft, the text the window read, so it merges with that file.
	 */
	async sendText(
		path: string,
		base: string | null,
		send: (base: string | null) => Promise<Wrote>
	): Promise<Wrote> {
		const draft = this.drafts.get(path);
		if (draft == null) {
			return send(base);
		}
		try {
			return await send(null);
		} catch (error) {
			if (!isErrorKind(error, 'createdMeanwhile')) {
				throw error;
			}
			this.drafts.delete(path);
			return send(draft);
		}
	}

	/**
	 * Every write ends here, and only here is the change list asked for again after one. The written pages no longer
	 * wait in memory, the edit moves the next version's break, and open pages the write changed read their file again,
	 * but the one whose own write it was. The tree is read again before the write resolves when a path is new or
	 * `isTreeChanged`, such as after a delete or a revert, and after it otherwise, for icons, orders and kioku.yaml. The
	 * change list is read without waiting: Changes, the sidebar's marks and the views follow `versions.$changes`, and a
	 * write that waited for git's status would show its own result later, such as a property just set.
	 *
	 * A typing save reads neither: it adds no file, and leaves the change list to its `FilesChanged`, which
	 * `VersionsCx` follows
	 */
	async refresh(paths: readonly string[], options: TRefreshOptions = {}): Promise<void> {
		const { tree, versions, openPages } = this.workspace;
		const {
			isTreeChanged = paths.some((path) => !tree.has(path)),
			isTyping = false,
			by = null,
			reload = paths
		} = options;
		for (const path of paths) {
			this.drafts.delete(path);
		}
		versions.noteEdit();
		openPages.reload(reload, by);
		if (isTreeChanged) {
			await tree.refresh();
		} else if (!isTyping) {
			tree.refreshSoon();
		}
		if (!isTyping) {
			versions.refreshSoon();
		}
	}

	/**
	 * Records a write as it is asked for, so ⌘Z pressed while it is on its way takes it back once it lands; one that
	 * is refused has nothing to take back. Its places are `step.places` and the place it was asked on
	 * (`ScreenPlaces.of`), and with `isFollowed` also what the tab shows once it landed, for a change that opens or
	 * closes a page, such as a duplicate the tab opens.
	 */
	record(run: Promise<unknown>, step: TUndo): void {
		const isWritten = run.then(
			() => true,
			() => false
		);
		const { places: screen, history } = this.workspace;
		const places = screen.of(step.places);
		history.record({
			undo: async () => (await isWritten) && step.undo(),
			redo: () => step.redo(),
			places
		});
		if (step.isFollowed === true) {
			void isWritten.then(() => places.push(screen.screen()));
		}
	}

	/**
	 * Writes the typing of the open pages at `paths`, and the file of each that waits in memory, before an op that
	 * changes them besides what it is sent for, such as a new row's link written in the page showing its view
	 */
	async prepare(paths: readonly string[]): Promise<void> {
		await this.flush(paths);
		for (const path of paths) {
			await this.writeDraft(path);
		}
	}

	/** The text of the page at `path` while it waits in memory, `null` once it has a file or never waited */
	draftOf(path: string): string | null {
		return this.drafts.get(path) ?? null;
	}

	/** Keeps `text` as the page at `path` until its first write, which makes its file */
	keepDraft(path: string, text: string): void {
		this.drafts.set(path, text);
	}

	/** A page that waits in memory gives way to its file once the tree lists one, by its repeat, `kioku mcp` or a pull */
	dropListedDrafts(): void {
		for (const path of this.drafts.keys()) {
			if (this.workspace.tree.has(path)) {
				this.drafts.delete(path);
			}
		}
	}

	// Writes a page that only waits in memory, before something other than its editor changes it
	private async writeDraft(path: string): Promise<void> {
		const draft = this.drafts.get(path);
		if (draft == null) {
			return;
		}
		await this.sendText(path, null, (from) =>
			commands.writeText(this.workspace.root, path, draft, from)
		);
		await this.refresh([path]);
	}
}

/** The parts of the workspace a write takes */
export type TWriteParts = Pick<
	WorkspaceCx,
	'root' | 'openPages' | 'tree' | 'versions' | 'history' | 'places'
>;

/** One write through `WriteGateway.run`, in the order its fields are listed */
export interface TWrite<T> {
	/** A write this one waits for, such as the last property change of the same page */
	after?: Promise<unknown>;
	/** The paths whose open pages, and those below them, write their typing first */
	flush?: readonly string[];
	/** The pages waiting in memory that get their file first, since the op changes it */
	drafts?: readonly string[];
	/** Sends the op to Rust */
	send: () => Promise<T>;
	/** What the op wrote, for the refresh after it, from its answer where that names it */
	refresh: TRefresh | ((answer: T) => TRefresh);
	/** How ⌘Z takes the write back and ⌘⇧Z does it again, given the write on its way; none for a write without one */
	undo?: (run: Promise<T>) => TUndo;
}

/** The paths a write wrote, and how to refresh after it, see `WriteGateway.refresh` */
export interface TRefresh extends TRefreshOptions {
	paths: readonly string[];
}

export interface TRefreshOptions {
	/** Reads the tree again before the write resolves, by default when a written path is new to it */
	isTreeChanged?: boolean;
	/** A typing save, which leaves the tree and the change list to its `FilesChanged` */
	isTyping?: boolean;
	/** The open page whose own write it was, which has the text and doesn't read it again */
	by?: PageCx | null;
	/** The files whose open pages read them again, by default every written path */
	reload?: readonly string[];
}

/** A write's ⌘Z step, see `WriteGateway.record` */
export interface TUndo extends Omit<TDataStep, 'places'> {
	/** The pages and databases the write changed, `null` for none */
	places: readonly (string | null)[];
	/** Also the place the tab shows once the write landed, for a write that opens or closes a page */
	isFollowed?: boolean;
}
