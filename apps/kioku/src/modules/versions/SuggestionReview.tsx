import { useFeatureState } from 'feature-react/state';
import { ArrowRight } from 'lucide-react';
import React from 'react';
import { Button, toasts } from '@/components';
import type { TChangeSet, TFileSuggestion } from '@/environment';
import { cn } from '@/lib';
import { pageTitle, useWorkspace } from '../workspace';
import { DATABASE_FILE } from '../workspace/tree';
import { ContextLines, DiffView, ProseLines } from './DiffView';
import {
	applyParts,
	changeCount,
	isViewBlock,
	noteMatches,
	propertyChanges,
	splitPage,
	type TSuggestionPart
} from './hunks';
import { useText } from './use-text';
import { SuggestionError, type VersionsCx } from './VersionsCx';
import { SchemaChanges, ViewBlockChange } from './ViewChanges';

/**
 * An agent's suggested change to one page, shown on the rendered page. With more than one change, each
 * has its own Keep and Undo.
 */
export const SuggestionReview: React.FC<TSuggestionReviewProps> = (props) => {
	const { set, file, hasPartActions = true, isCompact = false, className } = props;
	const workspace = useWorkspace();
	const sets = useFeatureState(workspace.versions.$suggestions);
	const before = useText(workspace.root, file.base, file.base);
	const after = useText(workspace.root, file.proposed, file.proposed);
	const parts = React.useMemo(
		() => (before === undefined || after === undefined ? [] : splitPage(before ?? '', after ?? '')),
		[before, after]
	);
	if (before === undefined || after === undefined) {
		return null;
	}
	if (file.operation === 'delete') {
		return (
			<div className={cn('opacity-60', className)}>
				<ProseLines text={before ?? ''} className="text-muted-foreground-1 px-3 line-through" />
			</div>
		);
	}
	if (file.operation === 'rename') {
		return (
			<div className={cn('text-foreground flex items-center gap-2 px-3', className)}>
				{pageTitle(file.path)}
				<ArrowRight className="text-muted-foreground-2 size-4" />
				{pageTitle(file.to ?? '')}
			</div>
		);
	}

	const notes = file.notes ?? [];
	// Reasons of later suggestions about the whole file, and of edits no part holds any more
	const fileNotes = unique(
		notes
			.filter((n) => n.find == null || !parts.some((p) => noteMatches(n, p, before ?? '')))
			.map((n) => n.reason)
	).filter((reason) => reason !== file.reason);
	// The diff starts from that suggestion's text, which isn't in the file until it is kept
	const builtOn = sets.find(
		(s) =>
			s.id === file.buildsOn && s.files.some((f) => f.path === file.path && f.status === 'pending')
	);
	if (builtOn != null) {
		fileNotes.unshift(`Builds on “${builtOn.title}” from ${builtOn.agent}, which waits for review`);
	}
	const noteList =
		fileNotes.length > 0 ? (
			<ul className="text-muted-foreground-1 mb-1 flex flex-col px-3 text-xs leading-snug whitespace-normal">
				{fileNotes.map((reason) => (
					<li key={reason}>{reason}</li>
				))}
			</ul>
		) : null;
	if (file.path === DATABASE_FILE || file.path.endsWith(`/${DATABASE_FILE}`)) {
		return (
			<div className={cn('text-[15px] leading-[1.55] break-words', className)}>
				{noteList}
				<SchemaChanges before={before ?? ''} after={after ?? ''} />
			</div>
		);
	}

	const hasParts = hasPartActions && changeCount(parts) > 1;
	const run = (action: () => Promise<void>): void => {
		void keepOrTell(action);
	};
	return (
		<div className={cn('text-[15px] leading-[1.55] break-words whitespace-pre-wrap', className)}>
			{noteList}
			{parts.map((part, i) => (
				<SuggestionPart
					key={`${part.kind}:${part.line}`}
					part={part}
					reasons={
						part.kind === 'same'
							? []
							: unique(
									notes.filter((n) => noteMatches(n, part, before ?? '')).map((n) => n.reason)
								).filter((reason) => reason !== file.reason)
					}
					context={
						isCompact
							? {
									isFirst: parts.slice(0, i).every((p) => p.kind === 'same'),
									isLast: i === parts.length - 1
								}
							: null
					}
					onKeep={
						hasParts && part.kind !== 'same'
							? () =>
									run(() =>
										workspace.versions.keepSuggestionPart(
											set.id,
											file.path,
											applyParts(parts, (i) => i === part.index)
										)
									)
							: null
					}
					onUndo={
						hasParts && part.kind !== 'same'
							? () =>
									run(() =>
										workspace.versions.undoSuggestionPart(
											set.id,
											file.path,
											applyParts(parts, (i) => i !== part.index)
										)
									)
							: null
					}
				/>
			))}
		</div>
	);
};

interface TSuggestionReviewProps {
	set: TChangeSet;
	file: TFileSuggestion;
	/** Keep and Undo for each change, on the page; the Changes panel keeps whole files */
	hasPartActions?: boolean;
	/** Only the lines around each change, for the Changes panel */
	isCompact?: boolean;
	className?: string;
}

const SuggestionPart: React.FC<TSuggestionPartProps> = (props) => {
	const { part, reasons, context, onKeep, onUndo } = props;
	if (part.kind === 'same') {
		// The page's properties show above it, so unchanged frontmatter needn't
		if (part.isFrontmatter === true) {
			return null;
		}
		return context != null ? (
			<ContextLines
				text={part.text}
				isFirst={context.isFirst}
				isLast={context.isLast}
				className="text-muted-foreground-1 px-3"
			/>
		) : (
			<ProseLines text={trimEnd(part.text)} className="text-foreground px-3" />
		);
	}
	return (
		<div
			role="group"
			aria-label="Suggested change"
			className="group/part relative my-0.5 flex items-start"
		>
			<div className="min-w-0 flex-1">
				{reasons.map((reason) => (
					<p
						key={reason}
						className="text-muted-foreground-1 px-3 text-xs leading-snug whitespace-normal"
					>
						{reason}
					</p>
				))}
				{part.kind === 'properties' ? (
					<PropertyChanges before={part.before} after={part.after} />
				) : isViewBlock(part.before) || isViewBlock(part.after) ? (
					<ViewBlockChange before={part.before} after={part.after} />
				) : (
					// The page's text size, not the diff's smaller one
					<DiffView before={part.before} after={part.after} className="text-[1em]" />
				)}
			</div>
			{onKeep != null && onUndo != null ? (
				<div className="flex shrink-0 gap-1 pl-2">
					<Button variant="ghost" size="xs" onClick={onUndo}>
						Undo
					</Button>
					<Button size="xs" variant="solid" onClick={onKeep}>
						Keep
					</Button>
				</div>
			) : null}
		</div>
	);
};

interface TSuggestionPartProps {
	part: TSuggestionPart;
	/** The agent's reasons for this change, when they differ from the file's */
	reasons: string[];
	/** Where an unchanged part sits, when only the lines around changes show */
	context: { isFirst: boolean; isLast: boolean } | null;
	onKeep: (() => void) | null;
	onUndo: (() => void) | null;
}

/** "Status: Reading → Done" for each property the change sets, adds or removes */
const PropertyChanges: React.FC<{ before: string; after: string }> = (props) => {
	const { before, after } = props;
	const changes = propertyChanges(before, after);
	return (
		<div className="border-attention bg-attention/15/50 flex flex-col gap-0.5 border-l-2 px-3 py-1 text-sm">
			{changes.map((change) => (
				<div key={change.name} className="flex flex-wrap items-baseline gap-1.5">
					<span className="text-muted-foreground-1">{change.name}:</span>
					{change.before != null ? (
						<span
							className={cn(
								'rounded-[2px]',
								change.after == null
									? 'bg-diff-del-wash text-diff-del line-through'
									: 'text-muted-foreground-1 line-through'
							)}
						>
							{change.before}
						</span>
					) : null}
					{change.before != null && change.after != null ? (
						<ArrowRight className="text-muted-foreground-2 size-3 self-center" />
					) : null}
					{change.after != null ? (
						<span className="bg-diff-add-wash text-diff-add rounded-[2px]">{change.after}</span>
					) : null}
				</div>
			))}
		</div>
	);
};

function unique(items: string[]): string[] {
	return [...new Set(items)];
}

function trimEnd(text: string): string {
	return text.endsWith('\n') ? text.slice(0, -1) : text;
}

/**
 * Runs a keep, telling the person why when a change couldn't be kept, such as an overlap with their edits. With
 * `onTop`, a suggestion that conflicts with another change set's kept one can be kept on top from the toast.
 */
export async function keepOrTell(
	keep: () => Promise<void>,
	onTop?: { versions: VersionsCx; set: string }
): Promise<void> {
	try {
		await keep();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		// Note: changes.rs ON_TOP_HINT
		const canKeepOnTop =
			onTop != null && error instanceof SuggestionError && message.includes('Keep it on top');
		toasts.add({
			title: "Couldn't keep a change",
			type: 'error',
			description: message,
			...(canKeepOnTop
				? {
						timeout: 0,
						actionProps: {
							children: 'Keep on top',
							onClick: () => void keepOnTop(onTop.versions, onTop.set, error.path)
						}
					}
				: {})
		});
	}
}

async function keepOnTop(versions: VersionsCx, set: string, path: string): Promise<void> {
	let isKept = true;
	await keepOrTell(async () => {
		isKept = await versions.keepSuggestionOnTop(set, path);
	});
	if (!isKept) {
		toasts.add({
			title: 'Shown against the page as it is now',
			type: 'warning',
			description:
				'It changes the same lines as what you kept, so review it again: each change shows what it would replace.'
		});
	}
}
