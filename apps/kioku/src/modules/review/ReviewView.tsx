import { useFeatureState } from 'feature-react/state';
import { ChevronRight, RotateCcw } from 'lucide-react';
import React from 'react';
import { Button, EmptyState, toasts } from '@/components';
import type { TChangeSet, TVersion, TVersionFile } from '@/environment';
import { cn, relativeTime } from '@/lib';
import { splitPage } from '../versions/hunks';
import {
	DATABASE_FILE,
	PageIcon,
	pageTitle,
	parentPath,
	useWorkspace,
	type TReviewTarget
} from '../workspace';
import { versionAuthors, type TAuthor } from './authors';
import { RenderedDiff } from './RenderedDiff';
import { findItem, nextToReview, type TReviewItem, type TReviewStatus } from './review-items';
import { ChangeStats, ReviewComment, ReviewFrame } from './ReviewFrame';
import { SourceDiff } from './SourceDiff';
import { SuggestionReview } from './SuggestionReview';
import { lineCounts, useReviewGroups, useTexts, useVersions } from './use-review-data';
import { useReviewSettings, type TReviewSettings } from './use-review-settings';
import { SchemaChanges } from './ViewChanges';

/** A change opened from the Changes list or History, in a tab of its own */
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

/** A file changed outside Kioku, kept or undone as a whole, or one of your edits not in a version yet */
const ChangeReview: React.FC<TChangeReviewProps> = (props) => {
	const { item, isOutside, settings } = props;
	const workspace = useWorkspace();
	const [before, after] = useTexts(item.before, item.after, item.revision);
	const isLoaded = before !== undefined && after !== undefined;
	const author: TAuthor = isOutside
		? { kind: 'outside' }
		: { kind: 'you', name: workspace.info.user };

	const keep = async (): Promise<void> => {
		const change = workspace.versions.$outside.get().find((c) => c.path === item.path);
		if (change == null) {
			return;
		}
		const changedAgain = await workspace.versions.keep([change]);
		if (changedAgain.length > 0) {
			toasts.add({
				title: 'It changed again',
				type: 'warning',
				description:
					'The file changed while you reviewed it, so it stays for review with its new diff.'
			});
		}
	};

	return (
		<ReviewFrame
			path={item.path}
			settings={settings}
			status={item.status}
			counts={isLoaded ? lineCounts(before ?? '', after ?? '') : null}
			actions={
				isOutside ? (
					<>
						<Button variant="ghost" onClick={() => void workspace.undo(item.path)}>
							Undo
						</Button>
						<Button variant="solid" intent="accent" onClick={() => void keep()}>
							Keep
						</Button>
					</>
				) : (
					<Button variant="ghost" onClick={() => void workspace.revert(item.path)}>
						<RotateCcw />
						Revert
					</Button>
				)
			}
			comment={
				isOutside ? (
					<ReviewComment authors={[author]} verb="changed this file">
						Kioku didn't make this change, so it can't say who did or why. Keep it to make it yours,
						or undo it to bring back your own last text.
					</ReviewComment>
				) : (
					<ReviewComment authors={[author]} verb="edited this · not in a version yet" />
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

/** A file's change, rendered or as source; `database.yaml` reads in words */
const FileChange: React.FC<TFileChangeProps> = (props) => {
	const { path, before, after, settings, changeLabel } = props;
	const parts = React.useMemo(() => splitPage(before ?? '', after ?? ''), [before, after]);
	if (!isText(path)) {
		return (
			<EmptyState variant="panel" title="This file isn't text, so its change can't show here" />
		);
	}
	if (settings.mode === 'source') {
		return <SourceDiff path={path} before={before} after={after} diffStyle={settings.diffStyle} />;
	}
	if (path === DATABASE_FILE || path.endsWith(`/${DATABASE_FILE}`)) {
		return <SchemaChanges before={before ?? ''} after={after ?? ''} />;
	}
	if (before === after) {
		return <EmptyState variant="panel" title="Only renamed, the text is the same" />;
	}
	return <RenderedDiff parts={parts} changeLabel={changeLabel} />;
};

interface TFileChangeProps {
	path: string;
	before: string | null;
	after: string | null;
	settings: TReviewSettings;
	changeLabel: string;
}

/** A saved version: one page's change in it, or every file it changed, each with Restore */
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
	const authors = versionAuthors(version, workspace.info.user);
	const file = target.path == null ? null : (version.files[0] ?? null);
	const saver = version.author === workspace.info.user ? 'you' : version.author;
	const verb =
		version.agents.length > 0
			? `suggested this, kept by ${saver} · ${relativeTime(version.time * 1000)}`
			: `saved this version · ${relativeTime(version.time * 1000)}`;
	// The whole version's message is its title, so only a page's review repeats it
	const comment = (
		<ReviewComment authors={authors} verb={verb}>
			{file != null ? <p>{version.message}</p> : null}
		</ReviewComment>
	);
	if (file != null) {
		return (
			<VersionFileReview version={version} file={file} settings={settings} comment={comment} />
		);
	}
	return (
		<div className="mx-auto w-full max-w-[804px] px-12 pt-10 pb-24">
			<h1 className="text-foreground text-[28px] leading-[1.25] font-bold tracking-[-0.01em]">
				{version.message}
			</h1>
			{comment}
			<p className="text-muted-foreground-2 mt-6 mb-2 text-sm">
				{version.fileCount === 1 ? '1 file' : `${version.fileCount} files`}
				{version.fileCount > version.files.length
					? `, the first ${version.files.length} below`
					: ''}
			</p>
			<div className="flex flex-col gap-2">
				{version.files.map((f) => (
					<VersionFileSection key={f.path} version={version} file={f} settings={settings} />
				))}
			</div>
		</div>
	);
};

interface TVersionReviewProps {
	target: Extract<TReviewTarget, { kind: 'version' }>;
	settings: TReviewSettings;
}

/** One page's change in a version, opened from its history */
const VersionFileReview: React.FC<TVersionFileProps & { comment: React.ReactNode }> = (props) => {
	const { version, file, settings, comment } = props;
	const workspace = useWorkspace();
	const [before, after] = useVersionTexts(version, file);
	const isLoaded = before !== undefined && after !== undefined;
	return (
		<ReviewFrame
			path={file.path}
			settings={settings}
			status={file.state as TReviewStatus}
			counts={isLoaded ? lineCounts(before ?? '', after ?? '') : null}
			actions={
				after != null && workspace.exists(file.path) ? (
					<Button variant="ghost" onClick={() => void restore(workspace, file.path, after)}>
						<RotateCcw />
						Restore this version
					</Button>
				) : null
			}
			comment={comment}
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

interface TVersionFileProps {
	version: TVersion;
	file: TVersionFile;
	settings: TReviewSettings;
}

/** A file in a whole version, collapsible like Capy's file cards */
const VersionFileSection: React.FC<TVersionFileProps> = (props) => {
	const { version, file, settings } = props;
	const [isOpen, setIsOpen] = React.useState(version.files.length <= 3);
	const [before, after] = useVersionTexts(version, file, isOpen);
	const isLoaded = before !== undefined && after !== undefined;
	const isSchema = file.path.endsWith(`/${DATABASE_FILE}`);
	return (
		<section aria-label={pageTitle(file.path)}>
			<button
				type="button"
				aria-expanded={isOpen}
				onClick={() => setIsOpen(!isOpen)}
				className="hover:bg-secondary flex h-9 w-full items-center gap-1.5 rounded-md px-1.5 text-left text-sm transition-colors duration-100"
			>
				<ChevronRight
					className={cn(
						'text-muted-foreground-3 size-(--icon-sm) shrink-0 transition-transform duration-150',
						isOpen && 'rotate-90'
					)}
				/>
				<PageIcon path={file.path} className="size-(--icon-sm) text-[13px]" />
				<span className="text-foreground max-w-[60%] shrink-0 truncate">
					{isSchema ? pageTitle(parentPath(file.path)) : pageTitle(file.path)}
				</span>
				<span className="text-muted-foreground-2 min-w-0 flex-1 truncate">
					{isSchema ? 'columns and views' : parentPath(file.path)}
				</span>
				<ChangeStats
					counts={isLoaded ? lineCounts(before ?? '', after ?? '') : null}
					status={file.state}
				/>
			</button>
			{isOpen && isLoaded ? (
				<div className="pt-2 pb-4 pl-6">
					<FileChange
						path={file.path}
						before={before}
						after={after}
						settings={settings}
						changeLabel="Change"
					/>
				</div>
			) : null}
		</section>
	);
};

/** A file's text before and after a version: in its parent, by the path it had there, and in the version */
function useVersionTexts(
	version: TVersion,
	file: TVersionFile,
	isNeeded = true
): [string | null | undefined, string | null | undefined] {
	const before =
		!isNeeded || file.state === 'added' ? null : `${version.id}^:${file.from ?? file.path}`;
	const after = !isNeeded || file.state === 'deleted' ? null : `${version.id}:${file.path}`;
	return useTexts(before, after, version.id);
}

async function restore(
	workspace: ReturnType<typeof useWorkspace>,
	path: string,
	text: string
): Promise<void> {
	await workspace.restore(path, text);
	toasts.add({ title: `Restored ${pageTitle(path)}`, type: 'success' });
}

/** What's left once a review's change was kept, undone or saved, with the way on */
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
				? 'You undid this change'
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
