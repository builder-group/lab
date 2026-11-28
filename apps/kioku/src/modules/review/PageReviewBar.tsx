import { useCompute } from 'feature-react/state';
import React from 'react';
import { Button } from '@/components';
import { cn } from '@/lib';
import { changeCount, splitPage, type TSuggestionPart } from '../versions/hunks';
import { useWorkspace } from '../workspace';
import { AuthorAvatar } from './AuthorAvatar';
import { authorTint } from './authors';
import { KeepDiscard } from './ChangeActions';
import { RenderedDiff, type TRenderPart } from './RenderedDiff';
import { keepOutside, useReviewKeys } from './review-actions';
import { useTexts } from './use-review-data';

/**
 * A page's change made outside Kioku, which keeps the page read-only until the person keeps or discards it. The
 * texts are `undefined` while they load.
 */
export interface TPageReview {
	path: string;
	before: string | null | undefined;
	after: string | null | undefined;
	parts: TSuggestionPart[];
}

/** A page's outside change, following the changes poll */
export function usePageReview(path: string): TPageReview | null {
	const workspace = useWorkspace();
	const outside = useCompute(
		workspace.versions.$outside,
		(list) => list.find((c) => c.path === path) ?? null,
		[path]
	);
	const [before, after] = useTexts(
		outside?.base ?? null,
		outside != null ? `disk:${path}` : null,
		`${outside?.base}:${outside?.id}`
	);
	const parts = React.useMemo(
		() => (before === undefined || after === undefined ? [] : splitPage(before ?? '', after ?? '')),
		[before, after]
	);
	return outside == null ? null : { path, before, after, parts };
}

/**
 * The slim bar over the top of a page changed outside Kioku: who, Open diff, and Discard and Keep. ⌘↵ and ⌘⌫ keep
 * or discard it.
 */
export const PageReviewBar: React.FC<{ review: TPageReview }> = (props) => {
	const { review } = props;
	const workspace = useWorkspace();
	const keep = (): void => void keepOutside(workspace, review.path);
	const discard = (): void => void workspace.undo(review.path);
	useReviewKeys(keep, discard);
	const tint = authorTint({ kind: 'outside' });
	return (
		<div
			role="status"
			aria-label="Changed outside Kioku"
			className={cn(
				'bg-card shadow-overlay flex h-10 items-center gap-2 rounded-(--radius-card) border-[0.5px] border-(--card-hairline) pr-1.5 pl-3 text-sm',
				tint.className
			)}
		>
			<span className="flex min-w-0 flex-1 items-center gap-1.5">
				<AuthorAvatar author={{ kind: 'outside' }} />
				<span className="text-foreground truncate font-medium">Changed outside Kioku</span>
			</span>
			<span className="flex shrink-0 items-center gap-1">
				<Button
					variant="bare"
					size="xs"
					className="underline-offset-2 hover:underline"
					onClick={() => workspace.openReview({ kind: 'outside', path: review.path })}
				>
					Open diff
				</Button>
				<KeepDiscard size="xs" onKeep={keep} onDiscard={discard} />
			</span>
		</div>
	);
};

/** The page with its outside change in place, its blocks through the page's own renderer, `renderPart` */
export const PageChanges: React.FC<{ review: TPageReview; renderPart: TRenderPart }> = (props) => {
	const { review, renderPart } = props;
	return (
		<div className={authorTint({ kind: 'outside' }).className}>
			<RenderedDiff
				parts={review.parts}
				changeLabel="Outside change"
				isWhole
				renderPart={renderPart}
			/>
		</div>
	);
};

/** Whether the page can show its outside change in place */
export function canShowInPlace(review: TPageReview | null): boolean {
	return (
		review != null &&
		review.before !== undefined &&
		review.after != null &&
		changeCount(review.parts) > 0
	);
}
