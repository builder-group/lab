import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	ArrowRightIcon,
	Button,
	ChevronDownIcon,
	ChevronRightIcon,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	FileTextIcon,
	IconButton,
	Input,
	Menu,
	MenuContent,
	MenuItem,
	MenuTrigger,
	Popover,
	PopoverContent,
	Tooltip,
	Undo2Icon
} from '@/components';
import { DATABASE_FILE } from '@/environment';
import { cn } from '@/lib';
import {
	baseName,
	isSameReview,
	PageIcon,
	parentPath,
	shownTitle,
	useWorkspace,
	type WorkspaceCx
} from '../../workspace';
import { ActorStack } from '../ActorMark';
import type { TReviewItem } from '../review-items';
import { onTreeKeyDown } from '../tree-keys';
import { changeTree, type TChangeNode } from './change-tree';
import { StatusBadge } from './FileLine';
import { discardChange } from './review-actions';

/**
 * Changes, like VS Code's: every file not in a version yet as a tree with who changed it, and while you have changes,
 * Save version under it, which stays in view however long the list is. Shown only while there are changes.
 */
export const ChangesView: React.FC<{ items: TReviewItem[] }> = (props) => {
	const { items } = props;
	const hasYours = items.some((i) => !i.isOutside);
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="min-h-0 flex-1 overflow-y-auto px-2 pb-1">
				<ChangeTree items={items} />
			</div>
			{hasYours ? (
				<div className="shrink-0 px-2 pt-1 pb-2">
					<SaveVersion />
				</div>
			) : null}
		</div>
	);
};

/**
 * Save version under the changes, as VS Code has its button there, with the name Kioku gives it; its ▾ offers "Save
 * with a name…", as New's ▾ offers templates. ⌘S saves the same way. It is the neutral split, so an old version's
 * Restore version stays the one blue action in Versions.
 */
const SaveVersion: React.FC = () => {
	const { versions } = useWorkspace();
	const message = useFeatureState(versions.$message);
	const [isNaming, setIsNaming] = React.useState(false);
	const [name, setName] = React.useState('');
	const rowRef = React.useRef<HTMLDivElement>(null);
	const saveNamed = (): void => {
		setIsNaming(false);
		void versions.save(name);
		setName('');
	};
	return (
		<div ref={rowRef} className="flex items-center">
			<Tooltip content={message ?? 'Save version'} shortcut="⌘S">
				<Button
					shape="segment-start"
					size="sm"
					className="min-w-0 flex-1"
					onClick={() => void versions.save()}
				>
					Save version
				</Button>
			</Tooltip>
			<Menu>
				<MenuTrigger
					render={
						<Button shape="segment-end" size="sm" className="px-1" aria-label="More ways to save" />
					}
				>
					<ChevronDownIcon />
				</MenuTrigger>
				<MenuContent align="end" className="min-w-(--w-menu-sm)">
					<MenuItem onClick={() => setIsNaming(true)}>Save with a name…</MenuItem>
				</MenuContent>
			</Menu>
			<Popover open={isNaming} onOpenChange={setIsNaming}>
				<PopoverContent
					anchor={rowRef}
					side="top"
					align="start"
					aria-label="Save with a name"
					className="w-(--w-menu-xl) p-1.5"
				>
					<form
						className="flex items-center gap-1"
						onSubmit={(e) => {
							e.preventDefault();
							saveNamed();
						}}
					>
						<Input
							autoFocus
							size="sm"
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder={message ?? 'Version name'}
							aria-label="Version name"
							className="min-w-0 flex-1"
						/>
						<Button type="submit" variant="solid" intent="primary" size="sm">
							Save
						</Button>
					</form>
				</PopoverContent>
			</Popover>
		</div>
	);
};

/** The changed files as a tree, folders folding like VS Code's, with its arrow keys */
const ChangeTree: React.FC<{ items: TReviewItem[] }> = (props) => {
	const { items } = props;
	const nodes = React.useMemo(() => changeTree(items), [items]);
	return (
		<div role="tree" aria-label="Changed files" className="flex flex-col" onKeyDown={onTreeKeyDown}>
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
				data-tree-row
				data-level={depth}
				onClick={() => setIsOpen(!isOpen)}
				title={node.path}
				style={{ paddingLeft: indent(depth) - 16 }}
				className={cn(ROW, 'text-muted focus-visible:outline-ring-inset w-full outline-none')}
			>
				{isOpen ? (
					<ChevronDownIcon className="size-(--icon-sm) shrink-0" />
				) : (
					<ChevronRightIcon className="size-(--icon-sm) shrink-0" />
				)}
				<span className="label-fade">{node.name}</span>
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
 * A changed file: a click opens its change in the Versions tab. Who changed it and its status as a letter sit on the
 * right; on hover, Open page and Discard take the avatars' place. Discarding a new page
 * deletes it, so it asks first: the next row's Discard moves under the pointer, and a double click would take it too.
 */
const FileRow: React.FC<{ item: TReviewItem; depth: number }> = (props) => {
	const { item, depth } = props;
	const workspace = useWorkspace();
	const openReview = useFeatureState(workspace.tabs.$review);
	const [isConfirming, setIsConfirming] = React.useState(false);
	const isActive = isSameReview(openReview, item.target);
	const canOpenPage = item.path.endsWith('.md') && workspace.exists(item.path);
	const isNewPage = item.status === 'added' && !item.isOutside && item.path.endsWith('.md');
	const discard = (): void => {
		if (isNewPage) {
			setIsConfirming(true);
		} else {
			void discardChange(workspace, item);
		}
	};
	return (
		<div
			role="treeitem"
			aria-selected={isActive}
			data-active={isActive ? '' : undefined}
			className={cn(
				ROW,
				'group/file hover:bg-base-content/7 data-active:bg-base-content/7 relative pr-1.5'
			)}
		>
			<button
				type="button"
				data-tree-row
				data-level={depth}
				title={item.from != null ? `${item.from} → ${item.path}` : item.path}
				onClick={() => workspace.tabs.openReview(item.target)}
				style={{ paddingLeft: indent(depth) }}
				className="focus-visible:outline-ring-inset flex h-full min-w-0 flex-1 items-center gap-1.5 rounded text-left outline-none"
			>
				<PageIcon path={item.path} className="size-(--icon-sm)" />
				{item.from != null ? (
					<RenamedTitle from={item.from} fromTitle={item.baseTitle} to={item.path} />
				) : (
					<span
						className={cn(
							'label-fade',
							item.status === 'deleted' ? 'text-muted line-through' : 'text-base-content'
						)}
					>
						{item.baseTitle != null && item.status === 'deleted'
							? shownTitle(item.baseTitle)
							: fileTitle(workspace, item.path)}
					</span>
				)}
			</button>
			<span className="flex shrink-0 items-center group-focus-within/file:hidden group-hover/file:hidden">
				<ActorStack authors={item.authors} />
			</span>
			<span className="hidden shrink-0 items-center gap-0.5 group-focus-within/file:flex group-hover/file:flex">
				{canOpenPage ? (
					<IconButton label="Open page" size="2xs" onClick={() => workspace.tabs.open(item.path)}>
						<FileTextIcon />
					</IconButton>
				) : null}
				<IconButton label="Discard changes" size="2xs" onClick={discard}>
					<Undo2Icon />
				</IconButton>
			</span>
			<StatusBadge status={item.status} />
			<Dialog open={isConfirming} onOpenChange={setIsConfirming}>
				<DialogContent className="max-w-sm">
					<DialogHeader>
						<DialogTitle>Delete {fileTitle(workspace, item.path)}?</DialogTitle>
						<DialogDescription>
							The page is new since the last version, so discarding it deletes it.
						</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button variant="ghost" onClick={() => setIsConfirming(false)}>
							Cancel
						</Button>
						<Button
							variant="solid"
							intent="error"
							onClick={() => {
								setIsConfirming(false);
								void discardChange(workspace, item);
							}}
						>
							Delete
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
};

const ROW =
	'flex h-(--h-row) min-w-0 shrink-0 items-center gap-1.5 rounded text-left text-sm transition-colors duration-100';

function indent(depth: number): number {
	return 24 + depth * 12;
}

function nodeKey(node: TChangeNode): string {
	return node.kind === 'folder' ? `folder:${node.path}` : node.item.path;
}

/**
 * A renamed page as its old title, from the last version, an arrow and its new one. A page that kept its title shows
 * each side's folder when it moved, and else each side's file name.
 */
const RenamedTitle: React.FC<{ from: string; fromTitle: string | null; to: string }> = (props) => {
	const { from, fromTitle, to } = props;
	const workspace = useWorkspace();
	const titles = new Map([
		[from, fromTitle != null ? shownTitle(fromTitle) : fileTitle(workspace, from)],
		[to, fileTitle(workspace, to)]
	]);
	const isSameTitle = titles.get(from) === titles.get(to);
	const isMove = parentPath(from) !== parentPath(to);
	const name = (path: string): string => {
		if (!isSameTitle) {
			return titles.get(path) ?? '';
		}
		return isMove
			? [parentPath(path).split('/').pop() ?? '', titles.get(path) ?? '']
					.filter(Boolean)
					.join(' / ')
			: baseName(path);
	};
	return (
		<span className="flex min-w-0 items-center gap-1">
			<span className="text-muted min-w-0 shrink truncate">{name(from)}</span>
			<ArrowRightIcon aria-label="renamed to" className="text-faint size-(--icon-xs) shrink-0" />
			<span className="text-base-content min-w-0 shrink-[0.5] truncate">{name(to)}</span>
		</span>
	);
};

/** A page's title, or for a database's `database.yaml`, what it holds */
function fileTitle(workspace: WorkspaceCx, path: string): string {
	const isSchema = path === DATABASE_FILE || path.endsWith(`/${DATABASE_FILE}`);
	return isSchema
		? `${workspace.tree.pageTitle(parentPath(path)) || 'Database'} properties and views`
		: workspace.tree.pageTitle(path);
}
