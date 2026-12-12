import React from 'react';
import type { RowPage, RowQuery } from '@/environment';
import { useWorkspace, type PathFollower } from '../../workspace';
import { allProperties, type TDatabaseSchema, type TProperty, type TView } from '../database';
import { layoutOf, useLayoutOf } from '../layouts';
import { PAGE_SIZE, useDatabaseRows } from '../use-database';
import type { TShownView } from '../views/view-query';
import { listedCount, rowWindow, withHeld, type TRowWindow } from './row-window';
import { useHeldRow, type THeldRowState } from './use-held-row';

/**
 * The rows a view shows, with every property the database has, its own and the reverse sides other databases
 * add, fetched as its layout's `rows` says, by the query Rust worked out for it (`shown`, see `useShownView`). A
 * table or list shows every row but fetches only those around the part in view, which it tells with `showRows`; a
 * gallery fetches every row it shows. `firstRows` is how many show until "Load more", which adds as many again, like
 * Notion's load limit; `null` shows all of them, or `PAGE_SIZE` in a gallery. A board fetches its own rows, by
 * column, so here it only counts rows and groups.
 */
export function useViewRows(
	schema: TDatabaseSchema | null,
	shown: TShownView | null,
	firstRows: number | null | undefined = null
): TViewRowsState {
	const [cap, setCap] = React.useState<{ key: string; rows: number | null }>({
		key: '',
		rows: firstRows ?? null
	});
	const [inView, setInView] = React.useState<TRowWindow>(() => rowWindow(null, 0, 0));
	const properties = React.useMemo(() => (schema == null ? [] : allProperties(schema)), [schema]);
	// A different view, or another load limit, starts again from the first rows
	const capKey = `${String(firstRows)}:${JSON.stringify(shown?.query ?? null)}`;
	const view = shown?.view ?? {};
	// An app's layout counts once the workspace's apps are read
	const isCounted = useLayoutOf(view).rows === 'groups';
	const step = firstRows ?? PAGE_SIZE;
	const shownCap = cap.key === capKey ? cap.rows : firstRows;
	const rowCap = rowCapOf(view, shownCap);
	const { offset, limit } = viewWindow(view, shownCap, inView);
	const query = React.useMemo(() => {
		if (shown == null) {
			return null;
		}
		const base = { ...shown.query, limit };
		return { ...base, offset };
	}, [shown, limit, offset]);
	const read = useDatabaseRows(query);
	const { shownQuery, error, reload } = read;
	const showRows = React.useCallback(
		(start: number, end: number) => setInView((current) => rowWindow(current, start, end)),
		[]
	);
	const held = useHeldRow(schema, shown, read);
	const { inPage, isMoving } = held;
	// The rows read just after the held row's file is made or renamed list it at a path that isn't known to be its
	// yet, as a row of its own, so those read before show until it is, or until some read list only rows those had: kept
	// longer, the page the next untitled row is made at would be one of theirs, renamed since
	const { paths } = useWorkspace();
	const [settled, setSettled] = React.useState(read.page);
	if (settled !== read.page && (!isMoving || listsOnly(read.page, settled, paths))) {
		setSettled(read.page);
	}
	const readPage = isMoving ? settled : read.page;
	const listed = readPage == null ? 0 : listedCount(readPage);
	const readCount = rowCap == null ? listed : Math.min(listed, rowCap);
	const { page, count } = React.useMemo(
		() =>
			readPage == null || inPage == null || isCounted
				? { page: readPage, count: readCount }
				: withHeld(readPage, inPage, readCount),
		[readPage, inPage, isCounted, readCount]
	);
	return {
		page,
		error,
		// Rows of another window are no reason to dim the view, only those of other filters or sorts; nor is the
		// database's folder renamed or moved since
		isStale: !isSameView(shownQuery, query, (folder) => paths.latestPathBelow(folder)),
		revision: held.revision,
		reload,
		properties,
		count,
		held,
		showRows,
		loadMore: () => setCap({ key: capKey, rows: (rowCap ?? listed) + step })
	};
}

/**
 * The rows a view in `view`'s layout fetches while it shows `cap` rows until "Load more", `null` for all of them, and
 * those around `inView` are in view, see `useViewRows`
 */
export function viewWindow(
	view: Pick<TView, 'type' | 'otherType'>,
	cap: number | null | undefined,
	inView: TRowWindow
): TRowWindow {
	const { rows } = layoutOf(view);
	if (rows === 'groups') {
		return { offset: 0, limit: 0 };
	}
	const rowCap = rowCapOf(view, cap);
	const fetched =
		rowCap != null && (rows === 'pages' || inView.offset >= rowCap)
			? { offset: 0, limit: rowCap }
			: inView;
	const limit = rowCap == null ? fetched.limit : Math.min(fetched.limit, rowCap - fetched.offset);
	return { offset: fetched.offset, limit };
}

/** The rows a view fetches as it first shows, before any is in view, see `viewWindow` */
export function firstWindow(
	view: Pick<TView, 'type' | 'otherType'>,
	cap: number | null | undefined
): TRowWindow {
	return viewWindow(view, cap, rowWindow(null, 0, 0));
}

// The rows a view shows until "Load more": `cap`, else every row, or `PAGE_SIZE` in a layout fetched by pages
function rowCapOf(
	view: Pick<TView, 'type' | 'otherType'>,
	cap: number | null | undefined
): number | null {
	return cap ?? (layoutOf(view).rows === 'pages' ? PAGE_SIZE : null);
}

/** Whether `page` lists only rows `before` did, at the paths they have now, and counts no more */
function listsOnly(page: RowPage | null, before: RowPage | null, paths: PathFollower): boolean {
	if (page == null || before == null || page.matching > before.matching) {
		return false;
	}
	const known = new Set(before.rows.map((row) => paths.latestPath(row.path)));
	return page.rows.every((row) => known.has(row.path));
}

interface TViewRowsState {
	/** Those fetched, with the row it holds in its place, see `useHeldRow` */
	page: RowPage | null;
	error: string | null;
	isStale: boolean;
	revision: number;
	reload: () => number;
	/** The database's properties, then the reverse sides other databases add */
	properties: TProperty[];
	/** Rows the view shows before "Load more", of which `page` holds those around the part in view */
	count: number;
	/** The row just added, which the view holds at its end, and how it adds one */
	held: THeldRowState;
	/** Tells which rows are in view, `end` exclusive, so the rows around them are fetched */
	showRows: (start: number, end: number) => void;
	loadMore: () => void;
}

function isSameView(
	a: RowQuery | null,
	b: RowQuery | null,
	latest: (folder: string) => string
): boolean {
	if (a == null || b == null) {
		return a === b;
	}
	const rest = (q: RowQuery): string =>
		JSON.stringify({ ...q, folder: latest(q.folder), offset: 0, limit: 0 });
	return rest(a) === rest(b);
}
