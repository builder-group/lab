import { useFeatureState } from 'feature-react/state';
import { ChevronRight } from 'lucide-react';
import React from 'react';
import { EmptyState } from '@/components';
import type { Version } from '@/environment';
import { cn, useNow } from '@/lib';
import { isSameReview, useWorkspace, type TReviewTarget } from '../workspace';
import { AuthorAvatar } from './AuthorAvatar';
import { authorTint, versionByline } from './authors';
import { historyDays, versionWho, type THistoryDay, type THistoryRow } from './history-days';
import { openReviewFrom } from './review-actions';
import { FileLine, VersionFileList } from './StatusLetter';
import { onTreeKeyDown } from './tree-keys';
import { useIsSlow, type THistory } from './use-history';
import { useVersion } from './use-review-data';

/**
 * The workspace's versions, newest first, under a header per day like Tolaria's history, without a graph's line. A
 * version shows its message, who made it, when and how many files it added, edited and deleted, and opens in place
 * into its files, each opening its change in that version. Older versions load as the list nears its end.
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

/** Versions saved one after another by one person, folded into one row that opens into them */
const RunRow: React.FC<{ versions: Version[]; by: string }> = (props) => {
	const { versions, by } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const newest = versions[0];
	const oldest = versions.at(-1);
	const label = `${versions.length} versions by ${by}`;
	return (
		<div role="listitem" aria-label={label}>
			<button
				type="button"
				data-tree-row
				data-level={0}
				aria-expanded={isOpen}
				onClick={() => setIsOpen(!isOpen)}
				className={cn(ROW, VERSION_ROW, 'group/version')}
			>
				<span className="flex min-w-0 items-center gap-1.5">
					<span className="text-muted-foreground-1 min-w-0 flex-1 truncate text-sm">{label}</span>
					<Chevron isOpen={isOpen} />
				</span>
				<span className="text-muted-foreground-2 flex min-w-0 items-center gap-1.5 text-xs">
					<span
						aria-hidden
						className="person-tint size-1.5 shrink-0 rounded-full bg-(--suggestion)"
					/>
					{oldest != null && newest != null ? (
						<span className="text-muted-foreground-3 tabular-nums">
							{clock(oldest.time)} – {clock(newest.time)}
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
 * A version as two lines: its message, the branch on the newest off the main one and a chevron on hover; then
 * who made it with their dot or the agent's avatar, the time and its file counts. It opens in place into its files.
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
	return (
		<div role="listitem" aria-label={version.message}>
			<button
				type="button"
				data-tree-row
				data-level={level}
				aria-expanded={isOpen}
				title={`${version.message}\n${versionByline(version, user)} · ${when}`}
				onClick={() => setIsOpen(!isOpen)}
				style={{ paddingLeft: 8 + level * NEST }}
				className={cn(ROW, VERSION_ROW, 'group/version')}
			>
				<span className="flex min-w-0 items-center gap-1.5">
					<span className="text-foreground min-w-0 flex-1 truncate text-sm">{version.message}</span>
					{branch != null ? (
						<span className="bg-secondary text-muted-foreground-1 border-border-2 shrink-0 rounded border-[0.5px] px-1.5 text-[11px] leading-4">
							{branch}
						</span>
					) : null}
					<Chevron isOpen={isOpen} />
				</span>
				<span className="text-muted-foreground-2 flex min-w-0 items-center gap-1.5 text-xs">
					<WhoMark version={version} />
					<span className="min-w-0 truncate">{versionWho(version, user)}</span>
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

/** The agent's avatar for a version of its writes, else a dot in the colour of who saved it */
const WhoMark: React.FC<{ version: Version }> = (props) => {
	const { version } = props;
	const agent = version.agents[0];
	if (agent != null) {
		return <AuthorAvatar author={{ kind: 'agent', name: agent }} hasTooltip={false} />;
	}
	const tint = authorTint({ kind: 'person', name: version.author });
	return (
		<span
			aria-hidden
			style={tint.style}
			className={cn('size-1.5 shrink-0 rounded-full bg-(--suggestion)', tint.className)}
		/>
	);
};

/** "+2 ~1 −1": files added, edited and deleted, in the status letters' colours, leaving out none */
const FileCounts: React.FC<{ version: Version }> = (props) => {
	const { version } = props;
	const { added, modified, deleted } = version;
	const words = [
		added > 0 ? `${added} added` : null,
		modified > 0 ? `${modified} edited` : null,
		deleted > 0 ? `${deleted} deleted` : null
	].filter((word) => word != null);
	if (!words.length) {
		return null;
	}
	return (
		<span
			aria-label={words.join(', ')}
			className="ml-auto flex shrink-0 items-center gap-1 font-mono text-[11px] tabular-nums"
		>
			{added > 0 ? <span className="text-diff-add">+{added}</span> : null}
			{modified > 0 ? <span className="text-attention">~{modified}</span> : null}
			{deleted > 0 ? <span className="text-diff-del">−{deleted}</span> : null}
		</span>
	);
};

const Chevron: React.FC<{ isOpen: boolean }> = (props) => {
	const { isOpen } = props;
	return (
		<ChevronRight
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
							onClick={(e) => openReviewFrom(workspace, target, e)}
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
