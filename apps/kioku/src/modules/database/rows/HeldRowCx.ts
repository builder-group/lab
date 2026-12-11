import { createState } from 'feature-state';
import type { TStandIn, WorkspaceCx } from '../../workspace';

/**
 * The row a view just added, which it holds last among the rows it shows, or its group's, whatever its sort and
 * filters say, until the person leaves it, as Notion does; then it goes where they put it, or out of the view. It is
 * held from the press that added it, by a path standing in for its file's (`PathFollower.standIn`), and is left
 * once the keys are on none of its cells and the peek doesn't show it. A view holds one row, the one added last, or
 * one edited since, which it keeps where it was while the keys go on in it, see `write`.
 * `withHeld` puts it among the rows, and `useHeldRow` has it for a view.
 */
export class HeldRowCx {
	/** The row held, `null` for none */
	readonly $row = createState<THeldRow | null>(null);

	// The row the keys are on, see `focus`
	private focused: { path: string; column: number | null } | null = null;
	// The column a kept row was written in, until the keys go on to another of its cells
	private writtenIn: number | null = null;
	// The held row's writes on their way, and the revision from which on the rows read show those done
	private landing: TLanding = { writes: 0, until: -1 };
	// Rows waiting to be made until the one held before shows as written, see `landed`
	private waiting: { landing: TLanding; go: () => void }[] = [];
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
			this.stopWaiting();
		};
	}

	/**
	 * Holds a row about to be added in the database at `folder`, and lets go of it when `make`, which makes it, says
	 * it couldn't. `make` is given its stand-in, which leads to its file once that is there, and tells its values as
	 * soon as they are known. A named row is made once the one named before it shows as written: names typed faster
	 * than that would have rows take each other's untitled path, or be made out of order.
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
		const before = this.landing;
		this.landing = { writes: 0, until: -1 };
		this.$row.set({ ...row, path, properties: {}, isKept: false });
		const onValues = (properties: TRowValues): void => {
			const held = this.$row.get();
			if (held?.path === path) {
				this.$row.set({ ...held, properties });
			}
		};
		const making =
			!row.isNamed || this.isLanded(before)
				? make(standIn, onValues)
				: this.landed(before).then(() => make(standIn, onValues));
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
	 * they show it. The held row stays until they do, so it goes where its new values put it. The row the keys are on is
	 * held at `kept`, its place as it is written: should its new value leave the view, it goes at once, unless the keys
	 * went on to another of its cells, as Tab does, which then don't lose it.
	 */
	async write(
		path: string,
		run: Promise<unknown>,
		kept?: Pick<THeldRow, 'group' | 'below' | 'properties'>
	): Promise<number> {
		const { paths } = this.workspace;
		const focused = this.focused;
		const isFocused = focused != null && paths.latestPath(focused.path) === path;
		if (kept != null && isFocused && !this.isHeld(path) && this.isLanded(this.landing)) {
			this.landing = { writes: 0, until: -1 };
			this.writtenIn = focused.column;
			this.$row.set({ ...kept, path, isNamed: false, isKept: true });
		}
		const held = this.$row.get();
		if (kept != null && held?.isKept === true && this.isHeld(path)) {
			// What it shows as this write takes it from the rows, until it is read itself
			this.$row.set({ ...held, properties: kept.properties });
		}
		const landing = this.isHeld(path) ? this.landing : { writes: 0, until: -1 };
		landing.writes++;
		await run;
		landing.writes--;
		landing.until = this.reload();
		return landing.until;
	}

	/** The row the keys are on now, its cell in `column` selected or edited, `null` for none */
	focus(path: string | null, column: number | null = null): void {
		this.focused = path == null ? null : { path, column };
		if (this.isHeld(path) && column !== this.writtenIn) {
			this.writtenIn = null;
		}
		this.settle();
	}

	/** The rows read at `revision` show */
	read(revision: number): void {
		this.revision = revision;
		this.settle();
	}

	/** Lets go of the row at once, such as when the view goes on to show other rows */
	release(): void {
		this.stopWaiting();
		this.writtenIn = null;
		if (this.$row.get() != null) {
			this.$row.set(null);
		}
	}

	// Lets go of a row left, once the rows read show it as it is
	private settle(): void {
		const ready = this.waiting.filter((add) => this.isLanded(add.landing));
		this.waiting = this.waiting.filter((add) => !ready.includes(add));
		for (const add of ready) {
			add.go();
		}
		const peeked = this.workspace.$peek.get()?.path ?? null;
		const isOnIt = this.isHeld(this.focused?.path ?? null) && this.writtenIn == null;
		if (this.isLanded(this.landing) && !isOnIt && !this.isHeld(peeked)) {
			this.release();
		}
	}

	private isLanded({ writes, until }: TLanding): boolean {
		return writes === 0 && this.revision >= until;
	}

	// Resolves once the rows read show a row's writes, or no more rows are read here
	private landed(landing: TLanding): Promise<void> {
		return new Promise((go) => this.waiting.push({ landing, go }));
	}

	private stopWaiting(): void {
		for (const add of this.waiting.splice(0)) {
			add.go();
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
		const wasThere = held?.isKept === true || path !== held?.path;
		return path != null && wasThere && !tree.has(path) && !paths.isMoving(path);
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
	/** The row it was added below, by the path that had then, `null` for one added last, or one kept first */
	below: string | null;
	/** Whether it was there already and only keeps its place, should the rows read no longer list it */
	isKept: boolean;
	/** Whether it takes its name in its place, rather than in the page it opens */
	isNamed: boolean;
}

/** A row's writes on their way, and the revision from which on the rows read show those done */
interface TLanding {
	writes: number;
	until: number;
}
