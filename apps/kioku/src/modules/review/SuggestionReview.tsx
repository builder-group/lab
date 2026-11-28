import { useFeatureState } from 'feature-react/state';
import { ArrowRight } from 'lucide-react';
import React from 'react';
import type { TChangeSet, TFileSuggestion } from '@/environment';
import { relativeTime } from '@/lib';
import {
	changeCount,
	changeEnds,
	noteMatches,
	splitPage,
	type TSuggestionPart
} from '../versions/hunks';
import { DATABASE_FILE, pageTitle, useWorkspace } from '../workspace';
import type { TAuthor } from './authors';
import { ChangeActions, ChangeReasons, KeepDiscard } from './ChangeActions';
import type { TChangePart } from './diff-rows';
import { RenderedDiff } from './RenderedDiff';
import { changeReasons, suggestionActions, unique, useReviewKeys } from './review-actions';
import type { TReviewItem } from './review-items';
import { BylineText, PageMarkdownContext, PageSnapshot, ReviewFrame } from './ReviewFrame';
import { SourceDiff } from './SourceDiff';
import { lineCounts, useTexts } from './use-review-data';
import type { TReviewSettings } from './use-review-settings';
import { SchemaChanges } from './ViewChanges';

/**
 * An agent's suggestion for one file: the agent and its reasons like a GitHub review, then the change, which is
 * kept or discarded as a whole or, with more than one, change by change
 */
export const SuggestionReview: React.FC<TSuggestionReviewProps> = (props) => {
	const { set, file, item, settings } = props;
	const workspace = useWorkspace();
	const renderMarkdown = React.use(PageMarkdownContext);
	const [before, after] = useTexts(item.before, item.after, item.revision);
	const parts = React.useMemo(
		() => (before === undefined || after === undefined ? [] : splitPage(before ?? '', after ?? '')),
		[before, after]
	);
	const author: TAuthor = { kind: 'agent', name: set.agent, session: set.session };
	const count = changeCount(parts);
	const isSchema = file.path === DATABASE_FILE || file.path.endsWith(`/${DATABASE_FILE}`);

	// MARK: - Actions

	const actions = suggestionActions(workspace, set, file, parts);
	const keepOrDiscard = (isKeep: boolean, changes: number[] | null): void => {
		if (changes != null && actions.hasPartActions) {
			void (isKeep ? actions.keepParts(changes) : actions.discardParts(changes));
		} else {
			void (isKeep ? actions.keep() : actions.discard());
		}
	};
	useReviewKeys(
		(changes) => keepOrDiscard(true, changes),
		(changes) => keepOrDiscard(false, changes)
	);
	const partActions = (changes: number[]): React.ReactNode =>
		actions.hasPartActions ? (
			<ChangeActions
				onKeep={() => void actions.keepParts(changes)}
				onDiscard={() => void actions.discardParts(changes)}
			/>
		) : null;

	// MARK: - Reasons

	const notes = file.notes ?? [];
	// Reasons of later suggestions about the whole file, and of edits no change holds any more
	const fileReasons = unique(
		notes
			.filter((n) => n.find == null || !parts.some((p) => noteMatches(n, p, before ?? '')))
			.map((n) => n.reason)
	).filter((reason) => reason !== file.reason);
	const partReasons = (changes: TChangePart[]): string[] =>
		changeReasons(file, before ?? '', changes, null);
	const builtOn = useBuiltOn(set, file);

	// MARK: - UI

	const verb = `${VERBS[file.operation](count)} · ${relativeTime(set.updated * 1000)}`;
	const isPage = file.path.endsWith('.md') && file.operation !== 'rename';
	const diff = (
		<RenderedDiff
			parts={parts}
			changeLabel="Suggested change"
			isWhole={isPage}
			isScrolledToFirst={isPage}
			renderSame={
				isPage && renderMarkdown != null
					? (markdown) => renderMarkdown(file.path, markdown)
					: undefined
			}
			reasonsFor={partReasons}
			renderActions={partActions}
		/>
	);
	return (
		<ReviewFrame
			authors={[author]}
			settings={settings}
			counts={
				before === undefined || after === undefined ? null : lineCounts(before ?? '', after ?? '')
			}
			actions={
				<KeepDiscard onKeep={() => void actions.keep()} onDiscard={() => void actions.discard()} />
			}
			byline={
				<BylineText author={author} verb={verb}>
					{/* The set's title is usually its first reason, so it isn't said twice */}
					{set.title !== file.reason ? <p className="font-medium">{set.title}</p> : null}
					<p>{file.reason}</p>
					{builtOn != null ? (
						<p className="text-muted-foreground-1 mt-1">
							Builds on “{builtOn.title}” from {builtOn.agent}, which waits for review
						</p>
					) : null}
					{fileReasons.map((reason) => (
						<p key={reason} className="text-muted-foreground-1 mt-1">
							{reason}
						</p>
					))}
				</BylineText>
			}
		>
			{file.operation === 'rename' ? (
				<p className="text-foreground mb-4 flex items-center gap-2 text-base">
					{pageTitle(file.path)}
					<ArrowRight className="text-muted-foreground-2 size-4" />
					<span className="bg-diff-add-emphasis rounded-sm px-0.5">{pageTitle(file.to ?? '')}</span>
				</p>
			) : null}
			{before === undefined || after === undefined ? null : settings.mode === 'source' ? (
				<SourceDiff<TChangePart>
					path={file.path}
					before={before}
					after={after}
					diffStyle={settings.diffStyle}
					annotations={sourceAnnotations(parts, (part) =>
						actions.hasPartActions || partReasons([part]).length > 0 ? part : null
					)}
					renderAnnotation={(annotation) => (
						<div className="flex items-start gap-3 px-3 py-2 font-sans">
							<div className="min-w-0 flex-1">
								<ChangeReasons reasons={partReasons([annotation.metadata])} />
							</div>
							{partActions([annotation.metadata.index])}
						</div>
					)}
				/>
			) : isSchema ? (
				<SchemaChanges before={before ?? ''} after={after ?? ''} />
			) : count === 0 && file.operation === 'rename' ? null : isPage ? (
				<PageSnapshot path={file.path} text={after ?? before}>
					{diff}
				</PageSnapshot>
			) : (
				diff
			)}
		</ReviewFrame>
	);
};

interface TSuggestionReviewProps {
	set: TChangeSet;
	file: TFileSuggestion;
	item: TReviewItem;
	settings: TReviewSettings;
}

const VERBS: Record<TFileSuggestion['operation'], (count: number) => string> = {
	edit: (count) => (count > 1 ? `suggested ${count} changes` : 'suggested a change'),
	create: () => 'suggested this page',
	rename: () => 'suggested renaming it',
	delete: () => 'suggested deleting it'
};

/** The other change set this suggestion's diff starts from, while that one still waits for review */
function useBuiltOn(set: TChangeSet, file: TFileSuggestion): TChangeSet | null {
	const workspace = useWorkspace();
	const sets = useFeatureState(workspace.versions.$suggestions);
	return (
		sets.find(
			(s) =>
				s.id === file.buildsOn &&
				s.id !== set.id &&
				s.files.some((f) => f.path === file.path && f.status === 'pending')
		) ?? null
	);
}

/** Below the end of each change that `pick` returns something for, in the line diff */
function sourceAnnotations<T>(
	parts: TSuggestionPart[],
	pick: (part: TChangePart) => T | null
): { side: 'additions' | 'deletions'; lineNumber: number; metadata: T }[] {
	const ends = changeEnds(parts);
	return parts.flatMap((part) => {
		if (part.kind === 'same') {
			return [];
		}
		const metadata = pick(part);
		const end = ends.get(part.index);
		return metadata == null || end == null
			? []
			: [{ side: end.side, lineNumber: end.line, metadata }];
	});
}
