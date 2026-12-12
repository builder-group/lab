import { useEventCallback, useFeatureState } from 'feature-react/state';
import React from 'react';
import { tryOrTell } from '@/components';
import type { Row, RowGroup, RowPage, RowQuery } from '@/environment';
import { useWhileShown } from '@/hooks';
import { useWorkspace } from '../../workspace';
import { DEFAULT_VIEW, type TDatabaseSchema } from '../database';
import { useRowQueries } from '../use-database';
import type { TShownView } from '../views/view-query';
import { HeldRowCx } from './HeldRowCx';
import type { THeldInPage } from './row-window';
import { createRow, type TNewRowCells, type TNewRowPlace } from './rows';
import { useOpenRow } from './use-open-row';

/**
 * The row a view just added and holds, see `HeldRowCx`, read by its path, as the view's filters can leave it out of
 * the rows, and `addRow`, which adds one. Let go of as the view's filters, sort or grouping change, another view
 * shows or its pane hides.
 */
export function useHeldRow(
	schema: TDatabaseSchema | null,
	shown: TShownView | null,
	rows: { page: RowPage | null; revision: number; reload: () => number }
): THeldRowState {
	const workspace = useWorkspace();
	const { paths, tree } = workspace;
	const { page, reload } = rows;
	const cx = React.useMemo(() => new HeldRowCx(workspace, reload), [workspace, reload]);
	React.useEffect(() => cx.mount(), [cx]);
	useWhileShown(() => () => cx.release(), [cx]);
	const viewKey = JSON.stringify([shown?.view.name, shown?.query]);
	React.useEffect(() => () => cx.release(), [cx, viewKey]);

	const held = useFeatureState(cx.$row);
	const path = held == null ? null : paths.latestPath(held.path);
	const isKept = held?.isKept === true;
	const isListed = isKept && page?.rows.some((each) => paths.latestPath(each.path) === path);
	// Its file is there, and the rows read don't have it, as they do one kept only in case they no longer list it
	const isApart = isKept ? isListed !== true : path !== held?.path;
	const query = shown?.query;
	const queries = React.useMemo(
		() => (isApart && path != null && query != null ? [rowQuery(query, path)] : null),
		[query, path, isApart]
	);
	const answer = useRowQueries(queries, page, rows.revision);
	const read = answer.pages?.[0]?.rows[0];
	const row = React.useMemo((): Row | null => {
		if (held == null || path == null) {
			return null;
		}
		// As read, also at a path it was renamed from since, as every row is until the rows are read again
		if (read != null && paths.latestPath(read.path) === path) {
			return read;
		}
		// Not read at its path yet, which it can have been renamed to
		const title = tree.$fileTitles.get()[path] ?? '';
		return { path, title, properties: held.properties };
	}, [paths, tree, held, path, read]);
	// The held row is read a moment after the rows, so an edit of it shows over it until both are read, also one that
	// took a kept row from them, as it isn't read before
	const unread = isKept ? -1 : rows.revision;
	const ownRevision = answer.isStale ? unread : answer.revision;
	const revision = queries == null ? rows.revision : Math.min(rows.revision, ownRevision);
	React.useLayoutEffect(() => cx.read(rows.revision), [cx, rows.revision]);

	const openRow = useOpenRow(shown?.view ?? DEFAULT_VIEW, () => []);
	const addRow = useEventCallback((at: TAddRow): void => {
		if (schema == null || shown == null) {
			return;
		}
		const { group = null, sub = null, below = null, template, isOpened } = at;
		const { folder } = shown.query;
		const place = placeIn(shown, group, sub);
		const inGroup = group == null ? null : { value: group.value, sub: sub?.value };
		void cx.add(folder, { group: inGroup, below, isNamed: !isOpened }, (standIn, onValues) =>
			// Such as a template whose frontmatter can't be read
			tryOrTell("Couldn't add the page", () =>
				createRow(workspace, folder, schema, null, place, {
					template,
					standIn,
					onValues,
					open: isOpened ? (made) => openRow(made) : undefined
				})
			)
		);
	});
	const addRows = useEventCallback(
		async (cells: TNewRowCells[], group?: RowGroup | null, sub?: RowGroup | null) => {
			if (schema == null || shown == null) {
				return;
			}
			// A row held last would stay under those added
			cx.release();
			const { folder } = shown.query;
			const place = placeIn(shown, group ?? null, sub ?? null);
			await tryOrTell("Couldn't add the pages", async () => {
				// One after another, as rows show in the order they were made
				for (const { title, values } of cells) {
					await createRow(workspace, folder, schema, { text: title }, place, { values });
				}
			});
			reload();
		}
	);
	const below = held?.below == null ? null : paths.latestPath(held.below);
	const inPage = React.useMemo(
		(): THeldInPage | null =>
			row == null
				? null
				: {
						row,
						isAt: (at) => paths.latestPath(at) === path,
						group: held?.group ?? null,
						below,
						isKept,
						groupBy: query?.groupBy?.property ?? null,
						subGroupBy: query?.subGroupBy?.property ?? null
					},
		[paths, path, row, held?.group, isKept, below, query]
	);
	return {
		cx,
		inPage,
		isMoving: path != null && paths.isMoving(path),
		newRow: held?.isNamed === true ? held.path : null,
		isNewRowPlaced: held?.isNamed === true && held.below != null,
		revision,
		addRow,
		addRows
	};
}

export interface THeldRowState {
	cx: HeldRowCx;
	/** The held row and where it goes among the view's rows, `null` for none */
	inPage: THeldInPage | null;
	/** Whether its file is being made, renamed or moved */
	isMoving: boolean;
	/** The held row's path when it takes its name in its place, see `TLayoutProps.newRow` */
	newRow: string | null;
	/** Whether it was added below another row, see `TLayoutProps.isNewRowPlaced` */
	isNewRowPlaced: boolean;
	/** The revision of the rows read, with the held row's own read */
	revision: number;
	addRow: (at: TAddRow) => void;
	/** Adds rows last in a group, with their cells filled, without holding them */
	addRows: (rows: TNewRowCells[], group?: RowGroup | null, sub?: RowGroup | null) => Promise<void>;
}

/** A row to add in a view */
export interface TAddRow {
	/** The group it is added in, and the sub-group inside it; left out for the view as a whole */
	group?: RowGroup | null;
	sub?: RowGroup | null;
	/** The path of the row it goes below, such as the one whose + adds it; left out to go last */
	below?: string | null;
	/** A template's name, `null` for an empty page; the database's default when left out */
	template?: string | null;
	/** Whether it opens, as its view opens its rows, with the caret in its title, rather than take its name in place */
	isOpened: boolean;
}

// Where a row is added in the view `shown`, in `group` and the sub-group `sub` inside it
function placeIn(shown: TShownView, group: RowGroup | null, sub: RowGroup | null): TNewRowPlace {
	const { view, query } = shown;
	const { groupBy, subGroupBy } = view;
	return {
		view,
		query,
		group:
			group == null || groupBy == null ? null : { property: groupBy.property, value: group.value },
		subGroup:
			sub == null || subGroupBy == null
				? null
				: { property: subGroupBy.property, value: sub.value },
		thisPath: query.this
	};
}

// The query for the row at `path` alone, whatever the view's filters and search
function rowQuery(query: RowQuery, path: string): RowQuery {
	return { folder: query.folder, path, this: query.this, today: query.today, limit: 1 };
}
