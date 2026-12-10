import { createState } from 'feature-state';
import type { TStandIn, WorkspaceCx } from '../../workspace';

/**
 * The row a view just added, which it holds last among the rows it shows, or its group's, whatever its sort and
 * filters say, until the person leaves it, as Notion does; then it goes where they put it, or out of the view. It is
 * held from the press that added it, by a path standing in for its file's (`PathFollower.standIn`), and is left
 * once the keys are on none of its cells and the peek doesn't show it. A view holds one row, the one added last.
 * `withHeld` puts it among the rows, and `useHeldRow` has it for a view.
 */
export class HeldRowCx {
	/** The row held, `null` for none */
	readonly $row = createState<THeldRow | null>(null);

	// The row the keys are on, see `focus`
	private focused: string | null = null;
	// The held row's writes on their way, and the revision from which on the rows read show those done
	private landing = { writes: 0, until: 0 };
	// The revision of the rows read last
	private revision = -1;

	/** `reload` reads the view's rows again and returns the revision that read will have, see `useDatabaseRows` */
	constructor(
		private readonly workspace: Pick<WorkspaceCx, 'paths' | 'tree' | '$peek'>,
		private readonly reload: () => number
	) {}

	/** Follows what ends the hold, until the returned call */
	mount(): () => void {
		const { tree, $peek } = this.workspace;
		const unlistenPeek = $peek.listen(() => this.settle());
		const unlistenFiles = tree.$files.listen(() => {
			if (this.isGone()) {
				this.release();
			}
		});
		return () => {
			unlistenPeek();
			unlistenFiles();
		};
	}

	/**
	 * Holds a row about to be added in the database at `folder`, and lets go of it when `make`, which makes it, says
	 * it couldn't. `make` is given its stand-in, which leads to its file once that is there, and tells its values as
	 * soon as they are known.
	 */
	async add(
		folder: string,
		row: Pick<THeldRow, 'group' | 'below' | 'isNamed'>,
		make: (standIn: TStandIn, onValues: (values: TRowValues) => void) => Promise<boolean>
	): Promise<void> {
		const { paths, tree } = this.workspace;
		const standIn = paths.standIn(folder);
		const { path } = standIn;
		// Untitled, rather than called by its path
		tree.knowTitle(path, '');
		this.landing = { writes: 0, until: 0 };
		this.$row.set({ ...row, path, properties: {} });
		const making = make(standIn, (properties) => {
			const held = this.$row.get();
			if (held?.path === path) {
				this.$row.set({ ...held, properties });
			}
		});
		await this.write(path, making);
		if (!(await making)) {
			standIn.arrive(null);
			if (this.$row.get()?.path === path) {
				this.release();
			}
		}
	}

	/**
	 * Waits for `run`, a write of the row at `path`, reads the rows again and resolves to the revision from which on
	 * they show it. The held row stays until they do, so it goes where its new values put it.
	 */
	async write(path: string, run: Promise<unknown>): Promise<number> {
		const landing = this.isHeld(path) ? this.landing : { writes: 0, until: 0 };
		landing.writes++;
		await run;
		landing.writes--;
		landing.until = this.reload();
		return landing.until;
	}

	/** The row the keys are on now, one of its cells selected or edited, `null` for none */
	focus(path: string | null): void {
		this.focused = path;
		this.settle();
	}

	/** The rows read at `revision` show */
	read(revision: number): void {
		this.revision = revision;
		this.settle();
	}

	/** Lets go of the row at once, such as when the view goes on to show other rows */
	release(): void {
		if (this.$row.get() != null) {
			this.$row.set(null);
		}
	}

	// Lets go of a row left, once the rows read show it as it is
	private settle(): void {
		const { writes, until } = this.landing;
		const peeked = this.workspace.$peek.get()?.path ?? null;
		const isLanded = writes === 0 && this.revision >= until;
		if (isLanded && !this.isHeld(this.focused) && !this.isHeld(peeked)) {
			this.release();
		}
	}

	// Whether `path` is the held row's, also one it had before its file was there or before a rename
	private isHeld(path: string | null): boolean {
		const { paths } = this.workspace;
		const held = this.$row.get();
		return held != null && path != null && paths.latestPath(path) === paths.latestPath(held.path);
	}

	// Whether its file was there and went, such as by the ⌘Z that takes it back
	private isGone(): boolean {
		const { paths, tree } = this.workspace;
		const held = this.$row.get();
		const path = held == null ? null : paths.latestPath(held.path);
		return path != null && path !== held?.path && !tree.has(path) && !paths.isMoving(path);
	}
}

/** A row's values, by property */
export type TRowValues = Record<string, unknown>;

/** The row a view holds, see `HeldRowCx` */
export interface THeldRow {
	/** The path it was added at, which stands in for its file's, see `PathFollower.latestPath` */
	path: string;
	/** The values it starts with, once known */
	properties: TRowValues;
	/** The group it was added in, and the sub-group inside it, by value; `null` for one added to the view as a whole */
	group: { value: unknown; sub: unknown } | null;
	/** The row it was added below, by the path that had then, `null` for one added last */
	below: string | null;
	/** Whether it takes its name in its place, rather than in the page it opens */
	isNamed: boolean;
}
