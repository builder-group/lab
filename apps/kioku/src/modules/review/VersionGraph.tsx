import { useFeatureState } from 'feature-react/state';
import { ChevronRight } from 'lucide-react';
import React from 'react';
import { host, type TVersion } from '@/environment';
import { cn, relativeTime } from '@/lib';
import { isSameReview, useWorkspace, type TReviewTarget, type WorkspaceCx } from '../workspace';
import { authorTint } from './authors';
import { openReviewFrom } from './review-actions';
import { reviewGroups } from './review-items';
import { FileLine } from './StatusLetter';
import { useVersions } from './use-review-data';
import { graphRows, versionWho, type TGraphRow } from './version-graph';

/**
 * Versions like VS Code's source control graph: one quiet row each, a dot on one line, the message and who, and the
 * branch at the tip. Runs of small versions by one person fold into one row. Of the whole workspace a version opens
 * in place into its files, each opening its change in that version; of one page, `path`, a version opens directly.
 */
export const VersionGraph: React.FC<{ path: string | null }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const [isOpen, setIsOpen] = React.useState(true);
	const versions = useVersions(isOpen ? path : undefined);
	const branch = useFeatureState(workspace.versions.$sync).branch;
	const rows = React.useMemo(
		() => (versions == null ? [] : graphRows(versions, workspace.info.user)),
		[versions, workspace]
	);
	return (
		<section aria-label="Versions" className="flex flex-col">
			<button
				type="button"
				aria-expanded={isOpen}
				onClick={() => setIsOpen(!isOpen)}
				className="text-muted-foreground-2 hover:text-foreground focus-visible:outline-ring-inset flex h-6 shrink-0 items-center gap-1 rounded px-2 text-left text-xs font-medium transition-colors duration-100 outline-none"
			>
				<ChevronRight
					className={cn('size-3 transition-transform duration-150', isOpen && 'rotate-90')}
				/>
				Versions
			</button>
			{isOpen && versions != null && !versions.length ? (
				<p className="text-muted-foreground-2 px-2 py-0.5 text-xs">No versions yet</p>
			) : null}
			{isOpen ? (
				<div role="list" aria-label="Version graph" className="flex flex-col">
					{rows.map((row, i) => (
						<GraphRow
							key={row.kind === 'run' ? `run:${row.versions[0]?.id}` : row.version.id}
							row={row}
							path={path}
							branch={branch}
							hasAbove={i > 0}
							hasBelow={i < rows.length - 1}
						/>
					))}
				</div>
			) : null}
		</section>
	);
};

const GraphRow: React.FC<TGraphRowProps> = (props) => {
	const { row, path, branch, hasAbove, hasBelow } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	if (row.kind === 'version') {
		return (
			<VersionRow
				version={row.version}
				path={path}
				branch={row.isTip ? branch : null}
				dot={row.isTip ? 'tip' : 'version'}
				hasAbove={hasAbove}
				hasBelow={hasBelow}
			/>
		);
	}
	const newest = row.versions[0];
	const count = row.versions.length;
	return (
		<>
			<div role="listitem">
				<button
					type="button"
					aria-expanded={isOpen}
					onClick={() => setIsOpen(!isOpen)}
					className={ROW}
				>
					<Gutter dot="run" hasAbove={hasAbove} hasBelow={hasBelow || isOpen} />
					<span className="text-muted-foreground-1 min-w-0 flex-1 truncate">
						{count} versions by {row.by}
					</span>
					{newest != null ? (
						<span className="text-muted-foreground-2 shrink-0 text-xs">
							{relativeTime(newest.time * 1000)}
						</span>
					) : null}
				</button>
			</div>
			{isOpen
				? row.versions.map((version, i) => (
						<VersionRow
							key={version.id}
							version={version}
							path={path}
							branch={null}
							dot="version"
							hasAbove
							hasBelow={hasBelow || i < count - 1}
						/>
					))
				: null}
		</>
	);
};

interface TGraphRowProps {
	row: TGraphRow;
	path: string | null;
	branch: string | null;
	hasAbove: boolean;
	hasBelow: boolean;
}

/**
 * A version: its message and who, the branch at the tip, the date on hover. Of a page it opens that page's change in
 * it; of the workspace it opens into its files.
 */
const VersionRow: React.FC<TVersionRowProps> = (props) => {
	const { version, path, branch, dot, hasAbove, hasBelow } = props;
	const workspace = useWorkspace();
	const openReview = useFeatureState(workspace.$openReview);
	const [isOpen, setIsOpen] = React.useState(false);
	const target = versionTarget(version, path);
	const isActive = path != null && isSameReview(openReview, target);
	// Dots take the colour of who made the version, an agent's in its avatar's hue
	const tint = authorTint(
		version.agents[0] != null
			? { kind: 'agent', name: version.agents[0] }
			: { kind: 'person', name: version.author }
	);
	const when = new Date(version.time * 1000).toLocaleString('en-GB', {
		dateStyle: 'medium',
		timeStyle: 'short'
	});
	const who = versionWho(version, workspace.info.user);
	return (
		<>
			<div role="listitem" aria-label={version.message}>
				<button
					type="button"
					data-active={isActive ? '' : undefined}
					aria-expanded={path == null ? isOpen : undefined}
					title={`${version.message}\n${who} · ${when}`}
					onClick={(e) =>
						path == null ? setIsOpen(!isOpen) : openReviewFrom(workspace, target, e)
					}
					className={ROW}
				>
					<Gutter
						dot={dot}
						hasAbove={hasAbove}
						hasBelow={hasBelow || isOpen}
						className={tint.className}
						style={tint.style}
					/>
					<span className="text-foreground min-w-0 shrink truncate">{version.message}</span>
					<span className="text-muted-foreground-2 min-w-0 flex-1 truncate text-xs">{who}</span>
					{branch != null ? (
						<span className="bg-secondary text-muted-foreground-1 border-border-2 shrink-0 rounded border-[0.5px] px-1.5 text-[11px] leading-4">
							{branch}
						</span>
					) : null}
				</button>
			</div>
			{isOpen ? <VersionFiles version={version} hasBelow={hasBelow} /> : null}
		</>
	);
};

interface TVersionRowProps {
	version: TVersion;
	path: string | null;
	branch: string | null;
	dot: TDot;
	hasAbove: boolean;
	hasBelow: boolean;
}

/** A version's files under it, like VS Code's graph, each opening its change in that version */
const VersionFiles: React.FC<{ version: TVersion; hasBelow: boolean }> = (props) => {
	const { version, hasBelow } = props;
	const workspace = useWorkspace();
	const openReview = useFeatureState(workspace.$openReview);
	const more = version.fileCount - version.files.length;
	return (
		<div role="group" aria-label={`Files in ${version.message}`} className="relative flex flex-col">
			{hasBelow ? (
				<span aria-hidden className="border-border-3 absolute inset-y-0 left-[15.5px] border-l" />
			) : null}
			{version.files.map((file) => {
				const target = versionTarget(version, file.path);
				return (
					<FileLine
						key={file.path}
						path={file.path}
						status={file.from != null ? 'renamed' : file.state}
						isActive={isSameReview(openReview, target)}
						indent={20}
						onClick={(e) => openReviewFrom(workspace, target, e)}
					/>
				);
			})}
			{more > 0 ? (
				<p className="text-muted-foreground-2 pl-7 text-xs leading-6">and {more} more</p>
			) : null}
		</div>
	);
};

type TDot = 'tip' | 'version' | 'run';

/** The graph's line through a row and the row's dot on it: a ring at the tip, a stack for folded versions */
const Gutter: React.FC<TGutterProps> = (props) => {
	const { dot, hasAbove, hasBelow, className, style } = props;
	return (
		<span
			aria-hidden
			style={style}
			className={cn('flex w-4 shrink-0 flex-col items-center self-stretch', className)}
		>
			<span
				className={cn('w-0 flex-1 border-l', hasAbove ? 'border-border-3' : 'border-transparent')}
			/>
			<span
				className={cn(
					'shrink-0 rounded-full',
					dot === 'tip'
						? 'size-2.5 border-[1.5px] border-(--suggestion)'
						: dot === 'run'
							? 'bg-muted-foreground-3 outline-muted-foreground-3 size-1.5 outline-1 outline-offset-1'
							: 'size-2 bg-(--suggestion)'
				)}
			/>
			<span
				className={cn('w-0 flex-1 border-l', hasBelow ? 'border-border-3' : 'border-transparent')}
			/>
		</span>
	);
};

interface TGutterProps {
	dot: TDot;
	hasAbove: boolean;
	hasBelow: boolean;
	className?: string;
	style?: React.CSSProperties;
}

const ROW =
	'hover:bg-secondary data-active:bg-secondary focus-visible:outline-ring-inset flex h-6 w-full min-w-0 items-center gap-1.5 rounded px-2 text-left text-[13px] transition-colors duration-100 outline-none';

function versionTarget(version: TVersion, path: string | null): TReviewTarget {
	return { kind: 'version', id: version.id, path, message: version.message };
}

/**
 * Opens the newest entry of a page's history, so "Edited …" shows the edit it names: what waits on the page, or
 * else the page's last version
 */
export async function openLatestEdit(workspace: WorkspaceCx, path: string): Promise<void> {
	const groups = reviewGroups(
		workspace.versions.$suggestions.get(),
		workspace.versions.$changes.get()
	);
	const waiting = groups.flatMap((g) => g.items).find((i) => i.path === path);
	if (waiting != null) {
		workspace.openReview(waiting.target);
		return;
	}
	const [latest] = await host.versions(workspace.root, path);
	if (latest != null) {
		workspace.openReview(versionTarget(latest, path));
	}
}
