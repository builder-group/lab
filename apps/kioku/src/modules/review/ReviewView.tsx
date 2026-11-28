import { useFeatureState } from 'feature-react/state';
import { ChevronRight, GitCompareArrows, RotateCcw } from 'lucide-react';
import React from 'react';
import { Button, EmptyState, SegmentedControl, toasts } from '@/components';
import type { TChangeSet, TVersion, TVersionFile } from '@/environment';
import { relativeTime } from '@/lib';
import { splitPage } from '../versions/hunks';
import {
	DATABASE_FILE,
	PageIcon,
	pageTitle,
	tellError,
	useWorkspace,
	type TReviewTarget
} from '../workspace';
import { versionAuthors, versionByline, type TAuthor } from './authors';
import { KeepDiscard } from './ChangeActions';
import { RenderedDiff } from './RenderedDiff';
import { keepOutside, useReviewKeys } from './review-actions';
import { findItem, nextToReview, type TReviewItem } from './review-items';
import { BylineText, PageMarkdownContext, PageSnapshot, ReviewFrame } from './ReviewFrame';
import { SourceDiff } from './SourceDiff';
import { FileLine } from './StatusLetter';
import { SuggestionReview } from './SuggestionReview';
import { lineCounts, useReviewGroups, useTexts, useVersions } from './use-review-data';
import { useReviewSettings, type TReviewSettings } from './use-review-settings';
import { useText } from './use-text';
import { SchemaChanges } from './ViewChanges';

/** A change opened from Changes or a page's History, in a tab of its own */
export const ReviewView: React.FC<{ target: TReviewTarget }> = (props) => {
	const { target } = props;
	const settings = useReviewSettings();
	const groups = useReviewGroups();
	const sets = useFeatureState(useWorkspace().versions.$suggestions);
	if (target.kind === 'version') {
		return <VersionReview target={target} settings={settings} />;
	}
	const item = findItem(groups, target);
	if (item == null) {
		return <ReviewDone target={target} sets={sets} next={nextToReview(groups)} />;
	}
	if (target.kind === 'suggestion') {
		const set = sets.find((s) => s.id === target.set);
		const file = set?.files.find((f) => f.path === target.path);
		if (set == null || file == null) {
			return null;
		}
		return <SuggestionReview set={set} file={file} item={item} settings={settings} />;
	}
	return <ChangeReview item={item} isOutside={target.kind === 'outside'} settings={settings} />;
};

/**
 * Where a review is, for the panel's top bar: the page, which opens it, and what the tab shows of it. A whole version
 * says its message.
 */
export const ReviewCrumb: React.FC<{ target: TReviewTarget }> = (props) => {
	const { target } = props;
	const workspace = useWorkspace();
	const { path } = target;
	if (path == null) {
		return (
			<span className="text-foreground flex min-w-0 items-center gap-1.5 px-2 text-sm font-medium">
				<GitCompareArrows className="text-icon-muted size-(--icon-sm) shrink-0" />
				<span className="truncate">{target.kind === 'version' ? target.message : 'Review'}</span>
			</span>
		);
	}
	const canOpen = workspace.exists(path) && path.endsWith('.md');
	return (
		<nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-0.5">
			<Button
				variant="ghost"
				size="xs"
				disabled={!canOpen}
				title={canOpen ? 'Back to the page' : undefined}
				onClick={() => workspace.open(path)}
				className="max-w-52 min-w-0 gap-1.5 text-sm disabled:opacity-100 data-disabled:opacity-100"
			>
				<PageIcon path={path} className="size-3.5 text-[13px]" />
				<span className="truncate">{pageTitle(path)}</span>
			</Button>
			<ChevronRight className="text-muted-foreground-3 size-(--icon-xs) shrink-0" />
			<span className="text-foreground truncate px-2 text-sm">
				{target.kind === 'version' ? 'History' : 'Review'}
			</span>
		</nav>
	);
};

/** A file changed outside Kioku, kept or discarded as a whole, or one of your edits not in a version yet */
const ChangeReview: React.FC<TChangeReviewProps> = (props) => {
	const { item, isOutside, settings } = props;
	const workspace = useWorkspace();
	const [before, after] = useTexts(item.before, item.after, item.revision);
	const isLoaded = before !== undefined && after !== undefined;
	const author: TAuthor = isOutside
		? { kind: 'outside' }
		: { kind: 'you', name: workspace.info.user };

	const keep = (): void => void keepOutside(workspace, item.path);
	const discard = (): void => void workspace.undo(item.path);
	useReviewKeys(isOutside ? keep : null, isOutside ? discard : null);

	return (
		<ReviewFrame
			authors={[author]}
			settings={settings}
			counts={isLoaded ? lineCounts(before ?? '', after ?? '') : null}
			actions={
				isOutside ? (
					<KeepDiscard onKeep={keep} onDiscard={discard} />
				) : (
					<Button variant="ghost" onClick={() => void workspace.revert(item.path)}>
						<RotateCcw />
						Revert
					</Button>
				)
			}
			byline={
				isOutside ? (
					<BylineText author={author} verb="changed this page">
						<p className="text-muted-foreground-1">
							Kioku didn't make this change, so it can't say who did or why. Keep it to make it
							yours, or discard it to bring back your own last text.
						</p>
					</BylineText>
				) : (
					<BylineText who="You" verb="edited this · not in a version yet" />
				)
			}
		>
			{isLoaded ? (
				<FileChange
					path={item.path}
					before={before}
					after={after}
					settings={settings}
					changeLabel={isOutside ? 'Outside change' : 'Your change'}
				/>
			) : null}
		</ReviewFrame>
	);
};

interface TChangeReviewProps {
	item: TReviewItem;
	isOutside: boolean;
	settings: TReviewSettings;
}

/**
 * A file's change, as the page or as Markdown. As the page, a page shows whole as it reads, with its changes
 * highlighted in place; `isCompact` collapses unchanged stretches instead, for a version's several files.
 * `database.yaml` reads in words.
 */
export const FileChange: React.FC<TFileChangeProps> = (props) => {
	const { path, before, after, settings, changeLabel, isCompact = false } = props;
	const renderMarkdown = React.use(PageMarkdownContext);
	const parts = React.useMemo(() => splitPage(before ?? '', after ?? ''), [before, after]);
	if (!isText(path)) {
		return (
			<EmptyState variant="panel" title="This file isn't text, so its change can't show here" />
		);
	}
	if (settings.mode === 'markdown') {
		return <SourceDiff path={path} before={before} after={after} diffStyle={settings.diffStyle} />;
	}
	if (path === DATABASE_FILE || path.endsWith(`/${DATABASE_FILE}`)) {
		return <SchemaChanges before={before ?? ''} after={after ?? ''} />;
	}
	if (isCompact || !path.endsWith('.md')) {
		return before === after ? (
			<EmptyState variant="panel" title="Only renamed, the text is the same" />
		) : (
			<RenderedDiff parts={parts} changeLabel={changeLabel} />
		);
	}
	return (
		<PageSnapshot path={path} text={after ?? before}>
			<RenderedDiff
				parts={parts}
				changeLabel={changeLabel}
				isWhole
				isScrolledToFirst
				renderPart={
					renderMarkdown == null
						? undefined
						: (markdown, old) => renderMarkdown(path, markdown, old)
				}
			/>
		</PageSnapshot>
	);
};

interface TFileChangeProps {
	path: string;
	before: string | null;
	after: string | null;
	settings: TReviewSettings;
	changeLabel: string;
	isCompact?: boolean;
}

// MARK: - Versions

/** A saved version: one page's change in it, or the files it changed, each opening its own */
const VersionReview: React.FC<TVersionReviewProps> = (props) => {
	const { target, settings } = props;
	const workspace = useWorkspace();
	const versions = useVersions(target.path);
	if (versions == null) {
		return null;
	}
	const version = versions.find((v) => v.id === target.id);
	if (version == null) {
		return <EmptyState variant="panel" title="This version isn't in the history any more" />;
	}
	const file = target.path == null ? null : (version.files[0] ?? null);
	if (file != null) {
		return <PageVersion version={version} file={file} settings={settings} />;
	}
	return (
		<div className="mx-auto w-full max-w-[804px] px-12 pt-10 pb-24">
			<h1 className="text-foreground text-[28px] leading-[1.25] font-bold tracking-[-0.01em]">
				{version.message}
			</h1>
			<p className="text-muted-foreground-1 mt-2 text-sm">
				{versionByline(version, workspace.info.user)} · {relativeTime(version.time * 1000)}
			</p>
			<div className="mt-6 flex flex-col">
				{version.files.map((f) => (
					<FileLine
						key={f.path}
						path={f.path}
						status={f.from != null ? 'renamed' : f.state}
						isActive={false}
						onClick={() =>
							workspace.openReview({ ...target, path: f.path, message: version.message })
						}
					/>
				))}
			</div>
		</div>
	);
};

interface TVersionReviewProps {
	target: Extract<TReviewTarget, { kind: 'version' }>;
	settings: TReviewSettings;
}

/**
 * A page at a version, from its history: the page as it was, marked against the version before ("Changes in this
 * version") or against the page as it is now ("Compare with now", which marks what Restore would change), and
 * Restore this version, which writes it as an edit of yours to review and save
 */
const PageVersion: React.FC<TPageVersionProps> = (props) => {
	const { version, file, settings } = props;
	const workspace = useWorkspace();
	const [scope, setScope] = React.useState<TVersionScope>('version');
	const changes = useFeatureState(workspace.versions.$changes);
	const diskRevision = useFeatureState(workspace.$diskRevision);
	// Read again when the page changes on disk
	const change = changes.find((c) => c.path === file.path);
	const now = useText(
		workspace.root,
		`disk:${file.path}`,
		`${diskRevision}:${change?.origin}:${change?.id}`
	);
	const [previous, atVersion] = useVersionTexts(version, file);
	const before = scope === 'version' ? previous : now;
	const after = atVersion;
	const isLoaded = before !== undefined && after !== undefined;
	const isSameAsNow = now !== undefined && after !== undefined && now === after;
	const canRestore = after != null && workspace.exists(file.path) && !isSameAsNow;
	const authors = versionAuthors(version, workspace.info.user);
	const when = new Date(version.time * 1000).toLocaleString('en-GB', {
		dateStyle: 'medium',
		timeStyle: 'short'
	});

	const restore = async (): Promise<void> => {
		if (after == null) {
			return;
		}
		try {
			await workspace.restore(file.path, after);
		} catch (error) {
			// Such as a page changed outside Kioku meanwhile, which Rust refuses to write over
			tellError("Couldn't restore this version", error);
			return;
		}
		toasts.add({
			title: `Restored ${pageTitle(file.path)}`,
			description: "It's an edit of yours now. Save a version to keep it.",
			type: 'success'
		});
		workspace.openReview({ kind: 'yours', path: file.path });
	};

	return (
		<ReviewFrame
			authors={authors}
			settings={settings}
			counts={isLoaded ? lineCounts(before ?? '', after ?? '') : null}
			scope={<SegmentedControl value={scope} onValueChange={setScope} options={SCOPES} />}
			caption={
				scope === 'now'
					? isSameAsNow
						? 'This version is the same as the page now'
						: 'Marks what Restore would change'
					: null
			}
			actions={
				<Button
					variant="solid"
					disabled={!canRestore}
					title={isSameAsNow ? 'The page is the same as this version' : undefined}
					onClick={() => void restore()}
				>
					<RotateCcw />
					Restore this version
				</Button>
			}
			byline={
				<BylineText
					who={versionByline(version, workspace.info.user)}
					verb={`· ${when} · ${relativeTime(version.time * 1000)}`}
				>
					<p>{version.message}</p>
				</BylineText>
			}
		>
			{isLoaded ? (
				<FileChange
					path={file.path}
					before={before}
					after={after}
					settings={settings}
					changeLabel="Change"
				/>
			) : null}
		</ReviewFrame>
	);
};

interface TPageVersionProps {
	version: TVersion;
	file: TVersionFile;
	settings: TReviewSettings;
}

type TVersionScope = 'version' | 'now';

const SCOPES = [
	{ value: 'version', label: 'Changes in this version' },
	{ value: 'now', label: 'Compare with now' }
] as const;

/** A file's text before and after a version: in its parent, by the path it had there, and in the version */
function useVersionTexts(
	version: TVersion,
	file: TVersionFile
): [string | null | undefined, string | null | undefined] {
	const before = file.state === 'added' ? null : `${version.id}^:${file.from ?? file.path}`;
	const after = file.state === 'deleted' ? null : `${version.id}:${file.path}`;
	return useTexts(before, after, version.id);
}

// MARK: - Done

/** What's left once a review's change was kept, discarded or saved, with the way on */
const ReviewDone: React.FC<TReviewDoneProps> = (props) => {
	const { target, sets, next } = props;
	const workspace = useWorkspace();
	const path = target.path ?? '';
	const status =
		target.kind === 'suggestion'
			? sets.find((s) => s.id === target.set)?.files.find((f) => f.path === path)?.status
			: null;
	const title =
		status === 'kept'
			? 'You kept this change'
			: status === 'undone'
				? 'You discarded this change'
				: target.kind === 'yours'
					? 'Nothing left to save here'
					: 'Nothing left to review here';
	const canOpen = workspace.exists(path) && path.endsWith('.md');
	return (
		<div className="mx-auto flex w-full max-w-[804px] flex-col items-center gap-4 px-12 pt-24">
			<EmptyState variant="boxed" title={title} className="w-full max-w-md">
				{pageTitle(path)}
			</EmptyState>
			<div className="flex gap-2">
				{canOpen ? (
					<Button variant="solid" onClick={() => workspace.open(path)}>
						Open page
					</Button>
				) : null}
				{next != null ? (
					<Button variant="solid" intent="accent" onClick={() => workspace.openReview(next.target)}>
						Next: {pageTitle(next.path)}
					</Button>
				) : null}
			</div>
		</div>
	);
};

interface TReviewDoneProps {
	target: TReviewTarget;
	sets: TChangeSet[];
	next: TReviewItem | null;
}

// Files whose change shows as text; images and other attachments don't
function isText(path: string): boolean {
	return /\.(md|markdown|ya?ml|txt|json|csv)$/i.test(path) || !/\.[^/]+$/.test(path);
}
