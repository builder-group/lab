import { ArrowRight } from 'lucide-react';
import React from 'react';
import { cn } from '@/lib';
import { isViewBlock, propertyChanges, type TSuggestionPart } from '../versions/hunks';
import { DiffView, UnchangedText } from './DiffView';
import { ViewBlockChange } from './ViewChanges';

/**
 * A page's change rendered like the page, after Capy's rendered Markdown diff: unchanged text as on the page with
 * long stretches collapsed, and each change in a section marked by a bar in the margin. `renderAside` adds the
 * agent's reasons and the change's actions above it.
 */
export const RenderedDiff: React.FC<TRenderedDiffProps> = (props) => {
	const { parts, changeLabel, renderAside } = props;
	return (
		<div className="text-[16px] leading-[1.5] break-words whitespace-pre-wrap">
			{parts.map((part, i) =>
				part.kind === 'same' ? (
					// The page's properties show above it, so unchanged frontmatter needn't
					part.isFrontmatter === true ? null : (
						<UnchangedText
							key={`same:${part.line}`}
							text={part.text}
							isFirst={parts.slice(0, i).every((p) => p.kind === 'same')}
							isLast={parts.slice(i + 1).every((p) => p.kind === 'same')}
						/>
					)
				) : (
					<ChangeSection
						key={`${part.kind}:${part.line}`}
						label={changeLabel}
						kind={part.before === '' ? 'add' : part.after === '' ? 'del' : 'change'}
					>
						{renderAside?.(part)}
						<ChangeContent part={part} />
					</ChangeSection>
				)
			)}
		</div>
	);
};

interface TRenderedDiffProps {
	parts: TSuggestionPart[];
	/** Names each change for assistive tech, such as "Suggested change" */
	changeLabel: string;
	renderAside?: (part: Exclude<TSuggestionPart, { kind: 'same' }>) => React.ReactNode;
}

/** A change with Capy's 3px bar 16px left of the text: green when it adds, red when it removes, amber otherwise */
export const ChangeSection: React.FC<TChangeSectionProps> = (props) => {
	const { label, kind, children } = props;
	return (
		<div
			role="group"
			aria-label={label}
			data-change={kind}
			className={cn(
				'group/change relative my-1 flow-root',
				'before:absolute before:inset-y-0 before:-left-4 before:w-[3px] before:rounded-full',
				kind === 'add'
					? 'before:bg-diff-add'
					: kind === 'del'
						? 'before:bg-diff-del'
						: 'before:bg-warning-fg'
			)}
		>
			{children}
		</div>
	);
};

interface TChangeSectionProps {
	label: string;
	kind: 'add' | 'del' | 'change';
	children: React.ReactNode;
}

const ChangeContent: React.FC<{ part: Exclude<TSuggestionPart, { kind: 'same' }> }> = (props) => {
	const { part } = props;
	if (part.kind === 'properties') {
		return <PropertyChanges before={part.before} after={part.after} />;
	}
	if (isViewBlock(part.before) || isViewBlock(part.after)) {
		return <ViewBlockChange before={part.before} after={part.after} />;
	}
	// The page's text size, not the diff's smaller one
	return <DiffView before={part.before} after={part.after} className="text-[1em]" />;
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
						<span
							className={cn(
								'rounded-sm',
								change.after == null
									? 'bg-diff-del-emphasis decoration-diff-del/50 line-through'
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
						<span className="bg-diff-add-emphasis rounded-sm">{change.after}</span>
					) : null}
				</div>
			))}
		</div>
	);
};
