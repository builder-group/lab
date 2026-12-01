import React from 'react';
import type { RowPage, RowQuery } from '@/environment';
import {
	allProperties,
	toRowQuery,
	type TDatabaseSchema,
	type TProperty,
	type TView
} from '../database';
import { layoutOf, layoutView } from '../layouts';
import { PAGE_SIZE, useDatabaseRows } from '../use-database';
import { rowWindow, type TRowWindow } from './row-window';

/**
 * The rows a view shows, with every property the database has, its own and the reverse sides other databases
 * add, fetched as its layout's `rows` says. A table or list shows every row but fetches only those around the part
 * in view, which it tells with `showRows`; a gallery fetches every row it shows. `firstRows` is how many show until
 * "Load more", which adds as many again, like Notion's load limit; `null` shows all of them, or `PAGE_SIZE` in a
 * gallery. `thisPath` is the page showing the view. A board fetches its own rows, by column, so here it only counts
 * rows and groups.
 */
export function useViewRows(
	folder: string,
	schema: TDatabaseSchema | null,
	view: TView,
	thisPath: string | null = null,
	firstRows: number | null = null,
	search = ''
): TViewRowsState {
	const [cap, setCap] = React.useState<{ key: string; rows: number | null }>({
		key: '',
		rows: firstRows
	});
	const [inView, setInView] = React.useState<TRowWindow>(() => rowWindow(null, 0, 0));
	const properties = React.useMemo(() => (schema == null ? [] : allProperties(schema)), [schema]);
	const shown = React.useMemo(() => layoutView(view, properties), [view, properties]);
	// A different view, or another load limit, starts again from the first rows
	const capKey = `${String(firstRows)}:${JSON.stringify(view)}`;
	const { rows } = layoutOf(view);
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
		if (schema == null) {
			return null;
		}
		const base = toRowQuery(folder, { ...schema, properties }, shown, limit, thisPath, search);
		return { ...(isCounted ? countedGroups(base, properties) : base), offset };
	}, [folder, schema, properties, shown, limit, thisPath, offset, search, isCounted]);
	const { page, shownQuery, revision, error, reload } = useDatabaseRows(query);
	const showRows = React.useCallback(
		(start: number, end: number) => setInView((current) => rowWindow(current, start, end)),
		[]
	);
	const matching = page?.matching ?? 0;
	return {
		page,
		error,
		// Rows of another window are no reason to dim the view, only those of other filters or sorts
		isStale: !isSameView(shownQuery, query),
		revision,
		reload,
		properties,
		count: rowCap == null ? matching : Math.min(matching, rowCap),
		showRows,
		loadMore: () => setCap({ key: capKey, rows: (rowCap ?? matching) + step })
	};
}

interface TViewRowsState {
	page: RowPage | null;
	error: string | null;
	isStale: boolean;
	revision: number;
	reload: () => number;
	/** The database's properties, then the reverse sides other databases add */
	properties: TProperty[];
	/** Rows the view shows before "Load more", of which `page` holds those around the part in view */
	count: number;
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
