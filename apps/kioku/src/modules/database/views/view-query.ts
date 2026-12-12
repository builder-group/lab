import React from 'react';
import { commands, type RowQuery, type ViewRequest, type ViewSource } from '@/environment';
import { errorMessage, isoDay } from '@/lib';
import { useWorkspace, type WorkspaceCx } from '../../workspace';
import type { TDatabaseSchema, TView, TViewType } from '../database';
import { recall, remember } from '../last-shown';

/**
 * What a view shows, as Rust works it out (`view_queries`, `database/view_query.rs`): the view as its layout shows
 * it, such as with a board's grouping filled in, the properties it shows, and its rows' query, with conditions waiting
 * for a value and removed properties left out. The window holds none of these rules; it sets the query's limit and
 * offset for the rows it fetches.
 */
export interface TShownView {
	view: TView;
	/** The properties it shows, in order */
	columns: string[];
	/** Its rows' query, from the first row and without a limit */
	query: RowQuery;
}

/** A request for what `source` shows of the database at `folder`, on the page `thisPath`, with `search` typed */
export function viewRequest(
	folder: string,
	schema: TDatabaseSchema | null,
	source: ViewSource,
	thisPath: string | null = null,
	search = ''
): ViewRequest {
	const property = (p: { name: string; type: TDatabaseSchema['properties'][number]['type'] }) => ({
		name: p.name,
		type: p.type
	});
	return {
		folder,
		database: {
			properties: schema?.properties.map(property) ?? [],
			reverse: schema?.reverse.map(property) ?? [],
			views: schema?.views ?? []
		},
		source,
		this: thisPath,
		today: isoDay(new Date()),
		search: search.trim() === '' ? null : search
	};
}

/**
 * `view` in the layout `type`, with what that layout fills in as Rust works it out, such as a board's grouping, which
 * a view switched to it gets written, as Notion's new board gets its group
 */
export async function inLayout(
	folder: string,
	schema: TDatabaseSchema,
	view: TView,
	type: TViewType
): Promise<TView> {
	const next: TView = { ...view, type: type === 'table' ? undefined : type };
	const [shown, before] = await shownViews([
		viewRequest(folder, schema, { kind: 'shown', view: next }),
		viewRequest(folder, schema, { kind: 'shown', view })
	]);
	const groupBy = shown?.view.groupBy;
	if (next.groupBy == null) {
		return groupBy != null ? { ...next, groupBy } : next;
	}
	// A grouping that leaves hiding empty groups to its layout keeps what it did in the old one, as Notion's view keeps
	// its setting
	const hideEmpty = next.groupBy.hideEmpty ?? before?.view.groupBy?.hideEmpty;
	return { ...next, groupBy: { ...next.groupBy, hideEmpty } };
}

/** What each request shows, asked in one call */
export async function shownViews(requests: readonly ViewRequest[]): Promise<TShownView[]> {
	return (await commands.viewQueries([...requests])) as TShownView[];
}

/**
 * What each request shows, asked once per change of the requests, `null` until the first answer, and why the last ask
 * failed. While the next answer is on its way the last one stays, so a view's change keeps it on screen until Rust
 * answers.
 */
export function useShownViews(requests: readonly ViewRequest[] | null): TShownViews {
	const workspace = useWorkspace();
	const { paths } = workspace;
	const key = requests == null ? null : JSON.stringify(requests);
	// The databases the answer is of, which another database's view never shows
	const folders = requests?.map((r) => r.folder).join('\n') ?? null;
	// The answer to the same requests the last time, so a view shown again shows its rows at once, asked again behind
	const [answer, setAnswer] = React.useState<TKnownViews | null>(() =>
		key == null ? null : recall(workspace, viewsKey(key))
	);
	const [failed, setFailed] = React.useState<{ key: string; error: string } | null>(null);
	// An answer of databases renamed or moved here since stands for them where they are now, until the answer there
	const moved = React.useMemo(() => {
		if (answer == null || folders == null || answer.folders === folders) {
			return null;
		}
		const now = answer.shown.map((s) => ({
			...s,
			query: { ...s.query, folder: paths.latestPathBelow(s.query.folder) }
		}));
		return now.map((s) => s.query.folder).join('\n') === folders ? now : null;
	}, [answer, folders, paths]);
	React.useEffect(() => {
		if (key == null) {
			return;
		}
		let isCurrent = true;
		const asked = JSON.parse(key) as ViewRequest[];
		void shownViews(asked)
			.then((shown) => {
				const next = rememberShownViews(workspace, asked, shown);
				if (isCurrent) {
					setAnswer(next);
				}
			})
			.catch((error: unknown) => {
				console.error(error);
				if (isCurrent) {
					setFailed({ key, error: errorMessage(error) });
				}
			});
		return () => {
			isCurrent = false;
		};
	}, [workspace, key]);
	return {
		shown: answer != null && answer.folders === folders ? answer.shown : moved,
		error: failed != null && failed.key === key ? failed.error : null
	};
}

interface TShownViews {
	shown: TShownView[] | null;
	/** Why asking failed, for the requests asked last */
	error: string | null;
}

/**
 * Keeps `shown` as what `requests` showed last, which `useShownViews` shows at once for the same requests, such as a
 * view read ahead of its database showing
 */
export function rememberShownViews(
	workspace: WorkspaceCx,
	requests: readonly ViewRequest[],
	shown: TShownView[]
): TKnownViews {
	const known = { folders: requests.map((r) => r.folder).join('\n'), shown };
	remember(workspace, viewsKey(JSON.stringify(requests)), known);
	return known;
}

/** Whether `requests` showed before, so a view of them shows at once */
export function isShownViewKnown(
	workspace: WorkspaceCx,
	requests: readonly ViewRequest[]
): boolean {
	return recall(workspace, viewsKey(JSON.stringify(requests))) != null;
}

// What requests showed, with the databases they are of, which another database's view never shows
interface TKnownViews {
	folders: string;
	shown: TShownView[];
}

function viewsKey(requests: string): string {
	return `views:${requests}`;
}

/** What one request shows, and why asking failed, see `useShownViews` */
export function useShownView(request: ViewRequest | null): {
	shown: TShownView | null;
	error: string | null;
} {
	const requests = React.useMemo(() => (request == null ? null : [request]), [request]);
	const { shown, error } = useShownViews(requests);
	return { shown: shown?.[0] ?? null, error };
}
