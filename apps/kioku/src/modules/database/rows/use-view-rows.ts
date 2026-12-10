import React from 'react';
import type { RowPage, RowQuery } from '@/environment';
import { allProperties, type TDatabaseSchema, type TProperty } from '../database';
import { layoutOf } from '../layouts';
import { PAGE_SIZE, useDatabaseRows } from '../use-database';
import type { TShownView } from '../views/view-query';
import { rowWindow, withHeld, type TRowWindow } from './row-window';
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
	firstRows: number | null = null
): TViewRowsState {
	const [cap, setCap] = React.useState<{ key: string; rows: number | null }>({
		key: '',
		rows: firstRows
	});
	const [inView, setInView] = React.useState<TRowWindow>(() => rowWindow(null, 0, 0));
	const properties = React.useMemo(() => (schema == null ? [] : allProperties(schema)), [schema]);
	// A different view, or another load limit, starts again from the first rows
	const capKey = `${String(firstRows)}:${JSON.stringify(shown?.query ?? null)}`;
	const { rows } = layoutOf(shown?.view ?? {});
	const isPaged = rows === 'pages';
	const isCounted = rows === 'groups';
	const step = firstRows ?? PAGE_SIZE;
	const rowCap = (cap.key === capKey ? cap.rows : firstRows) ?? (isPaged ? PAGE_SIZE : null);
	const fetched =
		rowCap != null && (isPaged || inView.offset >= rowCap) ? { offset: 0, limit: rowCap } : inView;
	const windowLimit =
		rowCap == null ? fetched.limit : Math.min(fetched.limit, rowCap - fetched.offset);
	const limit = isCounted ? 0 : windowLimit;
	const offset = isCounted ? 0 : fetched.offset;
	const query = React.useMemo(() => {
		if (shown == null) {
			return null;
		}
		const base = { ...shown.query, limit };
		return { ...(isCounted ? countedGroups(base, properties) : base), offset };
	}, [shown, properties, limit, offset, isCounted]);
	const read = useDatabaseRows(query);
	const { shownQuery, error, reload } = read;
	const showRows = React.useCallback(
		(start: number, end: number) => setInView((current) => rowWindow(current, start, end)),
		[]
	);
	const held = useHeldRow(schema, shown, read);
	const { inPage, isMoving } = held;
	// The rows read just after the held row's file is made or renamed list it at a path that isn't known to be its
	// yet, as a row of its own, so those read before show until it is
	const [settled, setSettled] = React.useState(read.page);
	if (!isMoving && settled !== read.page) {
		setSettled(read.page);
	}
	const readPage = isMoving ? settled : read.page;
	const matching = readPage?.matching ?? 0;
	const readCount = rowCap == null ? matching : Math.min(matching, rowCap);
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
		// Rows of another window are no reason to dim the view, only those of other filters or sorts
		isStale: !isSameView(shownQuery, query),
		revision: held.revision,
		reload,
		properties,
		count,
		held,
		showRows,
		loadMore: () => setCap({ key: capKey, rows: (rowCap ?? matching) + step })
	};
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

/**
 * The query that counts a layout's groups, which fetches each group's rows itself. Its multi-select groups are its
 * options, each queried for the rows that have it, so they count their own rows and hide empty ones by those
 * counts, see BoardView: here none is hidden.
 */
function countedGroups(query: RowQuery, properties: TProperty[]): RowQuery {
	const isMulti = properties.some(
		(p) => p.name === query.groupBy?.property && p.type === 'multi_select'
	);
	return isMulti && query.groupBy != null
		? { ...query, groupBy: { ...query.groupBy, hideEmpty: false } }
		: query;
}

function isSameView(a: RowQuery | null, b: RowQuery | null): boolean {
	if (a == null || b == null) {
		return a === b;
	}
	const rest = (q: RowQuery): string => JSON.stringify({ ...q, offset: 0, limit: 0 });
	return rest(a) === rest(b);
}
