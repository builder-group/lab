import type React from 'react';
import type { Row, RowGroup, RowPage, RowQuery } from '@/environment';
import type { TOpenPress, TTypedTitle } from '../../workspace';
import type { TDatabaseSchema, TProperty, TView, TViewType } from '../database';
import type { TDatabaseControls, TViews } from '../properties/PropertyMenu';
import type { THeldInPage, TPendingEdit, TRowItem } from '../rows/row-window';
import type { TNewRowCells } from '../rows/rows';

/**
 * A layout a database's view shows its rows in, such as a table or a board: one folder under `layouts/`, listed in
 * `LAYOUTS`. Everything that differs by layout asks its descriptor, so nothing else names a layout.
 */
export interface TLayout {
	/**
	 * Its name as database.yaml's `type:` writes it, one of Rust's `ViewType`; an app's layout says `table`, the layout
	 * Rust works its rows out as, and names itself in `appType`
	 */
	type: TViewType;
	/** An app's layout's `type:`, `example.habits.year`, see `docs/apps.md` */
	appType?: string;
	label: string;
	icon: React.FC<{ className?: string }>;
	/** The layout itself, drawn from what `DatabaseContent` hands every layout */
	View: React.FC<TLayoutProps>;
	/** Its own rows of View settings › Layout, such as a gallery's Card preview and Card size */
	Settings?: React.FC<TLayoutSettingsProps>;
	/** Its own rows of View settings › Group, such as a board's Color columns */
	GroupSettings?: React.FC<TLayoutSettingsProps>;
	/**
	 * `optional`: groups are sections a view may have, and a new grouping hides the empty ones, as Notion's table's do.
	 * `columns`: groups are its columns, so a view always has them, and empty ones show to drag pages into.
	 */
	groups: 'optional' | 'columns';
	/**
	 * Whether it shows Notion's Sub-group, a second grouping inside each group: a table's or list's nested in its
	 * groups, a board's as rows across its columns. Rust's `ViewType::sub_groups` says the same.
	 */
	subGroups: boolean;
	/**
	 * `foot`: "New page" under the rows, or under each group's while it groups. `groups`: its own New, in each group, of
	 * which an ungrouped view has one. Where the view's filters hide every row, the foot's New takes its place.
	 */
	newPage: 'foot' | 'groups';
	/**
	 * Whether a new row opens as the view opens its rows, as a gallery's card does, rather than take its name in its
	 * place
	 */
	opensNewPage: boolean;
	/**
	 * How its rows are fetched. `window`: those around the part in view. `pages`: from the first, "Load more" adding
	 * a page. `groups`: only the groups and their counts, and the layout fetches each group's rows itself.
	 */
	rows: 'window' | 'pages' | 'groups';
	/** Whether its foot shows Notion's Calculate, the view's `calculate:` */
	calculates: boolean;
	/**
	 * Whether `DatabaseContent` runs it, with its foot, past its column to the window's edge, on a database's page and
	 * in a page alike, as Notion's table does; a layout may also break out by itself, as a board does
	 */
	breaksOut: boolean;
	/**
	 * Whether it starts with a band of its own, as a table's header, so the view's toolbar above it draws no line under
	 * its tabs, as Notion's draws none over a table
	 */
	hasTopLine: boolean;
}

/** What `DatabaseContent` hands every layout; each takes what it shows */
export interface TLayoutProps {
	folder: string;
	schema: TDatabaseSchema;
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	/** The view as its layout shows it, as Rust works it out, see `useShownView` */
	view: TView;
	/** Its rows' query as Rust works it out, which a layout fetching its own rows sets its windows on */
	query: RowQuery;
	/** The database's properties, then the reverse sides other databases add */
	properties: TProperty[];
	/** The properties it shows, in order */
	columns: TProperty[];
	/** The rows its `rows` asks for: around the part in view, from the first, or only the groups' counts */
	page: RowPage;
	/**
	 * Shows `page` in place of the rows from a drop's release until Rust's rows after it arrive, with `items` made from
	 * its groups, so dropped rows show where they landed with no frame of where they were, see `useHeld`
	 */
	onLand: (page: RowPage) => void;
	/** Every line a table or list shows, see `rowItems` */
	items: TRowItem[];
	/** The count of reloads `page` was read after, see `useViewRows` */
	revision: number;
	/** The property the view groups by, `undefined` when it doesn't group or the property is gone */
	groupProperty: TProperty | undefined;
	groupName: string;
	/** The property the view sub-groups by inside its groups, `undefined` when it doesn't */
	subGroupProperty: TProperty | undefined;
	subGroupName: string;
	/** The keys of the folded groups */
	collapsed: ReadonlySet<string>;
	/** The page showing the view, which `contains: $this` means */
	thisPath: string | null;
	/**
	 * What changes the views and the database's properties, such as a column's menu, its width or a dragged order;
	 * `null` while the view is read-only, see `useIsViewReadOnly`
	 */
	controls: TDatabaseControls | null;
	/** The words typed in the view's search */
	search: string;
	/** A view block, whose left is the page's block handles */
	isInPage: boolean;
	/** Rows picked by their checkboxes or a cell range */
	selected: ReadonlySet<string>;
	onSelectRows: (paths: ReadonlySet<string>) => void;
	/**
	 * What shows under the rows: why none match, "Load more" and, in a `foot` layout, "New page". A layout that
	 * fetches its groups itself has its own in each group and leaves it out. Where the view's filters hide every row,
	 * it holds Edit filters and New, see `isFilteredOut`.
	 */
	foot: React.ReactNode;
	/** Reads the rows again, returning the revision that read will have */
	reload: () => number;
	/**
	 * Says which rows a layout that fetches its groups' rows itself lists, in the order it shows them, which the
	 * peek's ↑ and ↓ move between; the others list `page`'s
	 */
	onListRows: (rows: readonly Row[] | null) => void;
	/** Opens a row as its view says, see `useOpenRow` */
	onOpenRow: (path: string, press?: TOpenPress) => void;
	/** Moves the rows at `paths` to Trash */
	onTrash: (paths: string[]) => void;
	/** Moves the rows at `paths` to Trash from Backspace or Delete, asking first in an alert for more than one */
	onDeleteRows: (paths: string[]) => void;
	/** The rows the person moved to Trash last, with `onTrash` or the row menu, past which a table's keys go on */
	trashed: readonly string[];
	/** Opens the menu of the rows at `paths` at a point in the window, the one a right-click opens */
	onRowMenu: (paths: string[], x: number, y: number, owner: Element) => void;
	/** Tells which rows are in view, `end` exclusive, so the rows around them are fetched */
	onShowRows: (start: number, end: number) => void;
	onToggleGroup: (key: string) => void;
	/**
	 * Values changed but not read back yet, already laid over `page`; a layout fetching its own rows lays those its
	 * rows don't show yet over them, see `withEdits`
	 */
	edits: readonly TPendingEdit[];
	/** Changes a row's value, which shows at once, until the rows read after its write show it */
	onSetValue: (row: Row, name: string, value: unknown) => void;
	/** Renames a row's page, resolved once it is written */
	onRename: (row: Row, title: TTypedTitle) => Promise<void>;
	/**
	 * Adds a row last, or below the row at the path `below`, in `group` and its sub-group `sub` with their values,
	 * which shows at once and takes its name in its place (`newRow`) or opens (`TLayout.opensNewPage`), see `useHeldRow`
	 */
	onAddRow: (group?: RowGroup | null, sub?: RowGroup | null, below?: string | null) => void;
	/** Adds rows last in `group` and its sub-group `sub`, with their cells filled, such as pasted ones */
	onAddRows: (
		rows: TNewRowCells[],
		group?: RowGroup | null,
		sub?: RowGroup | null
	) => Promise<void>;
	/**
	 * The path the row just added was added at, which its row can have left since, see `PathFollower.latestPath`, while
	 * the view holds it: its name takes the caret once. `null` for none, and for one that opened.
	 */
	newRow: string | null;
	/** Whether the row just added was added below another, where it stays once it is named */
	isNewRowPlaced: boolean;
	/** The row the view holds, already in its place in `page`; a layout fetching its own rows puts it among them */
	held: THeldInPage | null;
	/**
	 * Tells which row the keys are on, one of its cells selected or edited or its name typed, `null` for none, and the
	 * column of a table's cell
	 */
	onFocusRow: (path: string | null, column?: number) => void;
}

/** What a layout's part of the view menu gets */
export interface TLayoutSettingsProps {
	views: TViews;
	properties: TProperty[];
}
