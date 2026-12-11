import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	ArrowRightIcon,
	Button,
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
	Kbd,
	MenuItem,
	Popover,
	PopoverContent,
	SaveIcon,
	SidebarRow,
	Spinner,
	SplitButton,
	Tooltip,
	Undo2Icon,
	useScrollEdges
} from '@/components';
import { cn } from '@/lib';
import {
	baseName,
	folderTitle,
	isDatabaseFile,
	isSameReview,
	opensPage,
	PageIcon,
	pageName,
	parentPath,
	useIsReadOnly,
	useWorkspace,
	type WorkspaceCx
} from '../../workspace';
import { ActorStack } from '../ActorMark';
import { StatusBadge } from '../FileLine';
import type { TReviewItem } from '../review-items';
import { onTreeKeyDown } from '../tree-keys';
import { changeTree, type TChangeNode } from './change-tree';
import { discardChange, discardLabel } from './review-actions';

/** Changes, like VS Code's: every file not in a version yet as a tree with who changed it, under its heading */
export const ChangesView: React.FC<{ items: TReviewItem[] }> = (props) => {
	const { items } = props;
	const boxRef = React.useRef<HTMLDivElement>(null);
	const edges = useScrollEdges(boxRef, 'y');
	return (
		<div ref={boxRef} {...edges} className="scroll-fade-y min-h-0 flex-1 overflow-y-auto px-2.5">
			<ChangeTree items={items} />
		</div>
	);
};

/**
 * Save version, the Versions view's main action, as VS Code's Commit is Source Control's: a filled `SplitButton` across
 * the sidebar at the foot of Changes, at the sidebar's row height, ⌘S on it, and a ▾ that offers "Save with a name…",
 * as New's ▾ offers templates. It always shows, dimmed while nothing waits for a version, which the line above it says.
 * While a version is being made it is disabled with a spinner for its icon, so a second click does nothing, and a
 * toast says when it is saved, see `saveByHand`. Its tooltip says the name Kioku will give the version.
 */
export const SaveVersion: React.FC<{ isDisabled: boolean }> = (props) => {
	const { isDisabled } = props;
	const { versions } = useWorkspace();
	const message = useFeatureState(versions.$message);
	const isSaving = useFeatureState(versions.$isSaving);
	const [isNaming, setIsNaming] = React.useState(false);
	const [name, setName] = React.useState('');
	const rowRef = React.useRef<HTMLDivElement>(null);
	const saveNamed = (): void => {
		setIsNaming(false);
		void versions.saveByHand(name);
		setName('');
	};
	return (
		<div ref={rowRef} className="flex w-full">
			<Tooltip content={message ?? 'Save version'}>
				<SplitButton
					isFullWidth
					isDisabled={isDisabled || isSaving}
					onClick={() => void versions.saveByHand()}
					menuLabel="More ways to save"
					menuClassName="min-w-(--w-menu-sm)"
					menu={<MenuItem onClick={() => setIsNaming(true)}>Save with a name…</MenuItem>}
				>
					{isSaving ? <Spinner className="text-current" /> : <SaveIcon />}
					Save version
					{isDisabled ? null : <Kbd variant="onFill">⌘S</Kbd>}
				</SplitButton>
			</Tooltip>
			<Popover open={isNaming} opener={null} onOpenChange={setIsNaming}>
				<PopoverContent
					anchor={rowRef}
					side="bottom"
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
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder={message ?? 'Version name'}
							aria-label="Version name"
							className="min-w-0 flex-1"
						/>
						<Button type="submit" variant="default" intent="primary">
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

/**
 * A folder row's name as the sidebar, tabs and ⌘K call it, see `folderTitle`: a database's folder by its database's
 * title, "Reading list" rather than "reading-list", a folder of subpages by its page's title, and a plain folder by its
 * name; a compacted row, "Areas / Health", names each of its folders
 */
function useFolderTitle(node: Extract<TChangeNode, { kind: 'folder' }> | null): string {
	const workspace = useWorkspace();
	return useCompute(
		workspace.tree.$fileTitles,
		() => {
			if (node == null) {
				return '';
			}
			const parts = node.path.split('/');
			const shown = node.name.split('/').length;
			return parts
				.slice(parts.length - shown)
				.map((_, i) =>
					folderTitle(parts.slice(0, parts.length - shown + i + 1).join('/'), workspace.tree)
				)
				.join(' / ');
		},
		[node?.path, node?.name]
	);
}

const ChangeNode: React.FC<{ node: TChangeNode; depth: number }> = (props) => {
	const { node, depth } = props;
	const [isOpen, setIsOpen] = React.useState(true);
	const name = useFolderTitle(node.kind === 'folder' ? node : null);
	if (node.kind === 'file') {
		return <FileRow item={node.item} depth={depth} />;
	}
	return (
		<div role="treeitem" aria-expanded={isOpen} aria-label={name}>
			<SidebarRow
				data-tree-row
				data-level={depth}
				onClick={() => setIsOpen(!isOpen)}
				title={node.path}
				style={{ paddingLeft: indent(depth) }}
				className="text-muted hover:text-muted"
			>
				<span className="flex size-(--icon-sidebar) shrink-0 items-center justify-center">
					<ChevronRightIcon
						className={cn(
							'text-faint ease-out-quint size-icon-sm transition-transform duration-150 motion-reduce:transition-none',
							isOpen && 'rotate-90'
						)}
					/>
				</span>
				<span className="label-fade">{name}</span>
			</SidebarRow>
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
	const isReadOnly = useIsReadOnly();
	const openReview = useFeatureState(workspace.tabs.$review);
	const [isConfirming, setIsConfirming] = React.useState(false);
	const isActive = isSameReview(openReview, item.target);
	const canOpenPage = workspace.tree.isPage(item.path);
	const isNewPage = item.status === 'added' && canOpenPage;
	const discard = (): void => {
		if (isNewPage) {
			setIsConfirming(true);
		} else {
			void discardChange(workspace, item);
		}
	};
	return (
		<SidebarRow
			render={<div role="treeitem" aria-selected={isActive} />}
			isCurrent={isActive}
			className="group/file relative pr-1.5 pl-0"
		>
			<Button
				variant="bare"
				size="auto"
				data-tree-row
				data-level={depth}
				title={item.from != null ? `${item.from} → ${item.path}` : item.path}
				onClick={() => workspace.tabs.openReview(item.target)}
				style={{ paddingLeft: indent(depth) }}
				className="focus-visible:outline-ring-inset flex h-full min-w-0 flex-1 justify-start gap-2 rounded-[inherit] text-left font-[inherit]"
			>
				<PageIcon path={item.path} size="sidebar" />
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
							? pageName(item.baseTitle)
							: fileTitle(workspace, item.path)}
					</span>
				)}
			</Button>
			<span className="flex shrink-0 items-center group-focus-within/file:hidden group-hover/file:hidden">
				<ActorStack authors={item.authors} />
			</span>
			<span className="hidden shrink-0 items-center gap-0.5 group-focus-within/file:flex group-hover/file:flex">
				{canOpenPage ? (
					<IconButton
						label="Open page"
						{...opensPage((target) => workspace.tabs.open(item.path, target))}
					>
						<FileTextIcon />
					</IconButton>
				) : null}
				{isReadOnly ? null : (
					<IconButton label={discardLabel(item)} onClick={discard}>
						<Undo2Icon />
					</IconButton>
				)}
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
							variant="default"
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
		</SidebarRow>
	);
};

/** Where a row's content starts, the Pages tree's: 8 in, and a step further per folder */
function indent(depth: number): string {
	return `calc(${String(depth)} * var(--tree-indent) + 8px)`;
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
		[from, fromTitle != null ? pageName(fromTitle) : fileTitle(workspace, from)],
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
			<ArrowRightIcon aria-label="renamed to" className="text-faint size-icon-xs shrink-0" />
			<span className="text-base-content min-w-0 shrink-[0.5] truncate">{name(to)}</span>
		</span>
	);
};

/** A page's title, or for a database's `database.yaml`, what it holds */
function fileTitle(workspace: WorkspaceCx, path: string): string {
	return isDatabaseFile(path)
		? `${workspace.tree.pageTitle(parentPath(path)) || 'Database'} properties and views`
		: workspace.tree.pageTitle(path);
}
