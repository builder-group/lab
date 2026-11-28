import { ArrowRight } from 'lucide-react';
import React from 'react';
import { cn } from '@/lib';
import { isViewBlock, propertyChanges, type TSuggestionPart } from '../versions/hunks';
import { ChangeReasons } from './ChangeActions';
import { blocksText, diffSegments, type TChangePart } from './diff-rows';
import { DiffBlocks } from './DiffView';
import { ViewBlockChange } from './ViewChanges';

/**
 * A page's change rendered like the page, after Capy's rendered Markdown diff and a shared document's suggestions:
 * new text highlighted, removed text struck through, and each changed block marked by a bar in the margin. A
 * review collapses long unchanged stretches; `isWhole` shows the whole page, with `renderSame` drawing unchanged
 * blocks through the page's own renderer. `reasonsFor` gives the agent's reasons, shown above a change, and
 * `renderActions` its Keep and Discard, shown on hover or focus at its top right.
 */
export const RenderedDiff: React.FC<TRenderedDiffProps> = (props) => {
	const { parts, changeLabel, isWhole = false, renderSame, reasonsFor, renderActions } = props;
	const segments = React.useMemo(() => diffSegments(parts, isWhole), [parts, isWhole]);
	const changeParts = (indexes: number[]): TChangePart[] =>
		parts.filter((p): p is TChangePart => p.kind !== 'same' && indexes.includes(p.index));
	return (
		<div className="text-[16px] leading-[1.5] break-words whitespace-pre-wrap">
			{segments.map((segment, i) => {
				if (segment.kind === 'same') {
					const text = blocksText(segment.blocks);
					return renderSame != null && text.trim() !== '' ? (
						// Unchanged stretches have no identity beyond their order
						// eslint-disable-next-line @eslint-react/no-array-index-key
						<React.Fragment key={`same:${i}`}>{renderSame(text)}</React.Fragment>
					) : (
						// eslint-disable-next-line @eslint-react/no-array-index-key
						<DiffBlocks key={`same:${i}`} blocks={segment.blocks} />
					);
				}
				return (
					<ChangeSection
						key={`change:${segment.changes.join(',')}`}
						label={changeLabel}
						mark={segment.mark}
						changes={segment.changes}
						reasons={reasonsFor?.(changeParts(segment.changes)) ?? []}
						actions={renderActions?.(segment.changes)}
					>
						<DiffBlocks
							blocks={segment.blocks}
							renderPart={(part) => <ChangeContent part={part} />}
						/>
					</ChangeSection>
				);
			})}
		</div>
	);
};

interface TRenderedDiffProps {
	parts: TSuggestionPart[];
	/** Names each change for assistive tech, such as "Suggested change" */
	changeLabel: string;
	/** Every unchanged line, for the page itself, rather than only those next to a change */
	isWhole?: boolean;
	renderSame?: (markdown: string) => React.ReactNode;
	reasonsFor?: (changes: TChangePart[]) => string[];
	renderActions?: (changes: number[]) => React.ReactNode;
}

/**
 * A changed section with Capy's 3px bar 16px left of the text, as tall as its blocks: green when it only adds, red
 * when it only removes, the suggestion purple otherwise. The agent's reasons go above the blocks, and Keep and
 * Discard float at the top right on hover, so a change without reasons has no empty row. With actions it takes
 * focus, so ⌘↵ and ⌘⌫ act on it.
 */
const ChangeSection: React.FC<TChangeSectionProps> = (props) => {
	const { label, mark, changes, reasons, actions, children } = props;
	const hasActions = actions != null && actions !== false;
	return (
		<div
			role="group"
			aria-label={label}
			data-change={mark}
			data-changes={changes.join(' ')}
			tabIndex={hasActions ? 0 : undefined}
			className="group/change focus-visible:outline-ring relative my-1 flow-root rounded-sm outline-none"
		>
			<ChangeReasons reasons={reasons} className={cn('mb-1', hasActions && 'pr-40')} />
			<div
				className={cn(
					'relative before:absolute before:inset-y-0 before:-left-4 before:w-[3px] before:rounded-full',
					mark === 'add'
						? 'before:bg-diff-add'
						: mark === 'del'
							? 'before:bg-diff-del'
							: 'before:bg-suggestion'
				)}
			>
				{children}
			</div>
			{hasActions ? (
				<div className="bg-card shadow-overlay absolute top-0 right-0 z-10 rounded-md p-0.5 whitespace-normal opacity-0 transition-opacity duration-100 group-focus-within/change:opacity-100 group-hover/change:opacity-100">
					{actions}
				</div>
			) : null}
		</div>
	);
};

interface TChangeSectionProps {
	label: string;
	mark: 'add' | 'del' | 'change';
	changes: number[];
	reasons: string[];
	actions: React.ReactNode;
	children: React.ReactNode;
}

/** A change that reads in words: the page's properties, or a database view block */
const ChangeContent: React.FC<{ part: TChangePart }> = (props) => {
	const { part } = props;
	if (part.kind === 'properties') {
		return <PropertyChanges before={part.before} after={part.after} />;
	}
	if (isViewBlock(part.before) || isViewBlock(part.after)) {
		return <ViewBlockChange before={part.before} after={part.after} />;
	}
	return null;
};

/** "Status: Reading → Done" for each property the change sets, adds or removes */
const PropertyChanges: React.FC<{ before: string; after: string }> = (props) => {
	const { before, after } = props;
	const changes = propertyChanges(before, after);
	return (
		<div className="flex flex-col gap-0.5 py-0.5 text-sm whitespace-normal">
			{changes.map((change) => (
				<div key={change.name} className="flex flex-wrap items-baseline gap-1.5">
					<span className="text-muted-foreground-1">{change.name}:</span>
					{change.before != null ? (
						<del
							className={cn(
								'line-through',
								change.after == null
									? 'text-diff-del decoration-diff-del/70'
									: 'text-muted-foreground-1'
							)}
						>
							{change.before}
						</del>
					) : null}
					{change.before != null && change.after != null ? (
						<ArrowRight className="text-muted-foreground-2 size-3 self-center" />
					) : null}
					{change.after != null ? (
						<span className="bg-diff-add-emphasis rounded-sm">{change.after}</span>
					) : null}
				</div>
			))}
		</div>
	);
};
