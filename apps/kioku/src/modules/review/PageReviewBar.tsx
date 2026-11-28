import { useCompute } from 'feature-react/state';
import React from 'react';
import { Button } from '@/components';
import type { TChangeSet, TFileSuggestion } from '@/environment';
import { cn } from '@/lib';
import { changeCount, splitPage, type TSuggestionPart } from '../versions/hunks';
import { pageTitle, useWorkspace } from '../workspace';
import { AuthorAvatar } from './AuthorAvatar';
import type { TAuthor } from './authors';
import { ChangeActions, ChangeReasons, KeepDiscard } from './ChangeActions';
import { RenderedDiff } from './RenderedDiff';
import {
	changeReasons,
	keepOutside,
	suggestionActions,
	useReviewKeys,
	type TSuggestionActions
} from './review-actions';
import { useTexts } from './use-review-data';

/**
 * What waits for review on a page: an agent's suggestion, or a change made outside Kioku. The texts are
 * `undefined` while they load.
 */
export type TPageReview =
	| (TPageTexts & {
			kind: 'suggestion';
			set: TChangeSet;
			file: TFileSuggestion;
			actions: TSuggestionActions;
	  })
	| (TPageTexts & { kind: 'outside' });

interface TPageTexts {
	path: string;
	before: string | null | undefined;
	after: string | null | undefined;
	parts: TSuggestionPart[];
}

/** A page's review, following the changes poll; an outside change comes first, since it locks the page */
export function usePageReview(path: string): TPageReview | null {
	const workspace = useWorkspace();
	const outside = useCompute(
		workspace.versions.$outside,
		(list) => list.find((c) => c.path === path) ?? null,
		[path]
	);
	const suggestion = useCompute(
		workspace.versions.$pendingSuggestions,
		(list) => list.find((s) => s.file.path === path) ?? null,
		[path]
	);
	const [before, after] = useTexts(
		outside?.base ?? suggestion?.file.base ?? null,
		outside != null ? `disk:${path}` : (suggestion?.file.proposed ?? null),
		outside != null
			? `${outside.base}:${outside.id}`
			: `${suggestion?.file.base}:${suggestion?.file.proposed}`
	);
	const parts = React.useMemo(
		() => (before === undefined || after === undefined ? [] : splitPage(before ?? '', after ?? '')),
		[before, after]
	);
	if (outside != null) {
		return { kind: 'outside', path, before, after, parts };
	}
	if (suggestion == null) {
		return null;
	}
	const { set, file } = suggestion;
	return {
		kind: 'suggestion',
		path,
		before,
		after,
		parts,
		set,
		file,
		actions: suggestionActions(workspace, set, file, parts)
	};
}

/**
 * The slim bar on top of a page with a change waiting, like a shared document's suggestions: who suggests how
 * many changes and why, Keep and Discard for all of them, the review with its Source, and Edit page to keep
 * writing on the page as it is on disk while the suggestion waits. ⌘↵ and ⌘⌫ keep or discard the focused change,
 * or all of them.
 */
export const PageReviewBar: React.FC<TPageReviewBarProps> = (props) => {
	const { review, isEditing, onEditingChange, className } = props;
	const workspace = useWorkspace();
	const count = changeCount(review.parts);

	const keep = (changes: number[] | null): void => {
		if (review.kind === 'outside') {
			void keepOutside(workspace, review.path);
		} else if (changes != null && review.actions.hasPartActions && !isEditing) {
			void review.actions.keepParts(changes);
		} else {
			void review.actions.keep();
		}
	};
	const discard = (changes: number[] | null): void => {
		if (review.kind === 'outside') {
			void workspace.undo(review.path);
		} else if (changes != null && review.actions.hasPartActions && !isEditing) {
			void review.actions.discardParts(changes);
		} else {
			void review.actions.discard();
		}
	};
	useReviewKeys(keep, discard);

	const author: TAuthor =
		review.kind === 'outside' ? { kind: 'outside' } : { kind: 'agent', name: review.set.agent };
	const target =
		review.kind === 'outside'
			? { kind: 'outside' as const, path: review.path }
			: { kind: 'suggestion' as const, set: review.set.id, path: review.path };
	return (
		<div
			role="status"
			aria-label={
				review.kind === 'outside' ? 'Changed outside Kioku' : `Suggested by ${review.set.agent}`
			}
			className={cn(
				'bg-card shadow-card flex h-10 items-center gap-2 rounded-(--radius-card) border-[0.5px] border-(--card-hairline) pr-1.5 pl-3 text-sm',
				className
			)}
		>
			<span className="flex min-w-0 flex-1 items-center gap-1.5">
				<AuthorAvatar author={author} hasTooltip />
				{review.kind === 'outside' ? (
					<>
						<span className="text-foreground shrink-0 font-medium">Changed outside Kioku</span>
						<span className="text-muted-foreground-1 truncate">
							· read-only until you review it
						</span>
					</>
				) : (
					<>
						<span className="text-foreground shrink-0 font-medium">{review.set.agent}</span>
						<span className="text-muted-foreground-1 shrink-0">
							{suggestionWords(review, count)}
						</span>
						<span className="text-muted-foreground-2 truncate" title={review.set.title}>
							· {review.set.title}
						</span>
					</>
				)}
			</span>
			<span className="flex shrink-0 items-center gap-1">
				<Button variant="ghost" size="xs" onClick={() => workspace.openReview(target)}>
					Review
				</Button>
				{onEditingChange != null ? (
					<Button variant="ghost" size="xs" onClick={() => onEditingChange(!isEditing)}>
						{isEditing ? 'Show changes' : 'Edit page'}
					</Button>
				) : null}
				<KeepDiscard
					size="xs"
					isAll={count > 1}
					onKeep={() => keep(null)}
					onDiscard={() => discard(null)}
				/>
			</span>
		</div>
	);
};

interface TPageReviewBarProps {
	review: TPageReview;
	isEditing: boolean;
	/** Switches between the changes and the page as it is on disk; `null` when only one of them can show */
	onEditingChange: ((isEditing: boolean) => void) | null;
	className?: string;
}

/** "suggests 3 changes", counted once the texts load */
function suggestionWords(
	review: Extract<TPageReview, { kind: 'suggestion' }>,
	count: number
): string {
	const { file } = review;
	const isLoaded = review.before !== undefined && review.after !== undefined;
	switch (file.operation) {
		case 'create':
			return 'suggests this page';
		case 'delete':
			return 'suggests deleting this page';
		case 'rename':
			return `suggests renaming it to ${pageTitle(file.to ?? '')}`;
		case 'edit':
			return !isLoaded || count <= 1 ? 'suggests a change' : `suggests ${count} changes`;
	}
}

/**
 * The page with its waiting change in place: unchanged blocks through the page's own renderer, `renderSame`, and
 * each change marked with the agent's reason beside it and, with more than one, its own Keep and Discard on hover
 */
export const PageChanges: React.FC<TPageChangesProps> = (props) => {
	const { review, renderSame } = props;
	if (review.kind === 'outside') {
		return (
			<RenderedDiff
				parts={review.parts}
				changeLabel="Outside change"
				isWhole
				renderSame={renderSame}
			/>
		);
	}
	const { set, file, actions } = review;
	const author: TAuthor = { kind: 'agent', name: set.agent };
	// The bar says the set's title, so a reason that only repeats it isn't said again
	const fallback = file.reason !== set.title ? file.reason : null;
	return (
		<RenderedDiff
			parts={review.parts}
			changeLabel="Suggested change"
			isWhole
			renderSame={renderSame}
			renderAside={(changes) => (
				<ChangeReasons
					author={author}
					reasons={changeReasons(file, review.before ?? '', changes, fallback)}
				/>
			)}
			renderActions={(changes) =>
				actions.hasPartActions ? (
					<ChangeActions
						onKeep={() => void actions.keepParts(changes)}
						onDiscard={() => void actions.discardParts(changes)}
					/>
				) : null
			}
		/>
	);
};

interface TPageChangesProps {
	review: TPageReview;
	renderSame: (markdown: string) => React.ReactNode;
}

/** Whether the page can show its change in place: an edit whose base is the page as it is on disk */
export function canShowInPlace(review: TPageReview | null, disk: string | null): boolean {
	if (review == null || review.before === undefined || review.after === undefined) {
		return false;
	}
	if (review.kind === 'outside') {
		return review.after != null && changeCount(review.parts) > 0;
	}
	const isEdit = review.file.operation === 'edit' || review.file.operation === 'delete';
	return isEdit && review.before === disk && changeCount(review.parts) > 0;
}
