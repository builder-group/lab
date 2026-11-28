import { ArrowRight } from 'lucide-react';
import React from 'react';
import { cn } from '@/lib';
import { isViewBlock, propertyChanges, type TSuggestionPart } from '../versions/hunks';
import { blocksText, diffSegments, type TChangePart } from './diff-rows';
import { DiffBlocks } from './DiffView';
import { ViewBlockChange } from './ViewChanges';

/**
 * A page's change rendered like the page, after Capy's rendered Markdown diff and a shared document's suggestions:
 * new text highlighted, removed text struck through, and each changed block marked by a bar in the margin. A
 * review collapses long unchanged stretches; `isWhole` shows the whole page, with `renderSame` drawing unchanged
 * blocks through the page's own renderer. `renderAside` adds the agent's reasons above a change and
 * `renderActions` its Keep and Discard, shown on hover or focus.
 */
export const RenderedDiff: React.FC<TRenderedDiffProps> = (props) => {
	const { parts, changeLabel, isWhole = false, renderSame, renderAside, renderActions } = props;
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
						aside={renderAside?.(changeParts(segment.changes))}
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
	renderAside?: (changes: TChangePart[]) => React.ReactNode;
	renderActions?: (changes: number[]) => React.ReactNode;
}

/**
 * A changed section with Capy's 3px bar 16px left of the text: green when it only adds, red when it only removes,
 * the review accent otherwise. With actions it takes focus, so ⌘↵ and ⌘⌫ act on it.
 */
const ChangeSection: React.FC<TChangeSectionProps> = (props) => {
	const { label, mark, changes, aside, actions, children } = props;
	const hasActions = actions != null && actions !== false;
	const hasAside = aside != null && aside !== false;
	return (
		<div
			role="group"
			aria-label={label}
			data-change={mark}
			data-changes={changes.join(' ')}
			tabIndex={hasActions ? 0 : undefined}
			className={cn(
				'group/change relative my-1 flow-root rounded-sm outline-none',
				'before:absolute before:inset-y-0 before:-left-4 before:w-[3px] before:rounded-full',
				'focus-visible:outline-ring',
				mark === 'add'
					? 'before:bg-diff-add'
					: mark === 'del'
						? 'before:bg-diff-del'
						: 'before:bg-primary'
			)}
		>
			{hasAside || hasActions ? (
				<div className="mb-1 flex min-h-6 items-start gap-3 whitespace-normal">
					<div className="min-w-0 flex-1">{aside}</div>
					{hasActions ? (
						<div className="opacity-0 transition-opacity duration-100 group-focus-within/change:opacity-100 group-hover/change:opacity-100">
							{actions}
						</div>
					) : null}
				</div>
			) : null}
			{children}
		</div>
	);
};

interface TChangeSectionProps {
	label: string;
	mark: 'add' | 'del' | 'change';
	changes: number[];
	aside: React.ReactNode;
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
