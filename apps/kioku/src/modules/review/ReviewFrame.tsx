import { Columns2 } from 'lucide-react';
import React from 'react';
import { IconButton, PAGE_TITLE, SegmentedControl } from '@/components';
import { cn } from '@/lib';
import { frontmatterText, PageHeader, pageTitle, parsePageFile } from '../workspace';
import { AuthorStack } from './AuthorAvatar';
import { authorName, authorTint, type TAuthor } from './authors';
import type { TLineCounts } from './use-review-data';
import type { TReviewSettings } from './use-review-settings';

/**
 * A review in the main area: who made the change, when and why, then a toolbar that stays at the top while the page
 * scrolls, with what is compared on the left, the counts, Page or Markdown and the actions on the right, then the
 * change. Who made it shows once, here; per-change reasons stay out of a review with one author. The change's
 * marks take the colour of `authors[0]`, the agent's own hue for an agent.
 */
export const ReviewFrame: React.FC<TReviewFrameProps> = (props) => {
	const { authors, byline, settings, scope, caption, actions, counts, children } = props;
	const isWide = settings.mode === 'markdown' && settings.diffStyle === 'split';
	const tint = authorTint(authors[0]);
	return (
		<div
			style={tint.style}
			className={cn(
				'mx-auto w-full px-12 pt-8 pb-24',
				isWide ? 'max-w-[1096px]' : 'max-w-[804px]',
				tint.className
			)}
		>
			<ReviewByline authors={authors}>{byline}</ReviewByline>
			<div className="bg-panel border-border-1 sticky top-0 z-20 -mx-2 mt-4 flex min-h-11 flex-wrap items-center gap-2 border-b-[0.5px] px-2 py-1.5">
				{scope}
				<span className="flex-1" />
				<ChangeStats counts={counts} />
				{settings.mode === 'markdown' ? (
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
				<SegmentedControl value={settings.mode} onValueChange={settings.setMode} options={MODES} />
				{actions != null ? <div className="flex shrink-0 gap-1.5">{actions}</div> : null}
			</div>
			{caption != null ? (
				<p className="text-muted-foreground-2 px-0 pt-2 text-xs">{caption}</p>
			) : null}
			<div className="pt-2">{children}</div>
		</div>
	);
};

interface TReviewFrameProps {
	/** Who made the change, the first leading */
	authors: TAuthor[];
	/** What they did and why, see `ReviewByline` */
	byline: React.ReactNode;
	settings: TReviewSettings;
	/** What the change is compared with, for a version */
	scope?: React.ReactNode;
	/** A line under the toolbar saying what the marks mean, when that isn't obvious */
	caption?: string | null;
	actions?: React.ReactNode;
	counts: TLineCounts | null;
	children: React.ReactNode;
}

const MODES = [
	{ value: 'page', label: 'Page' },
	{ value: 'markdown', label: 'Markdown' }
] as const;

/**
 * Who changed the page, when and why, like a commit's header: their avatars, then "Claude Code suggested a change
 * · 2 min ago" and the reason below. `children` is the line after the avatars.
 */
const ReviewByline: React.FC<{ authors: TAuthor[]; children: React.ReactNode }> = (props) => {
	const { authors, children } = props;
	return (
		<div className="flex items-start gap-3">
			<span className="pt-0.5">
				<AuthorStack authors={authors} size="sm" />
			</span>
			<div className="min-w-0 flex-1 text-sm leading-relaxed">{children}</div>
		</div>
	);
};

/** "Claude Code suggested a change · 2 min ago", then the reasons, one per line */
export const BylineText: React.FC<TBylineTextProps> = (props) => {
	const { author, who, verb, children } = props;
	return (
		<>
			<p className="flex flex-wrap items-baseline gap-x-1.5">
				<span className="text-foreground font-semibold">
					{who ?? (author != null ? authorName(author) : '')}
				</span>
				<span className="text-muted-foreground-1">{verb}</span>
			</p>
			{children != null ? <div className="text-foreground">{children}</div> : null}
		</>
	);
};

interface TBylineTextProps {
	author?: TAuthor;
	/** Instead of the author's name, such as "Claude Code · kept by you" */
	who?: string;
	verb: string;
	children?: React.ReactNode;
}

/** Capy's file header stats: "+7 −2" in the diff colours */
export const ChangeStats: React.FC<{ counts: TLineCounts | null }> = (props) => {
	const { counts } = props;
	if (counts == null || (counts.added === 0 && counts.removed === 0)) {
		return null;
	}
	return (
		<span className="flex shrink-0 items-center gap-1 text-xs font-medium tabular-nums">
			{counts.added > 0 ? <span className="text-diff-add">+{counts.added}</span> : null}
			{counts.removed > 0 ? <span className="text-diff-del">−{counts.removed}</span> : null}
		</span>
	);
};

/**
 * Renders a page's Markdown through the page's own renderer, read-only, with its changes against `before` marked
 * when given. The page module provides it, see `Workbench`, so a review shows a page as the page does.
 */
export const PageMarkdownContext = React.createContext<
	((path: string, markdown: string, before?: string) => React.ReactNode) | null
>(null);

/**
 * A page as a text of it has it, like the page shows it: its icon and title in the page's header, then `children`
 * as its body
 */
export const PageSnapshot: React.FC<TPageSnapshotProps> = (props) => {
	const { path, text, children } = props;
	const icon = text == null ? null : frontmatterText(parsePageFile(text).properties, 'icon');
	return (
		<>
			<PageHeader owner={path} icon={icon} hasCover={false} readOnly onSet={() => {}}>
				<h1 className={PAGE_TITLE}>{pageTitle(path)}</h1>
			</PageHeader>
			<div className="mt-4">{children}</div>
		</>
	);
};

interface TPageSnapshotProps {
	path: string;
	text: string | null;
	children: React.ReactNode;
}
