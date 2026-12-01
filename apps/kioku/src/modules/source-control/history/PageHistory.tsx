import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { commands, type Version } from '@/environment';
import { useNow } from '@/hooks';
import { cn, fullTime, relativeTime, shortAge } from '@/lib';
import { reviewPlace, useWorkspace, type TReviewTarget } from '../../workspace';
import { ActorMark } from '../ActorMark';
import { authorWords, versionAuthors, versionByline, type TAuthor } from '../authors';
import { reviewItems } from '../review-items';
import { onTreeKeyDown } from '../tree-keys';
import { useIsSlow } from './use-history';

/**
 * One page's history for its panel: a compact list on a thin line, newest first, each version with the mark of who
 * made it. An edit not in a version yet comes first, its mark faded. With `onShow` a row shows its version in place
 * of the page, and the newest row, the page as it is, shows the page again. Without it a row opens its review in the
 * Versions tab, the version against the one before, and stays selected while that review is open. The newest `FIRST_VERSIONS` show until "Show all". `focus` counts requests to show the newest row, such as from
 * "Edited …" in the top bar.
 */
export const PageHistory: React.FC<TPageHistoryProps> = (props) => {
	const { path, waitingSince, focus, shown, onShow } = props;
	const workspace = useWorkspace();
	const user = workspace.info.user;
	const { versions, hasMore, showAll } = usePageVersions(path);
	const waiting = useCompute(
		workspace.versions.$changes,
		(changes) => reviewItems(changes, user).find((item) => item.path === path) ?? null,
		[path, user]
	);
	const openPlaces = useCompute(workspace.tabs.$tabs, (tabs) =>
		tabs.list.flatMap((tab) => (tab.path != null ? [tab.path] : [])).join('\n')
	);
	// The row clicked last, for the request it was clicked after
	const [clicked, setClicked] = React.useState<{ key: string; focus: number } | null>(null);
	const listRef = React.useRef<HTMLDivElement>(null);
	const now = useNow(60_000);
	const isSlow = useIsSlow(versions == null);

	const rows: TRow[] = [
		...(waiting != null
			? [{ key: 'waiting', target: waiting.target, version: null, author: waiting.authors[0] }]
			: []),
		...(versions ?? []).map((version) => ({
			key: version.id,
			target: versionTarget(version, path),
			version,
			author: versionAuthors(version, user)[0]
		}))
	];
	const newest = rows[0]?.key ?? null;
	// A request to show the history selects the newest row, until another is clicked
	const selected = clicked?.focus === focus ? clicked.key : focus > 0 ? newest : null;

	// …and brings it into view with the keys on it, once the rows are there
	React.useEffect(() => {
		if (focus === 0 || newest == null) {
			return;
		}
		const row = listRef.current?.querySelector<HTMLElement>('[data-tree-row]');
		row?.focus({ preventScroll: true });
		row?.scrollIntoView({ block: 'nearest' });
		// Only a new request moves the keys, not a version arriving meanwhile
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [focus, newest == null]);

	if (versions == null && waiting == null) {
		return isSlow ? <Skeleton /> : null;
	}
	if (!rows.length) {
		return <p className="text-subtle px-2 py-3 text-sm">No versions yet</p>;
	}
	const isOpen = (target: TReviewTarget): boolean =>
		openPlaces.split('\n').includes(reviewPlace(target));
	return (
		<>
			<div
				ref={listRef}
				role="list"
				aria-label="Page history"
				onKeyDown={onTreeKeyDown}
				className="relative flex flex-col"
			>
				{/* The line the dots sit on, from the first dot to the last */}
				<span
					aria-hidden
					className={cn(
						// eslint-disable-next-line design/no-raw-px -- the timeline runs through the middle of the 28px marks
						'bg-base-content/13 pointer-events-none absolute left-[13.5px] w-px',
						// From the middle of the first row to the last's: a version's row is 40px, the edit's 28px
						rows[0]?.version != null ? 'top-5' : 'top-3.5',
						rows.at(-1)?.version != null ? 'bottom-5' : 'bottom-3.5'
					)}
				/>
				{rows.map((row) => (
					<HistoryRow
						key={row.key}
						row={row}
						user={user}
						now={now}
						waitingSince={waitingSince}
						isSelected={
							onShow != null && shown != null
								? row.key === shown
								: selected === row.key || isOpen(row.target)
						}
						onOpen={() => {
							setClicked({ key: row.key, focus });
							if (onShow == null) {
								workspace.tabs.openReview(row.target);
							} else {
								// The newest row is the page as it is, which the page itself shows
								onShow(row.key === newest || row.version == null ? null : row.version.id);
							}
						}}
					/>
				))}
			</div>
			{hasMore ? (
				<button
					type="button"
					onClick={showAll}
					className="text-subtle hover:text-base-content text-2xs flex h-7 w-fit items-center px-2 font-medium transition-colors duration-100"
				>
					Show all
				</button>
			) : null}
		</>
	);
};

interface TPageHistoryProps {
	path: string;
	/** When the edit not in a version yet was made, for its row */
	waitingSince: number | null;
	/** Bumped to select the newest row and show it */
	focus: number;
	/** The version shown in place of the page, by id, see `PageVersionInPlace` */
	shown?: string | null;
	/** Shows a version in place of the page, or the page again for `null`; without it a row opens in Versions */
	onShow?: (id: string | null) => void;
}

interface TRow {
	key: string;
	target: TReviewTarget;
	/** `null` for the edit not in a version yet */
	version: Version | null;
	/** Who made it, the first of its authors */
	author: TAuthor | undefined;
}

const HistoryRow: React.FC<{
	row: TRow;
	user: string;
	now: number;
	waitingSince: number | null;
	isSelected: boolean;
	onOpen: (e: React.MouseEvent) => void;
}> = (props) => {
	const { row, user, now, waitingSince, isSelected, onOpen } = props;
	const { version } = row;
	// What the version did to this page, so a person finds their change, over the version's own name, which tells
	// what else it held
	const change = version != null ? pageChange(version) : null;
	const label =
		version != null
			? `${change} · ${version.message}`
			: `Not in a version yet${waitingSince != null ? ` · ${relativeTime(waitingSince, now)}` : ''}`;
	const title =
		version != null
			? `${change}\n${version.message}\n${versionByline(version, user)} · ${fullTime(version.time * 1000)}`
			: label;
	return (
		<div role="listitem" aria-label={label} className="list-row">
			<button
				type="button"
				data-tree-row
				data-level={0}
				aria-current={isSelected ? 'true' : undefined}
				aria-label={row.author != null ? `${label}, ${authorWords(row.author)}` : label}
				title={title}
				onClick={onOpen}
				className={cn(
					'focus-visible:outline-ring-inset flex w-full min-w-0 items-center gap-2 rounded pr-2 pl-1 text-left text-sm transition-colors duration-100 outline-none',
					version != null ? 'h-10' : 'h-7',
					isSelected
						? 'bg-base-content/7 text-base-content'
						: 'text-muted hover:bg-base-content/7 hover:text-base-content'
				)}
			>
				<span className="flex w-5 shrink-0 items-center justify-center">
					{row.author != null ? (
						// The line runs behind the marks, so each covers it
						<span className={cn('bg-base-200 relative rounded', version == null && 'opacity-60')}>
							<ActorMark author={row.author} size="panel" hasTooltip={false} />
						</span>
					) : null}
				</span>
				{version != null ? (
					<>
						<span className="flex min-w-0 flex-1 flex-col">
							<span className="truncate">{change}</span>
							<span className="text-subtle truncate text-xs">{version.message}</span>
						</span>
						<span className="text-faint shrink-0 self-start pt-1 text-xs tabular-nums">
							{shortAge(version.time * 1000, now)}
						</span>
					</>
				) : (
					<span className="min-w-0 flex-1 truncate">{label}</span>
				)}
			</button>
		</div>
	);
};

const Skeleton: React.FC = () => (
	<div aria-hidden className="flex flex-col gap-3 px-2 py-2">
		{[62, 44].map((width) => (
			<span key={width} style={{ width: `${width}%` }} className="bg-base-content/7 h-2 rounded" />
		))}
	</div>
);

/** Versions shown before "Show all" */
const FIRST_VERSIONS = 10;
/** Versions read per call once all are asked for */
const ALL_PAGE = 200;

/**
 * A page's versions followed through its renames, the newest `FIRST_VERSIONS` and after `showAll` every one. They
 * load again, as many as were shown, whenever a version may have been made.
 */
function usePageVersions(path: string): {
	versions: Version[] | null;
	hasMore: boolean;
	showAll: () => void;
} {
	const workspace = useWorkspace();
	const history = useFeatureState(workspace.versions.$history);
	const changeCount = useCompute(workspace.versions.$changes, (changes) => changes.length);
	const [isAll, setIsAll] = React.useState(false);
	const [loaded, setLoaded] = React.useState<{
		path: string;
		versions: Version[];
		hasMore: boolean;
	} | null>(null);

	React.useEffect(() => {
		let isCurrent = true;
		void (async () => {
			const limit = isAll ? ALL_PAGE : FIRST_VERSIONS;
			let versions = await commands.versions(workspace.root, path, null, limit);
			let hasMore = versions.length === limit;
			// Every version once asked for, a page at a time
			while (isAll && hasMore && isCurrent) {
				const older = await commands.versions(
					workspace.root,
					path,
					versions.at(-1)?.id ?? null,
					ALL_PAGE
				);
				versions = [...versions, ...older];
				hasMore = older.length === ALL_PAGE;
			}
			if (isCurrent) {
				setLoaded({ path, versions, hasMore });
			}
		})().catch((error: unknown) => console.error(error));
		return () => {
			isCurrent = false;
		};
	}, [workspace, path, isAll, history, changeCount]);

	const current = loaded?.path === path ? loaded : null;
	return {
		versions: current?.versions ?? null,
		hasMore: current?.hasMore ?? false,
		showAll: () => setIsAll(true)
	};
}

/**
 * What a version of a page's history did to the page: its history lists the page alone, by the path it had then, so
 * its one file says whether the version made it, edited, renamed, moved or deleted it
 */
export function pageChange(version: Version): string {
	const file = version.files[0];
	if (file == null) {
		return 'Edited';
	}
	if (file.state === 'added') {
		return 'Created';
	}
	if (file.state === 'deleted') {
		return 'Deleted';
	}
	if (file.from != null) {
		const folder = (path: string): string => path.split('/').slice(0, -1).join('/');
		return folder(file.from) === folder(file.path) ? 'Renamed' : 'Moved';
	}
	return 'Edited';
}

function versionTarget(version: Version, path: string): TReviewTarget {
	return { kind: 'version', id: version.id, path, message: version.message };
}
