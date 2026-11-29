import { useFeatureState } from 'feature-react/state';
import { ArrowRight, Check, ChevronDown, ChevronRight, FileText, Undo2 } from 'lucide-react';
import React from 'react';
import {
	Button,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	IconButton,
	Input,
	Tooltip
} from '@/components';
import { DATABASE_FILE, type Version } from '@/environment';
import { cn, relativeTime, useNow } from '@/lib';
import { isSameReview, PageIcon, pageTitle, parentPath, useWorkspace } from '../workspace';
import { AuthorStack } from './AuthorAvatar';
import { changeTree, type TChangeNode } from './change-tree';
import { StatusWord } from './FileLine';
import { discardChange, openReviewFrom } from './review-actions';
import type { TReviewItem } from './review-items';
import { onTreeKeyDown } from './tree-keys';

/**
 * Changes, like VS Code's: the next version's name with Save version while you have changes, then every file not in
 * a version yet as a tree with who changed it. With nothing to save it says so, with when the last version was made.
 */
export const ChangesView: React.FC<TChangesViewProps> = (props) => {
	const { items, lastVersion } = props;
	const hasYours = items.some((i) => !i.isOutside);
	if (!items.length) {
		return <AllSaved lastVersion={lastVersion} />;
	}
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			{hasYours ? (
				<div className="flex shrink-0 items-center gap-1 px-2 pt-0.5 pb-1.5">
					<VersionName />
					<SaveVersion />
				</div>
			) : null}
			<div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
				<ChangeTree items={items} />
			</div>
		</div>
	);
};

interface TChangesViewProps {
	items: TReviewItem[];
	/** The newest version, `undefined` while History loads and `null` without one */
	lastVersion: Version | null | undefined;
}

/** Changes with nothing to save: that all is saved, and when the last version was made */
const AllSaved: React.FC<Omit<TChangesViewProps, 'items'>> = (props) => {
	const { lastVersion } = props;
	const now = useNow(30_000);
	return (
		<div className="flex flex-col gap-0.5 px-4 py-2">
			<p className="text-foreground text-sm">All saved</p>
			{lastVersion != null ? (
				<p className="text-muted-foreground-2 text-xs">
					Last version {relativeTime(lastVersion.time * 1000, now)}
				</p>
			) : null}
		</div>
	);
};

/** VS Code's Commit beside the version's name: saves your changes as a version, as ⌘S does */
const SaveVersion: React.FC = () => {
	const workspace = useWorkspace();
	return (
		<Tooltip content="Save version" shortcut="⌘S">
			{/* "Save" fits beside the name in a narrow sidebar, like VS Code's Commit */}
			<Button
				variant="ghost"
				size="xs"
				aria-label="Save version"
				className="shrink-0"
				onClick={() => void workspace.versions.save()}
			>
				<Check />
				Save
			</Button>
		</Tooltip>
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
			className="min-w-0 flex-1"
		/>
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
				className={cn(
					ROW,
					'text-muted-foreground-1 focus-visible:outline-ring-inset w-full outline-none'
				)}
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
 * status in words sit on the right; on hover, Open page and Discard take the avatars' place. Discarding a new page
 * deletes it, so it asks first: the next row's Discard moves under the pointer, and a double click would take it too.
 */
const FileRow: React.FC<{ item: TReviewItem; depth: number }> = (props) => {
	const { item, depth } = props;
	const workspace = useWorkspace();
	const openReview = useFeatureState(workspace.$openReview);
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
			className={cn(ROW, 'group/file hover:bg-secondary data-active:bg-secondary relative pr-1.5')}
		>
			<button
				type="button"
				data-tree-row
				data-level={depth}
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
			{/* Your own changes need no avatar */}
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
				<IconButton label="Discard changes" size="2xs" onClick={discard}>
					<Undo2 />
				</IconButton>
			</span>
			<StatusWord status={item.status} />
			<Dialog open={isConfirming} onOpenChange={setIsConfirming}>
				<DialogContent className="max-w-sm">
					<DialogHeader>
						<DialogTitle>Delete {fileTitle(item.path)}?</DialogTitle>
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
							intent="danger"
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
