import { parentPath } from './page-file';

// What an empty tab shows, as a place of `DataHistory`'s steps; no path is empty
const EMPTY_TAB = '';

/**
 * The places a change to data shows in, and which of them are on screen, for `DataHistory`'s rule that ⌘Z only takes
 * back a step with a place on screen. A place is a page, a database's folder or what a tab shows. On screen are what
 * the current tab shows, the page in the peek, and the databases views there show (`showDatabase`).
 */
export class ScreenPlaces {
	// The databases the views on screen show, by how many show each, see `showDatabase`
	private readonly shownDatabases = new Map<string, number>();

	/**
	 * `current` is what the current tab shows, `peeked` the page in the peek, `databases` the workspace's database
	 * folders, `pageOf` a folder's page as Rust names it (`FileEntry.companion`), and `latestPath` where a page renamed
	 * or moved in this window is now
	 */
	constructor(
		private readonly current: () => string | null,
		private readonly peeked: () => string | null,
		private readonly databases: () => ReadonlySet<string>,
		private readonly pageOf: (folder: string) => string | null,
		private readonly latestPath: (path: string) => string
	) {}

	/**
	 * Counts the database at `folder` as on screen while a view of it shows, such as a view block in the open page,
	 * so ⌘Z there takes back its changes. Answers how to stop counting it.
	 */
	showDatabase(folder: string): () => void {
		this.shownDatabases.set(folder, (this.shownDatabases.get(folder) ?? 0) + 1);
		return () => {
			const count = (this.shownDatabases.get(folder) ?? 1) - 1;
			if (count > 0) {
				this.shownDatabases.set(folder, count);
			} else {
				this.shownDatabases.delete(folder);
			}
		};
	}

	/** Whether `place` is on screen, see the class. A page renamed or moved since counts at its new path. */
	isShown(place: string): boolean {
		const now = this.latestPath(place);
		return (
			now === this.screen() || now === this.peeked() || (this.shownDatabases.get(now) ?? 0) > 0
		);
	}

	/** What the current tab shows: a page, a database, a folder, a mode or a review, or an empty tab */
	screen(): string {
		return this.current() ?? EMPTY_TAB;
	}

	/**
	 * Where a change to the pages and databases `targets` shows: those of them that are, and the place the person made
	 * it on
	 */
	of(targets: readonly (string | null)[]): string[] {
		return [
			...targets.filter((target): target is string => target != null && target !== ''),
			this.screen()
		];
	}

	/** The place that shows the page at `path` among others: its database for a row, else the page it is inside */
	holderOf(path: string): string | null {
		return this.placeOf(parentPath(path));
	}

	/** The place that shows what is in `folder`: the database, or the page of the folder's name; none at the top level */
	placeOf(folder: string): string | null {
		if (folder === '') {
			return null;
		}
		return this.databases().has(folder) ? folder : this.pageOf(folder);
	}

	/** The database the page at `path` is a row of, else `null` */
	databaseOfRow(path: string): string | null {
		const folder = parentPath(path);
		return this.databases().has(folder) ? folder : null;
	}
}
