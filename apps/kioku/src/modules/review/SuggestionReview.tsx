import { useFeatureState } from 'feature-react/state';
import { ArrowRight } from 'lucide-react';
import React from 'react';
import { Button } from '@/components';
import type { TChangeSet, TFileSuggestion } from '@/environment';
import { relativeTime } from '@/lib';
import {
	applyParts,
	changeCount,
	changeEnds,
	noteMatches,
	splitPage,
	type TSuggestionPart
} from '../versions/hunks';
import { DATABASE_FILE, pageTitle, useWorkspace } from '../workspace';
import { AuthorAvatar } from './AuthorAvatar';
import type { TAuthor } from './authors';
import { keepOrTell } from './keep-or-tell';
import { RenderedDiff } from './RenderedDiff';
import type { TReviewItem } from './review-items';
import { ReviewComment, ReviewFrame } from './ReviewFrame';
import { SourceDiff } from './SourceDiff';
import { lineCounts, useTexts } from './use-review-data';
import type { TReviewSettings } from './use-review-settings';
import { SchemaChanges } from './ViewChanges';

/**
 * An agent's suggestion for one file: the agent and its reasons like a GitHub review, then the change, which is
 * kept or undone as a whole or, with more than one, change by change
 */
export const SuggestionReview: React.FC<TSuggestionReviewProps> = (props) => {
	const { set, file, item, settings } = props;
	const workspace = useWorkspace();
	const { versions } = workspace;
	const [before, after] = useTexts(item.before, item.after, item.revision);
	const parts = React.useMemo(
		() => (before === undefined || after === undefined ? [] : splitPage(before ?? '', after ?? '')),
		[before, after]
	);
	const author: TAuthor = { kind: 'agent', name: set.agent };
	const count = changeCount(parts);
	const isSchema = file.path === DATABASE_FILE || file.path.endsWith(`/${DATABASE_FILE}`);

	// MARK: - Actions

	const keepFile = (): void =>
		void keepOrTell(() => versions.keepSuggestion(set.id, [file.path]), {
			versions,
			set: set.id
		});
	const undoFile = (): void => void versions.undoSuggestion(set.id, [file.path]);
	// With one change, the file's Keep and Undo are enough
	const hasPartActions = count > 1 && file.operation === 'edit';
	const partActions = (part: TChangePart): React.ReactNode =>
		hasPartActions ? (
			<PartActions
				onKeep={() =>
					void keepOrTell(() =>
						versions.keepSuggestionPart(
							set.id,
							file.path,
							applyParts(parts, (i) => i === part.index)
						)
					)
				}
				onUndo={() =>
					void keepOrTell(() =>
						versions.undoSuggestionPart(
							set.id,
							file.path,
							applyParts(parts, (i) => i !== part.index)
						)
					)
				}
			/>
		) : null;

	// MARK: - Reasons

	const notes = file.notes ?? [];
	const partReasons = (part: TChangePart): string[] =>
		unique(notes.filter((n) => noteMatches(n, part, before ?? '')).map((n) => n.reason)).filter(
			(reason) => reason !== file.reason
		);
	// Reasons of later suggestions about the whole file, and of edits no change holds any more
	const fileReasons = unique(
		notes
			.filter((n) => n.find == null || !parts.some((p) => noteMatches(n, p, before ?? '')))
			.map((n) => n.reason)
	).filter((reason) => reason !== file.reason);
	const builtOn = useBuiltOn(set, file);

	// MARK: - UI

	const verb = `${VERBS[file.operation](count)} · ${relativeTime(set.updated * 1000)}`;
	return (
		<ReviewFrame
			path={file.path}
			settings={settings}
			status={item.status}
			counts={
				before === undefined || after === undefined ? null : lineCounts(before ?? '', after ?? '')
			}
			actions={
				<>
					<Button variant="ghost" onClick={undoFile}>
						Undo
					</Button>
					<Button variant="solid" intent="accent" onClick={keepFile}>
						Keep
					</Button>
				</>
			}
			comment={
				<ReviewComment authors={[author]} verb={verb}>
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
				</ReviewComment>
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
						hasPartActions || partReasons(part).length > 0 ? part : null
					)}
					renderAnnotation={(annotation) => (
						<div className="flex items-start gap-3 px-3 py-2 font-sans">
							<PartReasons author={author} reasons={partReasons(annotation.metadata)} />
							{partActions(annotation.metadata)}
						</div>
					)}
				/>
			) : isSchema ? (
				<SchemaChanges before={before ?? ''} after={after ?? ''} />
			) : count === 0 && file.operation === 'rename' ? null : (
				<RenderedDiff
					parts={parts}
					changeLabel="Suggested change"
					renderAside={(part) => {
						const reasons = partReasons(part);
						const actions = partActions(part);
						return reasons.length > 0 || actions != null ? (
							<div className="mb-1 flex items-start gap-3 whitespace-normal">
								<PartReasons author={author} reasons={reasons} />
								{actions}
							</div>
						) : null;
					}}
				/>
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

type TChangePart = Exclude<TSuggestionPart, { kind: 'same' }>;

const VERBS: Record<TFileSuggestion['operation'], (count: number) => string> = {
	edit: (count) => (count > 1 ? `suggested ${count} changes` : 'suggested a change'),
	create: () => 'suggested this page',
	rename: () => 'suggested renaming it',
	delete: () => 'suggested deleting it'
};

/** The agent's reasons for one change, like a comment on a line in a GitHub review */
const PartReasons: React.FC<{ author: TAuthor; reasons: string[] }> = (props) => {
	const { author, reasons } = props;
	if (!reasons.length) {
		return <span className="flex-1" />;
	}
	return (
		<div className="text-muted-foreground-1 flex min-w-0 flex-1 items-start gap-1.5 text-sm leading-snug">
			<AuthorAvatar author={author} className="mt-0.5" />
			<div className="min-w-0">
				{reasons.map((reason) => (
					<p key={reason}>{reason}</p>
				))}
			</div>
		</div>
	);
};

const PartActions: React.FC<{ onKeep: () => void; onUndo: () => void }> = (props) => {
	const { onKeep, onUndo } = props;
	return (
		<div className="flex shrink-0 gap-1">
			<Button variant="ghost" size="xs" onClick={onUndo}>
				Undo
			</Button>
			<Button size="xs" variant="solid" onClick={onKeep}>
				Keep
			</Button>
		</div>
	);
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

function unique(items: string[]): string[] {
	return [...new Set(items)];
}
