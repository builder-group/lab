import { useCompute } from 'feature-react/state';
import React from 'react';
import { BAR_PRIORITY, Button, CloudAlertIcon, FloatingBar, FloatingBarLead } from '@/components';
import { useWorkspace } from '../../workspace';
import { ActorMark } from '../ActorMark';
import { authorTint } from '../authors';
import { KeepDiscard } from '../changes/ChangeActions';
import { discardOutside, keepOutside, useReviewKeys } from '../changes/review-actions';
import { changeCount, type TPart } from '../diff/parts';
import { RenderedDiff, type TRenderPart } from '../diff/RenderedDiff';
import { useChangeParts } from '../use-review-data';

/**
 * A page's change made outside Kioku, which keeps the page read-only until the person keeps or discards it, in
 * parts as Rust splits it, `undefined` while they load
 */
export interface TPageReview {
	path: string;
	parts: TPart[] | undefined;
	/** The outside change deleted the page */
	isDeleted: boolean;
}

/** A page's outside change, following the changes poll */
export function usePageReview(path: string): TPageReview | null {
	const workspace = useWorkspace();
	const outside = useCompute(
		workspace.versions.$outside,
		(list) => list.find((c) => c.path === path) ?? null,
		[path]
	);
	const change = useChangeParts(outside != null ? path : null, `${outside?.base}:${outside?.id}`);
	return outside == null
		? null
		: { path, parts: change?.parts, isDeleted: outside.state === 'deleted' };
}

/**
 * The floating bar of a page changed outside Kioku: who, Open diff, and Discard and Keep. It has no ×, since the page
 * stays read-only until the change is kept or discarded. ⌘↵ and ⌘⌫ keep or discard it.
 */
export const PageReviewBar: React.FC<{ review: TPageReview }> = (props) => {
	const { review } = props;
	const workspace = useWorkspace();
	const keep = (): void => void keepOutside(workspace, review.path);
	const discard = (): void => void discardOutside(workspace, review.path);
	useReviewKeys(keep, discard);
	return (
		<FloatingBar label="Changed outside Kioku" priority={BAR_PRIORITY.outside}>
			<FloatingBarLead>
				<ActorMark author={{ kind: 'outside' }} />
				<span className="text-base-content truncate font-medium">Changed outside Kioku</span>
			</FloatingBarLead>
			<Button
				variant="ghost"
				size="xs"
				className="shrink-0"
				onClick={() => workspace.tabs.openReview({ kind: 'outside', path: review.path })}
			>
				Open diff
			</Button>
			<KeepDiscard size="xs" onKeep={keep} onDiscard={discard} />
		</FloatingBar>
	);
};

/**
 * The floating bar of a page changed on this Mac and on another device in ways that don't merge, while the sync waits
 * for the person: Choose opens both sides in the Versions tab
 */
export const PageConflictBar: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const isInConflict = useCompute(
		workspace.sync.$conflicts,
		(conflicts) => conflicts?.files.some((file) => file.path === path) === true,
		[path]
	);
	if (!isInConflict) {
		return null;
	}
	return (
		<FloatingBar label="Changed on both devices" priority={BAR_PRIORITY.conflict}>
			<FloatingBarLead>
				<CloudAlertIcon className="text-error-ink size-(--icon-base) shrink-0" />
				<span className="text-base-content truncate font-medium">Changed on both devices</span>
			</FloatingBarLead>
			<Button
				variant="solid"
				intent="primary"
				size="xs"
				className="ml-1 shrink-0"
				onClick={() => workspace.tabs.openReview({ kind: 'conflict', path })}
			>
				Choose
			</Button>
		</FloatingBar>
	);
};

/** The page with its outside change in place, its blocks through the page's own renderer, `renderPart` */
export const PageChanges: React.FC<{ review: TPageReview; renderPart: TRenderPart }> = (props) => {
	const { review, renderPart } = props;
	return (
		<div className={authorTint({ kind: 'outside' }).className}>
			<RenderedDiff
				parts={review.parts ?? []}
				changeLabel="Outside change"
				renderPart={renderPart}
			/>
		</div>
	);
};

/** Whether the page can show its outside change in place */
export function canShowInPlace(review: TPageReview | null): boolean {
	return review?.parts !== undefined && !review.isDeleted && changeCount(review.parts) > 0;
}
