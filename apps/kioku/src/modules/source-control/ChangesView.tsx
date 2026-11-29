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
	Tooltip
} from '@/components';
import { DATABASE_FILE, type Version } from '@/environment';
import { cn, relativeTime, useNow } from '@/lib';
import { isSameReview, PageIcon, pageTitle, parentPath, useWorkspace } from '../workspace';
import { AuthorStack } from './AuthorAvatar';
import { changeTree, type TChangeNode } from './change-tree';
import { discardAll, discardChange, openReviewFrom } from './review-actions';
import type { TReviewItem } from './review-items';
import { StatusLetter } from './StatusLetter';
import { onTreeKeyDown } from './tree-keys';

/**
 * Changes, like VS Code's: the next version's name with Save version, then every file not in a version yet as a
 * tree with who changed it. With nothing to save it says so, with when the last version was made and a way to
 * History.
 */
export const ChangesView: React.FC<TChangesViewProps> = (props) => {
	const { items, lastVersion, onShowHistory } = props;
	const hasYours = items.some((i) => !i.isOutside);
	if (!items.length) {
		return <AllSaved lastVersion={lastVersion} onShowHistory={onShowHistory} />;
	}
	return (
		<div className="group/changes flex min-h-0 flex-1 flex-col">
			<div className="flex shrink-0 items-center gap-1 px-2 pb-1.5">
				{hasYours ? <VersionName /> : <span className="flex-1" />}
				{hasYours ? <SaveVersion /> : null}
				<DiscardAll items={items} />
			</div>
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
	onShowHistory: () => void;
}

/** Changes with nothing to save: that all is saved, when the last version was made, and a way to History */
const AllSaved: React.FC<Omit<TChangesViewProps, 'items'>> = (props) => {
	const { lastVersion, onShowHistory } = props;
	const now = useNow(30_000);
	return (
		<div className="flex flex-col gap-0.5 px-4 py-3">
			<p className="text-foreground text-sm">All saved</p>
			{lastVersion != null ? (
				<p className="text-muted-foreground-2 text-xs">
					Last version {relativeTime(lastVersion.time * 1000, now)} ·{' '}
					<button
						type="button"
						onClick={onShowHistory}
						className="text-muted-foreground-1 hover:text-foreground focus-visible:outline-ring rounded-sm underline-offset-2 outline-none hover:underline"
					>
						See history
					</button>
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

/** Discard all behind a confirm, shown while the pointer is over Changes */
const DiscardAll: React.FC<{ items: TReviewItem[] }> = (props) => {
	const { items } = props;
	const workspace = useWorkspace();
	const [isConfirming, setIsConfirming] = React.useState(false);
	return (
		<>
			<IconButton
				label="Discard all changes"
				size="2xs"
				className="shrink-0 opacity-0 transition-opacity duration-100 group-hover/changes:opacity-100 focus-visible:opacity-100"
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
