import React from 'react';
import { ArrowRightIcon, Button } from '@/components';
import { cn } from '@/lib';
import { usePageFile } from '../../workspace';
import { authorTint, type TAuthor } from '../authors';
import { usePageBlocks } from '../use-review-data';
import {
	blocksText,
	diffSegments,
	isWordless,
	sideText,
	wordsPart,
	type TChangePart,
	type TDiffBlock
} from './diff-rows';
import { REMOVED_BLOCKS, REMOVED_MARKER, removedLabel } from './page-marks';
import { propertyChanges, type TPart } from './parts';
import { ViewBlockChange } from './ViewChanges';

/**
 * A page's change shown whole as the page is now, through the page's own renderer, `renderPart`, with what changed
 * highlighted in it: new words highlighted, removed words struck through, blocks that only changed their
 * formatting labeled "Changed" and removed blocks as a marker that shows them on a click (see `pageMarkDecorations`).
 * Each changed section holds the page's top-level blocks with lines in the change, as the crate reads the page, and
 * has a bar in the margin. `renderActions` gives a change its own actions, shown on hover or focus in the margin on
 * its right. A new page, `isNew`, reads as the page with only the bar beside it, as VS Code opens a new file and
 * Notion shows a version, since every word of it would be highlighted and the header already says it was created.
 */
export const RenderedDiff: React.FC<TRenderedDiffProps> = (props) => {
	const {
		parts,
		changeLabel,
		isNew = false,
		isScrolledToFirst = false,
		renderPart,
		renderActions
	} = props;
	const read = usePageBlocks(parts);
	const segments = React.useMemo(
		() => (read == null ? null : diffSegments(read.parts, read.blocks)),
		[read]
	);
	const authors = React.useMemo(() => partAuthors(read?.parts ?? []), [read]);
	const rootRef = React.useRef<HTMLDivElement>(null);
	useScrollToFirstChange(rootRef, isScrolledToFirst && segments != null);
	if (segments == null) {
		return null;
	}
	return (
		// A page as it was shows no placeholders: an empty list item is a bullet, not "List", since nobody types here
		<div
			ref={rootRef}
			className="text-(length:--content-body) leading-(--content-line) break-words whitespace-pre-wrap [&_.kk-line[data-placeholder]]:before:content-none!"
		>
			{segments.map((segment, i) => {
				if (segment.kind === 'same') {
					const text = blocksText(segment.blocks);
					return text.trim() === '' ? null : (
						// Unchanged stretches have no identity beyond their order
						// eslint-disable-next-line @eslint-react/no-array-index-key
						<React.Fragment key={`same:${i}`}>{renderPart(text)}</React.Fragment>
					);
				}
				// Only empty blocks added or removed, such as a template's bullets: shown as they are, without a bar
				const after = sideText(segment.blocks, 'after');
				if (
					wordsPart(segment.blocks) == null &&
					isWordless(after) &&
					isWordless(sideText(segment.blocks, 'before'))
				) {
					return after.trim() === '' ? null : (
						<React.Fragment key={`change:${segment.changes.join(',')}`}>
							{renderPart(after)}
						</React.Fragment>
					);
				}
				return (
					<ChangeSection
						key={`change:${segment.changes.join(',')}`}
						label={changeLabel}
						mark={segment.mark}
						changes={segment.changes}
						author={authors.get(segment.changes[0] ?? -1)}
						actions={renderActions?.(segment.changes)}
					>
						<ChangeBody blocks={segment.blocks} isNew={isNew} renderPart={renderPart} />
					</ChangeSection>
				);
			})}
		</div>
	);
};

interface TRenderedDiffProps {
	parts: TPart[];
	/** Names each change for assistive tech, such as "Change" */
	changeLabel: string;
	/** The page is new, so its text shows unmarked */
	isNew?: boolean;
	/** Scrolls the first change into view when it starts below the fold, for a long page */
	isScrolledToFirst?: boolean;
	renderPart: TRenderPart;
	renderActions?: (changes: number[]) => React.ReactNode;
}

/** Renders a page's Markdown as the page does, with its changes against `before` marked when given */
export type TRenderPart = (markdown: string, before?: string) => React.ReactNode;

/** Who made each part, by its index, where Rust credited it */
function partAuthors(parts: TPart[]): Map<number, TAuthor> {
	const authors = new Map<number, TAuthor>();
	for (const part of parts) {
		if (part.kind !== 'same' && part.author != null) {
			authors.set(part.index, part.author);
		}
	}
	return authors;
}

/**
 * A changed section's blocks: as the page has them now with their changes marked, or a marker when they were
 * removed. The page's properties, or a database view on its own, read in words. A new page's blocks show unmarked.
 */
const ChangeBody: React.FC<TChangeBodyProps> = (props) => {
	const { blocks, isNew, renderPart } = props;
	const part = wordsPart(blocks);
	if (part != null) {
		return <ChangeContent part={part} isNew={isNew} />;
	}
	const after = sideText(blocks, 'after');
	if (isNew) {
		return renderPart(after);
	}
	const before = sideText(blocks, 'before');
	if (after.trim() === '') {
		const count = blocks.filter((b) => sideText([b], 'before').trim() !== '').length;
		return <RemovedBlocks count={count}>{renderPart(before)}</RemovedBlocks>;
	}
	return renderPart(after, before);
};

interface TChangeBodyProps {
	blocks: TDiffBlock[];
	isNew: boolean;
	renderPart: TRenderPart;
}

/** "2 blocks removed", like the marker inside a changed part, showing them struck through on a click */
const RemovedBlocks: React.FC<{ count: number; children: React.ReactNode }> = (props) => {
	const { count, children } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	return (
		<div className="whitespace-normal">
			<Button
				variant="bare"
				size="auto"
				aria-expanded={isOpen}
				onClick={() => setIsOpen(!isOpen)}
				className={REMOVED_MARKER}
			>
				{removedLabel(count)}
			</Button>
			{isOpen ? <div className={REMOVED_BLOCKS}>{children}</div> : null}
		</div>
	);
};

/**
 * Scrolls the first change into view once the page has drawn, when it starts below the fold. Unchanged blocks render
 * through the editor a moment later, so it waits a little for the page's height to settle.
 */
function useScrollToFirstChange(
	rootRef: React.RefObject<HTMLDivElement | null>,
	isOn: boolean
): void {
	React.useEffect(() => {
		if (!isOn) {
			return;
		}
		const timer = window.setTimeout(() => {
			const first = rootRef.current?.querySelector('[data-change]');
			if (first != null && first.getBoundingClientRect().top > window.innerHeight * 0.75) {
				first.scrollIntoView({ block: 'center' });
			}
		}, 250);
		return () => window.clearTimeout(timer);
	}, [rootRef, isOn]);
}

/**
 * A changed section with a 3px bar 16px left of the text, as tall as its blocks, in the color of who made the
 * change: `--author-color`, which an agent's change takes in its avatar's hue (see `authorTint`). `author` is who made
 * its first part, where Rust credited the parts; otherwise the review's color shows. Its actions show on hover in the
 * page's margin to the right of its first line, as Notion puts a block's comment there, plain buttons beside the
 * text rather than a plate over it; their box starts at the section's edge, so the pointer stays on the section on
 * its way to them. With actions it takes focus, so ⌘⌫ acts on it.
 */
const ChangeSection: React.FC<TChangeSectionProps> = (props) => {
	const { label, mark, changes, author, actions, children } = props;
	const hasActions = actions != null && actions !== false;
	const tint = authorTint(author);
	return (
		<div
			role="group"
			style={tint.style}
			aria-label={label}
			data-change={mark}
			data-changes={changes.join(' ')}
			tabIndex={hasActions ? 0 : undefined}
			onClick={(e) => {
				// The page's renderer inside keeps a click from focusing the section
				if (hasActions && !e.currentTarget.contains(document.activeElement)) {
					e.currentTarget.focus({ preventScroll: true });
				}
			}}
			className={cn(
				// A section left with nothing to show, such as a new page's properties of only its title, takes no room
				'group/change focus-visible:outline-ring relative my-1 flow-root rounded-(--radius-inline) outline-none has-[>div:first-child:empty]:hidden',
				tint.className
			)}
		>
			<div className="relative before:absolute before:inset-y-0 before:-left-4 before:w-(--w-indicator) before:rounded-full before:bg-(--author-color)">
				{children}
			</div>
			{hasActions ? (
				<div
					role="toolbar"
					aria-label="Change actions"
					className="absolute top-0 left-full z-10 flex items-center gap-0.5 pl-2 whitespace-normal opacity-0 transition-opacity duration-100 group-focus-within/change:opacity-100 group-hover/change:opacity-100"
				>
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
	author: TAuthor | undefined;
	actions: React.ReactNode;
	children: React.ReactNode;
}

/** A change that reads in words: the page's properties, or a database view block */
const ChangeContent: React.FC<{ part: TChangePart; isNew: boolean }> = (props) => {
	const { part, isNew } = props;
	if (part.kind === 'properties') {
		return <PropertyChanges before={part.before} after={part.after} isNew={isNew} />;
	}
	if (part.kind === 'view' && part.view != null) {
		return <ViewBlockChange before={part.before} after={part.after} view={part.view} />;
	}
	return null;
};

/**
 * "Status: Reading → Done" for each property the change sets, adds or removes. A new page's properties are its
 * values, unmarked, without its title, which its header shows.
 */
const PropertyChanges: React.FC<{ before: string; after: string; isNew: boolean }> = (props) => {
	const { before, after, isNew } = props;
	const old = usePageFile(before);
	const next = usePageFile(after);
	const all = old != null && next != null ? propertyChanges(old, next) : [];
	const changes = isNew ? all.filter((change) => change.name !== 'title') : all;
	if (changes.length === 0) {
		return null;
	}
	return (
		<div className="flex flex-col gap-0.5 py-0.5 text-sm whitespace-normal">
			{changes.map((change) =>
				change.summary != null ? (
					<p key={change.name} className="text-muted">
						{change.summary}
					</p>
				) : (
					<div key={change.name} className="flex flex-wrap items-baseline gap-1.5">
						<span className="text-muted">{change.name}:</span>
						{change.before != null ? (
							<del
								className={cn(
									'line-through',
									change.after == null ? 'text-error-ink decoration-error-ink/70' : 'text-muted'
								)}
							>
								{change.before}
							</del>
						) : null}
						{change.before != null && change.after != null ? (
							<ArrowRightIcon className="text-subtle size-(--icon-xs) self-center" />
						) : null}
						{change.after != null ? (
							<span
								className={cn(
									'rounded-(--radius-inline)',
									!isNew && 'bg-success/20 dark:bg-success/32'
								)}
							>
								{change.after}
							</span>
						) : null}
					</div>
				)
			)}
		</div>
	);
};
