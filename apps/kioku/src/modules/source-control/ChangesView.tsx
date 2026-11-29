import { useFeatureState } from 'feature-react/state';
import { ArrowRight, Check, ChevronDown, ChevronRight, FileText, Undo2 } from 'lucide-react';
import React from 'react';
import {
	Button,
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	IconButton,
	Input,
	ResizeRail,
	Tooltip
} from '@/components';
import { cn } from '@/lib';
import {
	DATABASE_FILE,
	isSameReview,
	PageIcon,
	pageTitle,
	parentPath,
	useWorkspace
} from '../workspace';
import { AuthorStack } from './AuthorAvatar';
import { changeTree, type TChangeNode } from './change-tree';
import { discardAll, discardChange, openReviewFrom } from './review-actions';
import type { TReviewItem } from './review-items';
import { StatusLetter } from './StatusLetter';
import { changesHeight, SECTION_HEADER, SECTION_MIN, useChangesLayout } from './use-changes-layout';
import { useReviewItems } from './use-review-data';
import { VersionGraph } from './VersionGraph';

/**
 * The sidebar's source control, like VS Code's: Changes, every file not in a version yet as a tree with who changed
 * it, then Versions, the version graph, below. Both sections fold. Changes fits its files into part of the space and
 * Versions takes the rest; the rail between them sets the most Changes takes, kept per device. With `path` it is that
 * page's history: its change and the versions that touched it.
 */
export const ChangesView: React.FC<{ path: string | null }> = (props) => {
	const { path } = props;
	const all = useReviewItems();
	const items = React.useMemo(
		() => (path == null ? all : all.filter((i) => i.path === path)),
		[all, path]
	);
	const [layout, setLayout] = useChangesLayout();
	const [containerRef, available] = useHeight();
	const [changesRef, changesRows] = useHeight();
	const [versionsRef, versionsRows] = useHeight();
	const { isChangesOpen, isVersionsOpen } = layout;
	const isSplit = isChangesOpen && isVersionsOpen;
	const changes = SECTION_HEADER + changesRows;
	const height = changesHeight(
		{ available, changes, versions: SECTION_HEADER + versionsRows },
		layout.changesHeight
	);

	return (
		<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
			<Section
				title="Changes"
				count={items.length}
				isOpen={isChangesOpen}
				onToggle={() => setLayout({ isChangesOpen: !isChangesOpen })}
				actions={path == null ? <ChangesActions items={items} /> : null}
				primary={path == null ? <SaveVersion items={items} /> : null}
				contentRef={changesRef}
				className={isChangesOpen && !isSplit ? 'flex-1' : 'shrink-0'}
				style={isSplit ? { height } : undefined}
				edge={
					// Only once its files need more than the smallest section, so there is something to resize
					isSplit && changes > SECTION_MIN ? (
						<ResizeRail
							edge="bottom"
							label="Resize Changes"
							size={height}
							min={SECTION_MIN}
							max={Math.max(SECTION_MIN, Math.min(changes, available - SECTION_MIN))}
							onResize={(changesHeight) => setLayout({ changesHeight })}
						/>
					) : null
				}
			>
				{path == null && items.some((i) => !i.isOutside) ? <VersionName /> : null}
				<ChangeTree items={items} />
			</Section>
			<Section
				title="Versions"
				isOpen={isVersionsOpen}
				onToggle={() => setLayout({ isVersionsOpen: !isVersionsOpen })}
				contentRef={versionsRef}
				className={cn(
					'border-border-1 border-t-[0.5px]',
					isVersionsOpen ? 'min-h-0 flex-1' : 'shrink-0'
				)}
			>
				<VersionGraph path={path} />
			</Section>
		</div>
	);
};

/** A ref and the height in pixels of the element it is on, followed as it changes, 0 while there is none */
function useHeight(): [React.RefCallback<HTMLDivElement>, number] {
	const [height, setHeight] = React.useState(0);
	const ref = React.useCallback((element: HTMLDivElement) => {
		const measure = (): void => setHeight(element.getBoundingClientRect().height);
		// At once, while React commits, so the sections never paint at a height from before measuring
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => {
			observer.disconnect();
			setHeight(0);
		};
	}, []);
	return [ref, height];
}

/** A foldable section with VS Code's header: a chevron, its name, a count and actions on the right */
const Section: React.FC<TSectionProps> = (props) => {
	const {
		title,
		count,
		isOpen,
		onToggle,
		actions,
		primary,
		contentRef,
		edge,
		className,
		style,
		children
	} = props;
	const id = React.useId();
	return (
		<section
			aria-labelledby={id}
			style={style}
			className={cn('relative flex min-h-0 flex-col', className)}
		>
			<div className="group/section flex h-7 shrink-0 items-center gap-1 pr-2 pl-1">
				<button
					id={id}
					type="button"
					aria-expanded={isOpen}
					onClick={onToggle}
					className="text-muted-foreground-1 hover:text-foreground focus-visible:outline-ring-inset flex h-6 min-w-0 flex-1 items-center gap-1 rounded px-1 text-xs font-semibold outline-none"
				>
					{isOpen ? (
						<ChevronDown className="size-(--icon-sm) shrink-0" />
					) : (
						<ChevronRight className="size-(--icon-sm) shrink-0" />
					)}
					<span className="truncate">{title}</span>
				</button>
				{actions != null ? (
					<div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-100 group-hover/section:opacity-100 has-focus-visible:opacity-100">
						{actions}
					</div>
				) : null}
				{primary}
				{count != null && count > 0 ? (
					<span
						aria-label={`${count} changed`}
						className="bg-secondary text-muted-foreground-1 flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-medium tabular-nums"
					>
						{count}
					</span>
				) : null}
			</div>
			{isOpen ? (
				<div className="min-h-0 flex-1 overflow-y-auto">
					<div ref={contentRef} className="flex flex-col px-2 pb-2">
						{children}
					</div>
				</div>
			) : null}
			{edge}
		</section>
	);
};

interface TSectionProps {
	title: string;
	count?: number;
	isOpen: boolean;
	onToggle: () => void;
	/** Shown on hover */
	actions?: React.ReactNode;
	/** Always shown, such as Save version */
	primary?: React.ReactNode;
	/** The body's rows, measured for the sections' heights */
	contentRef?: React.RefCallback<HTMLDivElement>;
	/** Shown on the section's edge, such as the rail that resizes it */
	edge?: React.ReactNode;
	className?: string;
	style?: React.CSSProperties;
	children: React.ReactNode;
}

/** VS Code's Commit in the section's header: saves your changes as a version, as ⌘S does */
const SaveVersion: React.FC<{ items: TReviewItem[] }> = (props) => {
	const { items } = props;
	const workspace = useWorkspace();
	if (!items.some((i) => !i.isOutside)) {
		return null;
	}
	return (
		<Tooltip content="Save version" shortcut="⌘S">
			{/* "Save" fits beside the section's name in a narrow sidebar, like VS Code's Commit */}
			<Button
				variant="ghost"
				size="xs"
				aria-label="Save version"
				onClick={() => void workspace.versions.save()}
			>
				<Check />
				Save
			</Button>
		</Tooltip>
	);
};

/** Discard all behind a confirm */
const ChangesActions: React.FC<{ items: TReviewItem[] }> = (props) => {
	const { items } = props;
	const workspace = useWorkspace();
	const [isConfirming, setIsConfirming] = React.useState(false);
	return (
		<>
			<IconButton
				label="Discard all changes"
				size="2xs"
				disabled={!items.length}
				onClick={() => setIsConfirming(true)}
			>
				<Undo2 />
			</IconButton>
			<Dialog open={isConfirming} onOpenChange={setIsConfirming}>
				<DialogContent className="max-w-sm">
					<DialogHeader>
						<DialogTitle>
							{items.length === 1
								? `Discard changes to ${pageTitle(items[0]?.path ?? '')}?`
								: `Discard changes to ${items.length} files?`}
						</DialogTitle>
					</DialogHeader>
					<DialogFooter>
						<Button variant="ghost" onClick={() => setIsConfirming(false)}>
							Cancel
						</Button>
						<Button
							variant="solid"
							intent="danger"
							onClick={() => {
								setIsConfirming(false);
								void discardAll(workspace, items);
							}}
						>
							Discard all
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
};

/** VS Code's commit message box: the next version's name, which ⌘S and Save version use, Enter saving */
const VersionName: React.FC = () => {
	const { versions } = useWorkspace();
	const name = useFeatureState(versions.$draftName);
	const message = useFeatureState(versions.$message);
	return (
		<Input
			size="sm"
			value={name}
			onChange={(e) => versions.$draftName.set(e.target.value)}
			onKeyDown={(e) => {
				if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
					e.preventDefault();
					void versions.save();
				}
			}}
			placeholder={message ?? 'Version name'}
			aria-label="Version name"
			className="mb-1.5 shrink-0"
		/>
	);
};

/** The changed files as a tree, folders folding like VS Code's */
const ChangeTree: React.FC<{ items: TReviewItem[] }> = (props) => {
	const { items } = props;
	const nodes = React.useMemo(() => changeTree(items), [items]);
	return (
		<div role="tree" aria-label="Changed files" className="flex flex-col">
			{nodes.map((node) => (
				<ChangeNode key={nodeKey(node)} node={node} depth={0} />
			))}
		</div>
	);
};

const ChangeNode: React.FC<{ node: TChangeNode; depth: number }> = (props) => {
	const { node, depth } = props;
	const [isOpen, setIsOpen] = React.useState(true);
	if (node.kind === 'file') {
		return <FileRow item={node.item} depth={depth} />;
	}
	return (
		<div role="treeitem" aria-expanded={isOpen} aria-label={node.name}>
			<button
				type="button"
				onClick={() => setIsOpen(!isOpen)}
				title={node.path}
				style={{ paddingLeft: indent(depth) - 16 }}
				className={cn(ROW, 'text-muted-foreground-1 w-full')}
			>
				{isOpen ? (
					<ChevronDown className="size-(--icon-sm) shrink-0" />
				) : (
					<ChevronRight className="size-(--icon-sm) shrink-0" />
				)}
				<span className="truncate">{node.name}</span>
			</button>
			{isOpen ? (
				<div role="group">
					{node.children.map((child) => (
						<ChangeNode key={nodeKey(child)} node={child} depth={depth + 1} />
					))}
				</div>
			) : null}
		</div>
	);
};

/**
 * A changed file: a click opens its change in the review tab, ⌘-click in a tab of its own. Who changed it and its
 * status letter sit on the right; on hover, Open page and Discard take the avatars' place.
 */
const FileRow: React.FC<{ item: TReviewItem; depth: number }> = (props) => {
	const { item, depth } = props;
	const workspace = useWorkspace();
	const openReview = useFeatureState(workspace.$openReview);
	const isActive = isSameReview(openReview, item.target);
	const canOpenPage = item.path.endsWith('.md') && workspace.exists(item.path);
	return (
		<div
			role="treeitem"
			aria-selected={isActive}
			data-active={isActive ? '' : undefined}
			className={cn(ROW, 'group/file hover:bg-secondary data-active:bg-secondary relative pr-1.5')}
		>
			<button
				type="button"
				title={item.from != null ? `${item.from} → ${item.path}` : item.path}
				onClick={(e) => openReviewFrom(workspace, item.target, e)}
				style={{ paddingLeft: indent(depth) }}
				className="focus-visible:outline-ring-inset flex h-full min-w-0 flex-1 items-center gap-1.5 rounded text-left outline-none"
			>
				<PageIcon path={item.path} className="size-(--icon-sm) text-[12px]" />
				{item.from != null ? (
					<RenamedTitle from={item.from} to={item.path} />
				) : (
					<span
						className={cn(
							'truncate',
							item.status === 'deleted' ? 'text-muted-foreground-1 line-through' : 'text-foreground'
						)}
					>
						{fileTitle(item.path)}
					</span>
				)}
			</button>
			{/* Your own changes need no avatar, so a letter beside the status never reads as one */}
			{item.authors.some((author) => author.kind !== 'you') ? (
				<span className="flex shrink-0 items-center group-focus-within/file:hidden group-hover/file:hidden">
					<AuthorStack authors={item.authors} />
				</span>
			) : null}
			<span className="hidden shrink-0 items-center gap-0.5 group-focus-within/file:flex group-hover/file:flex">
				{canOpenPage ? (
					<IconButton label="Open page" size="2xs" onClick={() => workspace.open(item.path)}>
						<FileText />
					</IconButton>
				) : null}
				<IconButton
					label="Discard changes"
					size="2xs"
					onClick={() => void discardChange(workspace, item)}
				>
					<Undo2 />
				</IconButton>
			</span>
			<StatusLetter status={item.status} />
		</div>
	);
};

const ROW =
	'flex h-6 min-w-0 shrink-0 items-center gap-1.5 rounded text-left text-[13px] transition-colors duration-100';

function indent(depth: number): number {
	return 24 + depth * 12;
}

function nodeKey(node: TChangeNode): string {
	return node.kind === 'folder' ? `folder:${node.path}` : node.item.path;
}

/**
 * A renamed page as its old name, an arrow and its new name, or for a page moved under the same name, each with
 * its folder
 */
const RenamedTitle: React.FC<{ from: string; to: string }> = (props) => {
	const { from, to } = props;
	const isMove = fileTitle(from) === fileTitle(to);
	const name = (path: string): string =>
		isMove
			? [parentPath(path).split('/').pop() ?? '', fileTitle(path)].filter(Boolean).join(' / ')
			: fileTitle(path);
	return (
		<span className="flex min-w-0 items-center gap-1">
			<span className="text-muted-foreground-1 min-w-0 shrink truncate">{name(from)}</span>
			<ArrowRight aria-label="renamed to" className="text-icon-muted size-3 shrink-0" />
			<span className="text-foreground min-w-0 shrink-[0.5] truncate">{name(to)}</span>
		</span>
	);
};

/** A page's title, or for a database's `database.yaml`, what it holds */
function fileTitle(path: string): string {
	const isSchema = path === DATABASE_FILE || path.endsWith(`/${DATABASE_FILE}`);
	return isSchema
		? `${pageTitle(parentPath(path)) || 'Database'} properties and views`
		: pageTitle(path);
}
