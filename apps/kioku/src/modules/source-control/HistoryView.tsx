import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { ChevronRightIcon, EmptyState } from '@/components';
import type { Version } from '@/environment';
import { cn, useNow } from '@/lib';
import { isSameReview, useWorkspace, type TReviewTarget } from '../workspace';
import { ActorMark } from './ActorMark';
import { versionActivity, versionAuthors, versionByline, type TAuthor } from './authors';
import { FileLine, VersionFileList } from './FileLine';
import { historyDays, runTimes, type THistoryDay, type THistoryRow } from './history-days';
import { onTreeKeyDown } from './tree-keys';
import { useIsSlow, type THistory } from './use-history';
import { useVersion } from './use-review-data';

/**
 * The workspace's versions, newest first, under a header per day like Tolaria's history, without a graph's line. A
 * version shows its message, who made it, when and how many pages or files it holds, and opens in place into its
 * files, each opening its change in that version. Older versions load as the list nears its end.
 */
export const HistoryView: React.FC<{ history: THistory }> = (props) => {
	const { history } = props;
	const { versions, hasMore, loadMore } = history;
	const workspace = useWorkspace();
	const sync = useFeatureState(workspace.versions.$sync);
	// Named only off the main branch, like the sidebar's foot
	const branch = sync.isDefaultBranch ? null : sync.branch;
	const now = useNow(60_000);
	const days = React.useMemo(
		() => (versions == null ? [] : historyDays(versions, workspace.info.user, now)),
		[versions, workspace, now]
	);
	const scrollRef = React.useRef<HTMLDivElement>(null);
	const isSlow = useIsSlow(versions == null);

	if (versions == null) {
		return isSlow ? <Skeleton /> : null;
	}
	if (!versions.length) {
		return (
			<EmptyState variant="list" title="No versions yet. Save one with ⌘S." className="px-4" />
		);
	}
	return (
		<div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
			<div role="list" aria-label="Versions" className="flex flex-col" onKeyDown={onTreeKeyDown}>
				{days.map((day) => (
					<Day key={day.key} day={day} branch={branch} />
				))}
			</div>
			{hasMore ? (
				// Mounted anew for each page, so it asks again while it is still in view
				<LoadMore key={versions.length} scrollRef={scrollRef} onVisible={loadMore} />
			) : null}
		</div>
	);
};

/**
 * A day: its header, which sticks while the day scrolls, then its versions, the first `DAY_ROWS` until asked. As
 * Capy groups a list, the header is a light band and a gap ends the day before the next, with no rules between.
 */
const Day: React.FC<{ day: THistoryDay; branch: string | null }> = (props) => {
	const { day, branch } = props;
	const [isShowingAll, setIsShowingAll] = React.useState(false);
	const rows = isShowingAll ? day.rows : day.rows.slice(0, DAY_ROWS);
	const hidden = day.rows
		.slice(rows.length)
		.reduce((n, row) => n + (row.kind === 'run' ? row.versions.length : 1), 0);
	const count = `${day.count} ${day.count === 1 ? 'version' : 'versions'}`;
	return (
		<section
			role="listitem"
			aria-label={`${day.label} · ${count}`}
			className="flex flex-col not-first:mt-3"
		>
			{/* The sidebar's colour behind the band, so rows scrolling under it don't show through */}
			<div aria-hidden className="bg-chrome sticky top-0 z-10 pb-0.5 select-none">
				<div className="bg-section text-muted-foreground-1 flex h-7 items-center rounded px-2 text-xs font-medium">
					{day.label}
					<span className="text-muted-foreground-3 font-normal">&nbsp;· {count}</span>
				</div>
			</div>
			<div role="list" aria-label={day.label} className="flex flex-col">
				{rows.map((row) => (
					<HistoryRow
						key={rowKey(row)}
						row={row}
						branch={row.kind === 'version' && row.isNewest ? branch : null}
					/>
				))}
			</div>
			{hidden > 0 ? (
				<button
					type="button"
					data-tree-row
					data-level={0}
					onClick={() => setIsShowingAll(true)}
					className={cn(ROW, 'text-muted-foreground-2 hover:text-foreground h-7 text-xs')}
				>
					Show {hidden} more
				</button>
			) : null}
		</section>
	);
};

/** Versions of a day shown before "Show N more" */
const DAY_ROWS = 20;

// A run by its oldest version, so it stays open while new versions join it at the top
function rowKey(row: THistoryRow): string {
	return row.kind === 'run' ? `run:${row.versions.at(-1)?.id ?? ''}` : row.version.id;
}

const HistoryRow: React.FC<{ row: THistoryRow; branch: string | null }> = (props) => {
	const { row, branch } = props;
	if (row.kind === 'version') {
		return <VersionRow version={row.version} branch={branch} level={0} />;
	}
	return <RunRow versions={row.versions} by={row.by} />;
};

// A version's lines start under the text after its mark: the 16px mark and the 6px gap
// eslint-disable-next-line design/no-raw-px -- the 16px mark and its 6px gap, above
const UNDER_MARK = 'pl-[22px]';

/** Versions saved one after another by one person, folded into one row that opens into them */
const RunRow: React.FC<{ versions: Version[]; by: string }> = (props) => {
	const { versions, by } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const workspace = useWorkspace();
	const times = runTimes(versions);
	const label = `${versions.length} versions by ${by}`;
	const saver = versions[0]?.author ?? by;
	const author: TAuthor =
		saver === workspace.info.user ? { kind: 'you', name: saver } : { kind: 'person', name: saver };
	return (
		<div role="listitem" aria-label={label} className="list-row">
			<button
				type="button"
				data-tree-row
				data-level={0}
				aria-expanded={isOpen}
				onClick={() => setIsOpen(!isOpen)}
				className={cn(ROW, VERSION_ROW, 'group/version')}
			>
				<span className="flex min-w-0 items-center gap-1.5">
					<ActorMark author={author} />
					<span className="text-muted-foreground-1 label-fade flex-1 text-sm">{label}</span>
					<Chevron isOpen={isOpen} />
				</span>
				<span
					className={cn(
						'text-muted-foreground-2 flex min-w-0 items-center gap-1.5 text-xs',
						UNDER_MARK
					)}
				>
					{times != null ? (
						<span className="text-muted-foreground-3 tabular-nums">
							{clock(times.from)} – {clock(times.to)}
						</span>
					) : null}
				</span>
			</button>
			{isOpen ? (
				<div role="list" aria-label={label}>
					{versions.map((version) => (
						<VersionRow key={version.id} version={version} branch={null} level={1} />
					))}
				</div>
			) : null}
		</div>
	);
};

/**
 * A version as two lines, as Capy's activity rows read: who made it, with their mark, and what they did, "Claude Code
 * edited LifeOS", the branch on the newest off the main one and a chevron on hover; then the time and how many pages
 * it holds. A version named by hand or by an agent's summary keeps its name on the first line, and the second says
 * who. It opens in place into its files.
 */
const VersionRow: React.FC<TVersionRowProps> = (props) => {
	const { version, branch, level } = props;
	const workspace = useWorkspace();
	const [isOpen, setIsOpen] = React.useState(false);
	const user = workspace.info.user;
	const when = new Date(version.time * 1000).toLocaleString('en-GB', {
		dateStyle: 'medium',
		timeStyle: 'short'
	});
	const lead = versionAuthors(version, user)[0];
	const { who, did } = versionActivity(version, user);
	return (
		<div role="listitem" aria-label={version.message} className="list-row">
			<button
				type="button"
				data-tree-row
				data-level={level}
				aria-expanded={isOpen}
				aria-label={`${version.message}, ${who}, ${clock(version.time)}`}
				title={`${version.message}\n${versionByline(version, user)} · ${when}`}
				onClick={() => setIsOpen(!isOpen)}
				style={{ paddingLeft: 8 + level * NEST }}
				className={cn(ROW, VERSION_ROW, 'group/version')}
			>
				<span className="flex min-w-0 items-center gap-1.5">
					{lead != null ? <ActorMark author={lead} hasTooltip={false} /> : null}
					<span className="text-foreground label-fade flex-1 text-sm">
						{did != null ? (
							<>
								<span className="font-medium">{who}</span> {did}
							</>
						) : (
							version.message
						)}
					</span>
					{branch != null ? (
						<span className="bg-secondary text-muted-foreground-1 border-border-2 text-2xs shrink-0 rounded border-[0.5px] px-1.5 leading-4">
							{branch}
						</span>
					) : null}
					<Chevron isOpen={isOpen} />
				</span>
				<span
					className={cn(
						'text-muted-foreground-2 flex min-w-0 items-center gap-1.5 text-xs',
						UNDER_MARK
					)}
				>
					{did == null ? <span className="min-w-0 truncate">{who}</span> : null}
					<span className="text-muted-foreground-3 shrink-0 tabular-nums">
						{clock(version.time)}
					</span>
					<FileCounts version={version} />
				</span>
			</button>
			{isOpen ? <VersionFiles version={version} level={level + 1} /> : null}
		</div>
	);
};

interface TVersionRowProps {
	version: Version;
	/** Shown on the newest version while it isn't the main branch */
	branch: string | null;
	level: number;
}

/**
 * How many pages a version holds, "1 page" or "7,539 pages", counting pages and databases and not the images
 * beside them, so every version counts in one unit. A version of only settings or images shows none.
 */
const FileCounts: React.FC<{ version: Version }> = (props) => {
	const { version } = props;
	const count = version.pageCount;
	if (count === 0) {
		return null;
	}
	return (
		<span className="text-muted-foreground-2 text-2xs ml-auto shrink-0 tabular-nums">
			{`${count.toLocaleString('en-GB')} ${count === 1 ? 'page' : 'pages'}`}
		</span>
	);
};

const Chevron: React.FC<{ isOpen: boolean }> = (props) => {
	const { isOpen } = props;
	return (
		<ChevronRightIcon
			aria-hidden
			className={cn(
				'text-icon-muted size-(--icon-sm) shrink-0 transition-[rotate,opacity] duration-100',
				isOpen
					? 'rotate-90 opacity-100'
					: 'opacity-0 group-hover/version:opacity-100 group-focus-visible/version:opacity-100'
			)}
		/>
	);
};

/**
 * A version's files under it, as Changes draws them, each opening its change in that version. A version listed
 * with only its first files reads the rest once it opens.
 */
const VersionFiles: React.FC<{ version: Version; level: number }> = (props) => {
	const { version, level } = props;
	const workspace = useWorkspace();
	const openReview = useFeatureState(workspace.$openReview);
	const isPartial = version.fileCount > version.files.length;
	const whole = useVersion(isPartial ? version.id : null, null);
	const files = whole?.files ?? version.files;
	const indent = FILES_INDENT + (level - 1) * NEST;
	return (
		<div role="group" aria-label={`Files in ${version.message}`} className="flex flex-col">
			<VersionFileList
				files={files}
				total={version.fileCount}
				level={level}
				indent={indent}
				renderFile={(file) => {
					const target = versionTarget(version, file.path);
					return (
						<FileLine
							key={file.path}
							path={file.path}
							status={file.from != null ? 'renamed' : file.state}
							isActive={isSameReview(openReview, target)}
							indent={indent}
							level={level}
							onClick={() => workspace.openReview(target)}
						/>
					);
				}}
			/>
		</div>
	);
};

// A version's files start 20px further in than it, and a run's versions 12px
const FILES_INDENT = 20;
const NEST = 12;

/** Skeleton rows for a first load that takes longer than a moment */
const Skeleton: React.FC = () => (
	<div aria-hidden className="flex flex-col gap-3 px-4 py-3">
		{[62, 44, 78].map((width) => (
			<span key={width} style={{ width: `${width}%` }} className="bg-secondary h-2 rounded" />
		))}
	</div>
);

/** Skeleton rows at the list's end that load the next page once they come within reach of the view */
const LoadMore: React.FC<TLoadMoreProps> = (props) => {
	const { scrollRef, onVisible } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	React.useEffect(() => {
		const element = ref.current;
		if (element == null) {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					onVisible();
				}
			},
			{ root: scrollRef.current, rootMargin: '0px 0px 240px 0px' }
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, [scrollRef, onVisible]);
	return (
		<div ref={ref} aria-hidden className="flex flex-col gap-3 px-2 py-3">
			{[54, 38].map((width) => (
				<span key={width} style={{ width: `${width}%` }} className="bg-secondary h-2 rounded" />
			))}
		</div>
	);
};

interface TLoadMoreProps {
	scrollRef: React.RefObject<HTMLDivElement | null>;
	onVisible: () => void;
}

const ROW =
	'hover:bg-secondary focus-visible:outline-ring-inset flex w-full min-w-0 shrink-0 items-center rounded px-2 text-left transition-colors duration-100 outline-none';

const VERSION_ROW = 'min-h-11 flex-col items-stretch justify-center gap-0.5 py-1.5';

/** "14:02" */
function clock(seconds: number): string {
	return new Date(seconds * 1000).toLocaleTimeString('en-GB', {
		hour: '2-digit',
		minute: '2-digit'
	});
}

function versionTarget(version: Version, path: string | null): TReviewTarget {
	return { kind: 'version', id: version.id, path, message: version.message };
}
