import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { ArrowRightIcon, Button, Toolbar } from '@/components';
import { cn } from '@/lib';
import { allProperties, PropertyIcon, useDatabaseSchemas, type TProperty } from '../../database';
import { parentPath, usePageFile, useWorkspace } from '../../workspace';
import { CHANGE_BAR, type TChangeKind } from '../change-colors';
import { usePageBlocks } from '../use-review-data';
import {
	blocksText,
	diffSegments,
	holdsOnlyFirstBlock,
	isWordless,
	sideText,
	wordsPart,
	type TChangePart,
	type TDiffBlock,
	type TDiffSegment
} from './diff-rows';
import { REMOVED_BLOCKS, REMOVED_MARKER, removedLabel } from './page-marks';
import { propertyChanges, type TLinkTitle, type TPart, type TPropertySide } from './parts';
import { ViewBlockChange } from './ViewChanges';

/**
 * A page's change shown whole as the page is now, through the page's own renderer, `renderPart`, with what changed
 * highlighted in it: new words highlighted, removed words struck through, blocks that only changed their
 * formatting labeled "Changed" and removed blocks as a marker that shows them on a click (see `pageMarkDecorations`).
 * Each changed section holds the page's top-level blocks with lines in the change, as the crate reads the page, and
 * has a bar in the margin. `renderActions` gives a change its own actions, shown on hover or focus in the margin on
 * its right. A new page, `isNew`, reads as the page with only the bar beside it, as VS Code opens a new file and
 * Notion shows a version, since every word of it would be highlighted and the header already says it was created.
 * A leading level-1 heading that is the page's title shows only in the header, as on the page, so the section that
 * starts the body is told so (`bodyStarts`).
 */
export const RenderedDiff: React.FC<TRenderedDiffProps> = (props) => {
	const {
		parts,
		path,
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
	const rootRef = React.useRef<HTMLDivElement>(null);
	useScrollToFirstChange(rootRef, isScrolledToFirst && segments != null);
	if (read == null || segments == null) {
		return null;
	}
	// Whether the segment at `i` holds the side's leading heading that is the page's title, and whether that is all
	const starts = bodyStarts(segments);
	const isTitleOnly = (i: number, side: 'before' | 'after'): boolean =>
		read.isHeadingTitle[side] &&
		starts[side] === i &&
		holdsOnlyFirstBlock(segments[i]?.blocks ?? [], read.blocks, side);
	// A change of only the title shows the heading as a block, so the change has something to mark
	const titleIn = (i: number, side: 'before' | 'after'): boolean =>
		read.isHeadingTitle[side] && starts[side] === i && !isTitleOnly(i, side);
	return (
		// A page as it was shows no placeholders: an empty list item is a bullet, not "List", since nobody types here
		<div
			ref={rootRef}
			className="kioku-parts text-(length:--content-body) leading-(--content-line) break-words whitespace-pre-wrap [&_.kk-line[data-placeholder]]:before:content-none!"
		>
			{segments.map((segment, i) => {
				if (segment.kind === 'same') {
					const text = blocksText(segment.blocks);
					// Unchanged, the title shows only in the header
					return text.trim() === '' || isTitleOnly(i, 'after') ? null : (
						// Unchanged stretches have no identity beyond their order
						// eslint-disable-next-line @eslint-react/no-array-index-key
						<React.Fragment key={`same:${i}`}>
							{renderPart(text, { isHeadingTitle: titleIn(i, 'after') })}
						</React.Fragment>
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
							{renderPart(after, { isHeadingTitle: titleIn(i, 'after') })}
						</React.Fragment>
					);
				}
				return (
					<ChangeSection
						key={`change:${segment.changes.join(',')}`}
						label={changeLabel}
						mark={segment.mark}
						changes={segment.changes}
						actions={renderActions?.(segment.changes)}
					>
						<ChangeBody
							path={path}
							blocks={segment.blocks}
							isNew={isNew}
							isTitleBefore={titleIn(i, 'before')}
							isTitleAfter={titleIn(i, 'after')}
							renderPart={renderPart}
						/>
					</ChangeSection>
				);
			})}
		</div>
	);
};

interface TRenderedDiffProps {
	/** The page's path, whose database or kioku.yaml gives its properties' types */
	path: string;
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

/**
 * Renders a page's Markdown as the page does, with its changes against `before` marked when given, and without its
 * leading level-1 heading when `isHeadingTitle` says the Markdown starts the page's body and that heading is its title
 */
export type TRenderPart = (
	markdown: string,
	options?: { before?: string; isHeadingTitle?: boolean }
) => React.ReactNode;

/**
 * The segment that starts the body on each side: the first with words on that side, past the frontmatter's change,
 * which reads in words above it. A leading heading that is the page's title is in it, `-1` on a side without words.
 */
function bodyStarts(segments: TDiffSegment[]): { before: number; after: number } {
	const start = (side: 'before' | 'after'): number =>
		segments.findIndex(
			(segment) =>
				!(segment.kind === 'change' && wordsPart(segment.blocks)?.kind === 'properties') &&
				sideText(segment.blocks, side).trim() !== ''
		);
	return { before: start('before'), after: start('after') };
}

/**
 * A changed section's blocks: as the page has them now with their changes marked, or a marker when they were
 * removed. The page's properties, or a database view on its own, read in words. A new page's blocks show unmarked.
 */
const ChangeBody: React.FC<TChangeBodyProps> = (props) => {
	const { path, blocks, isNew, isTitleBefore, isTitleAfter, renderPart } = props;
	const part = wordsPart(blocks);
	if (part != null) {
		return <ChangeContent path={path} part={part} isNew={isNew} />;
	}
	const after = sideText(blocks, 'after');
	if (isNew) {
		return renderPart(after, { isHeadingTitle: isTitleAfter });
	}
	const before = sideText(blocks, 'before');
	if (after.trim() === '') {
		const count = blocks.filter((b) => sideText([b], 'before').trim() !== '').length;
		return (
			<RemovedBlocks count={count}>
				{renderPart(before, { isHeadingTitle: isTitleBefore })}
			</RemovedBlocks>
		);
	}
	return renderPart(after, { before, isHeadingTitle: isTitleAfter });
};

interface TChangeBodyProps {
	path: string;
	blocks: TDiffBlock[];
	isNew: boolean;
	/** The blocks start the body before the change, with the page's title as their leading heading */
	isTitleBefore: boolean;
	/** The blocks start the body now, with the page's title as their leading heading */
	isTitleAfter: boolean;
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
 * A changed section with a 3px bar 16px left of the text, as tall as its blocks, in the color of what happened to it,
 * `CHANGE_BAR`. It adds no room of its own, so its blocks keep the page's rhythm with those around them. Its actions
 * show on hover in the page's margin to the right of its first line, as Notion puts a block's comment there, a bare
 * `Toolbar` beside the text rather than one on a plate over it; its box starts at the section's edge, so the pointer
 * stays on the section on its way to them. With actions it takes focus, so ⌘⌫ acts on it.
 */
const ChangeSection: React.FC<TChangeSectionProps> = (props) => {
	const { label, mark, changes, actions, children } = props;
	const hasActions = actions != null && actions !== false;
	return (
		<div
			role="group"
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
			className={
				// A section left with nothing to show, such as a new page's properties of only its title, takes no room
				'group/change focus-visible:outline-ring relative flow-root rounded-(--radius-inline) outline-none has-[>div:first-child:empty]:hidden'
			}
		>
			<div
				data-change-bar=""
				className={cn(
					'relative before:absolute before:inset-y-0 before:-left-4 before:w-(--w-indicator) before:rounded-full',
					CHANGE_BAR[mark]
				)}
			>
				{children}
			</div>
			{hasActions ? (
				// A bare toolbar, its box from the section's edge so the pointer keeps the section on its way, centered on
				// the first line
				<Toolbar
					variant="bare"
					aria-label="Change actions"
					className="absolute -top-1 left-full z-10 pl-2 whitespace-normal opacity-0 transition-opacity duration-100 group-focus-within/change:opacity-100 group-hover/change:opacity-100"
				>
					{actions}
				</Toolbar>
			) : null}
		</div>
	);
};

interface TChangeSectionProps {
	label: string;
	mark: TChangeKind;
	changes: number[];
	actions: React.ReactNode;
	children: React.ReactNode;
}

/** A change that reads in words: the page's properties, or a database view block */
const ChangeContent: React.FC<{ path: string; part: TChangePart; isNew: boolean }> = (props) => {
	const { path, part, isNew } = props;
	if (part.kind === 'properties') {
		return <PropertyChanges path={path} before={part.before} after={part.after} isNew={isNew} />;
	}
	if (part.kind === 'view' && part.view != null) {
		return <ViewBlockChange before={part.before} after={part.after} view={part.view} />;
	}
	return null;
};

/**
 * Each property the change sets, adds or removes as a row of the page's properties, its icon and name in their name
 * column and "Reading → Done" beside it, so a change reads as the property it is rather than as text. A new page's
 * properties are its values, unmarked, without its title, which its header shows.
 */
const PropertyChanges: React.FC<{ path: string; before: string; after: string; isNew: boolean }> = (
	props
) => {
	const { path, before, after, isNew } = props;
	const old = usePageFile(before);
	const next = usePageFile(after);
	const propertyOf = usePagePropertyTypes(path);
	const linkTitle = useLinkTitles(path, [old, next]);
	const all = old != null && next != null ? propertyChanges(old, next, linkTitle) : [];
	const changes = isNew ? all.filter((change) => change.name !== 'title') : all;
	if (changes.length === 0) {
		return null;
	}
	return (
		<div className="mb-4 flex flex-col gap-0.5 py-0.5 text-sm whitespace-normal">
			{changes.map((change) =>
				change.summary != null ? (
					<p key={change.name} className="text-muted">
						{change.summary}
					</p>
				) : (
					<div key={change.name} className="flex items-baseline">
						<span className="mr-2 flex w-(--content-property-name) shrink-0 items-center gap-1.5 self-center text-(--content-property-label)">
							<PropertyIcon property={propertyOf(change.name)} />
							<span className="truncate">{change.name}</span>
						</span>
						<span className="flex min-w-0 flex-wrap items-baseline gap-1.5">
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
								<ArrowRightIcon className="text-subtle size-icon-xs self-center" />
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
						</span>
					</div>
				)
			)}
		</div>
	);
};

/**
 * The titles of the pages the property links of `sides` name, as the page at `path` links them, through the workspace's
 * one resolver, so "daily-tracking/2026-12-10" reads as the title that page shows. A link reads by the name it's written
 * with until it's resolved, and when it names no page or more than one.
 */
function useLinkTitles(path: string, sides: (TPropertySide | null)[]): TLinkTitle {
	const workspace = useWorkspace();
	const titles = useFeatureState(workspace.tree.$fileTitles);
	const texts = sides
		.flatMap((side) => Object.values(side?.links ?? {}).flat())
		.map((link) => link.text);
	const key = [...new Set(texts)].join('\u0000');
	const [targets, setTargets] = React.useState<Record<string, string>>({});
	React.useEffect(() => {
		let isCurrent = true;
		const asked = key === '' ? [] : key.split('\u0000');
		void Promise.all(
			asked.map(async (text) => [text, await workspace.links.resolve(path, text)] as const)
		).then((answers) => {
			if (isCurrent) {
				const found: Record<string, string> = {};
				for (const [text, target] of answers) {
					if (target.kind === 'page') {
						found[text] = target.path;
					}
				}
				setTargets(found);
			}
		});
		return () => {
			isCurrent = false;
		};
	}, [workspace, path, key]);
	return React.useCallback(
		(link) => {
			const target = targets[link.text];
			return target != null ? (titles[target] ?? link.name) : link.name;
		},
		[targets, titles]
	);
}

/**
 * The property of the page at `path` by name, as its database or, outside one, the workspace's kioku.yaml types it,
 * for its icon; `null` for one neither types
 */
function usePagePropertyTypes(path: string): (name: string) => TProperty | null {
	const workspace = useWorkspace();
	const schemas = useDatabaseSchemas();
	const plain = useFeatureState(workspace.tree.$plainTypes);
	const schema = schemas.get(parentPath(path));
	return (name) =>
		(schema != null ? allProperties(schema) : plain).find((property) => property.name === name) ??
		null;
}
