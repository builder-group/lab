import { Columns2 } from 'lucide-react';
import React from 'react';
import { IconButton, SegmentedControl } from '@/components';
import { cn } from '@/lib';
import { DATABASE_FILE, PageIcon, pageTitle, parentPath, useWorkspace } from '../workspace';
import { AuthorStack } from './AuthorAvatar';
import { authorName, type TAuthor } from './authors';
import type { TReviewStatus } from './review-items';
import type { TLineCounts } from './use-review-data';
import type { TReviewSettings } from './use-review-settings';

/**
 * A review in the main area: the file and its actions, who changed it and why like a GitHub review comment, the
 * Rendered or Source toggle, then the change
 */
export const ReviewFrame: React.FC<TReviewFrameProps> = (props) => {
	const { path, settings, actions, comment, counts, status, children } = props;
	const isWide = settings.mode === 'source' && settings.diffStyle === 'split';
	return (
		<div
			className={cn(
				'mx-auto w-full px-12 pt-10 pb-24',
				isWide ? 'max-w-[1096px]' : 'max-w-[804px]'
			)}
		>
			<header className="flex items-start gap-3">
				<FileTitle path={path} />
				{actions != null ? <div className="flex shrink-0 gap-1.5 pt-1">{actions}</div> : null}
			</header>
			{comment}
			<div className="border-border-1 mt-6 mb-5 flex h-9 items-center gap-2 border-b-[0.5px] pb-2">
				<SegmentedControl value={settings.mode} onValueChange={settings.setMode} options={MODES} />
				{settings.mode === 'source' ? (
					<IconButton
						label={settings.diffStyle === 'split' ? 'Show in one column' : 'Show side by side'}
						data-selected={settings.diffStyle === 'split' ? '' : undefined}
						onClick={() =>
							settings.setDiffStyle(settings.diffStyle === 'split' ? 'unified' : 'split')
						}
					>
						<Columns2 />
					</IconButton>
				) : null}
				<span className="flex-1" />
				<ChangeStats counts={counts} status={status} />
			</div>
			{children}
		</div>
	);
};

interface TReviewFrameProps {
	path: string;
	settings: TReviewSettings;
	actions?: React.ReactNode;
	comment: React.ReactNode;
	counts: TLineCounts | null;
	status: TReviewStatus;
	children: React.ReactNode;
}

const MODES = [
	{ value: 'rendered', label: 'Rendered' },
	{ value: 'source', label: 'Source' }
] as const;

/** The page's icon, title and folder; the title opens the page */
const FileTitle: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const isSchema = path.endsWith(`/${DATABASE_FILE}`);
	const title = isSchema ? pageTitle(parentPath(path)) : pageTitle(path);
	const folder = isSchema ? 'Columns and views' : parentPath(path).split('/').join(' / ');
	const canOpen = workspace.exists(path) && path.endsWith('.md');
	return (
		<div className="min-w-0 flex-1">
			{folder !== '' ? <p className="text-muted-foreground-2 truncate text-sm">{folder}</p> : null}
			<h1 className="text-foreground flex min-w-0 items-center gap-2 text-[28px] leading-[1.25] font-bold tracking-[-0.01em]">
				<PageIcon path={path} className="size-6 text-[22px]" />
				{canOpen ? (
					<button
						type="button"
						title="Open the page"
						onClick={() => workspace.open(path)}
						className="decoration-border-3 min-w-0 truncate text-left underline-offset-4 hover:underline"
					>
						{title}
					</button>
				) : (
					<span className="min-w-0 truncate">{title}</span>
				)}
			</h1>
		</div>
	);
};

/** Capy's file header stats: "+7 −2" in the diff colours, or what happens to the file */
export const ChangeStats: React.FC<{ counts: TLineCounts | null; status: TReviewStatus }> = (
	props
) => {
	const { counts, status } = props;
	return (
		<span className="flex shrink-0 items-center gap-2 text-xs">
			{status !== 'modified' ? (
				<span className="text-muted-foreground-2">{STATUS_WORDS[status]}</span>
			) : null}
			{counts != null && (counts.added > 0 || counts.removed > 0) ? (
				<span className="flex items-center gap-1 font-medium tabular-nums">
					{counts.added > 0 ? <span className="text-diff-add">+{counts.added}</span> : null}
					{counts.removed > 0 ? <span className="text-diff-del">−{counts.removed}</span> : null}
				</span>
			) : null}
		</span>
	);
};

const STATUS_WORDS: Record<TReviewStatus, string> = {
	added: 'new',
	modified: 'changed',
	deleted: 'deleted',
	renamed: 'renamed'
};

/**
 * Who changed the file and why, like a GitHub review comment: the authors' avatars, their names and what they
 * did, then the reason in the comment's body
 */
export const ReviewComment: React.FC<TReviewCommentProps> = (props) => {
	const { authors, verb, children } = props;
	const lead = authors[0];
	return (
		<div className="mt-5 flex items-start gap-3">
			<span className="pt-1.5">
				<AuthorStack authors={authors} size="sm" />
			</span>
			<div className="bg-card shadow-card min-w-0 flex-1 overflow-hidden rounded-(--radius-card) border-[0.5px] border-(--card-hairline)">
				<div
					className={cn(
						'flex min-h-9 flex-wrap items-center gap-x-1.5 px-3 py-1.5 text-sm',
						children != null && 'border-border-1 border-b-[0.5px]'
					)}
				>
					<span className="text-foreground font-semibold">
						{lead != null ? authorName(lead) : ''}
					</span>
					<span className="text-muted-foreground-1">{verb}</span>
				</div>
				{children != null ? (
					<div className="text-foreground px-3 py-2.5 text-sm leading-relaxed">{children}</div>
				) : null}
			</div>
		</div>
	);
};

interface TReviewCommentProps {
	/** The one the comment is from first */
	authors: TAuthor[];
	/** What they did, after their name: "suggested 2 changes · 5 min ago" */
	verb: string;
	children?: React.ReactNode;
}
