import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { commands, type Version } from '@/environment';
import { cn, relativeTime, useNow } from '@/lib';
import { reviewPlace, useWorkspace, type TReviewTarget } from '../workspace';
import { ActorMark } from './ActorMark';
import { authorWords, versionAuthors, versionByline, type TAuthor } from './authors';
import { reviewItems } from './review-items';
import { onTreeKeyDown } from './tree-keys';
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
		return <p className="text-muted-foreground-2 px-2 py-3 text-sm">No versions yet</p>;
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
					// eslint-disable-next-line design/no-raw-px -- the timeline runs through the middle of the 28px marks
					className="bg-border-2 pointer-events-none absolute top-3.5 bottom-3.5 left-[13.5px] w-px"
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
								workspace.openReview(row.target);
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
					className="text-muted-foreground-2 hover:text-foreground text-2xs flex h-7 w-fit items-center px-2 font-medium transition-colors duration-100"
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
	const label =
		version != null
			? version.message
			: `Not in a version yet${waitingSince != null ? ` · ${relativeTime(waitingSince, now)}` : ''}`;
	const title =
		version != null
			? `${version.message}\n${versionByline(version, user)} · ${new Date(
					version.time * 1000
				).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`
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
					'focus-visible:outline-ring-inset flex h-7 w-full min-w-0 items-center gap-2 rounded pr-2 pl-1 text-left text-sm transition-colors duration-100 outline-none',
					isSelected
						? 'bg-secondary text-foreground'
						: 'text-muted-foreground-1 hover:bg-secondary hover:text-foreground'
				)}
			>
				<span className="flex w-5 shrink-0 items-center justify-center">
					{row.author != null ? (
						// The line runs behind the marks, so each covers it
						<span className={cn('bg-panel relative rounded', version == null && 'opacity-60')}>
							<ActorMark author={row.author} size="panel" hasTooltip={false} />
						</span>
					) : null}
				</span>
				<span className="min-w-0 flex-1 truncate">{label}</span>
				{version != null ? (
					<span className="text-muted-foreground-3 shrink-0 text-xs tabular-nums">
						{shortAge(version.time * 1000, now)}
					</span>
				) : null}
			</button>
		</div>
	);
};

const Skeleton: React.FC = () => (
	<div aria-hidden className="flex flex-col gap-3 px-2 py-2">
		{[62, 44].map((width) => (
			<span key={width} style={{ width: `${width}%` }} className="bg-secondary h-2 rounded" />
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

function versionTarget(version: Version, path: string): TReviewTarget {
	return { kind: 'version', id: version.id, path, message: version.message };
}

/** "now", "5m", "2h", "3d", "17 Oct", and with the year before this one */
function shortAge(ms: number, now: number): string {
	const minutes = Math.round((now - ms) / 60_000);
	if (minutes < 1) {
		return 'now';
	}
	if (minutes < 60) {
		return `${minutes}m`;
	}
	const hours = Math.round(minutes / 60);
	if (hours < 24) {
		return `${hours}h`;
	}
	const days = Math.round(hours / 24);
	if (days < 7) {
		return `${days}d`;
	}
	const date = new Date(ms);
	return date.toLocaleDateString('en-GB', {
		day: 'numeric',
		month: 'short',
		year: date.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric'
	});
}
