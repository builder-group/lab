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
	Kbd,
	Menu,
	MenuContent,
	MenuItem,
	MenuTrigger,
	Popover,
	PopoverContent,
	SaveIcon,
	SidebarRow,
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
	titleOrUntitled,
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
 * Changes, like VS Code's: every file not in a version yet as a tree with who changed it, and Save version under it,
 * which stays in view however long the list is. Shown only while there are changes.
 */
export const ChangesView: React.FC<{ items: TReviewItem[] }> = (props) => {
	const { items } = props;
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-1">
				<ChangeTree items={items} />
			</div>
			<div className="border-separator shrink-0 border-t-[0.5px] px-2.5 pt-1 pb-2">
				<SaveVersion />
			</div>
		</div>
	);
};

/**
 * Save version under the changes, where VS Code has its button, drawn as a row of the sidebar's list rather than a
 * button across it: its glyph in the accent, as the row that adds to a native sidebar's list draws its +, its name in
 * the text's color, ⌘S quiet at its end as a menu shows a key, and a ▾ beside it that offers "Save with a name…", as
 * New's ▾ offers templates. So it weighs what the rows above it weigh, takes their height at every sidebar size, and
 * an old version's Restore version stays the one filled blue action in Versions.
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
		<div ref={rowRef} className="flex w-full items-center gap-0.5">
			<Tooltip content={message ?? 'Save version'}>
				<SidebarRow className="flex-1" onClick={() => void versions.save()}>
					<SaveIcon className="text-primary-ink" />
					<span className="label-fade flex-1">Save version</span>
					<Kbd className="text-faint text-(length:--row-text)">⌘S</Kbd>
				</SidebarRow>
			</Tooltip>
			<Menu>
				<MenuTrigger render={<IconButton label="More ways to save" />}>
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
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder={message ?? 'Version name'}
							aria-label="Version name"
							className="min-w-0 flex-1"
						/>
						<Button type="submit" variant="solid" intent="primary">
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
							'text-faint ease-out-quint size-(--icon-sm) transition-transform duration-150',
							isOpen && 'rotate-90'
						)}
					/>
				</span>
				<span className="label-fade">{node.name}</span>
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
			isActive={isActive}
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
							? titleOrUntitled(item.baseTitle)
							: fileTitle(workspace, item.path)}
					</span>
				)}
			</Button>
			<span className="flex shrink-0 items-center group-focus-within/file:hidden group-hover/file:hidden">
				<ActorStack authors={item.authors} />
			</span>
			<span className="hidden shrink-0 items-center gap-0.5 group-focus-within/file:flex group-hover/file:flex">
				{canOpenPage ? (
					<IconButton label="Open page" onClick={() => workspace.tabs.open(item.path)}>
						<FileTextIcon />
					</IconButton>
				) : null}
				<IconButton label="Discard changes" onClick={discard}>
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
		[from, fromTitle != null ? titleOrUntitled(fromTitle) : fileTitle(workspace, from)],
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
