import { useCompute, useFeatureState } from 'feature-react/state';
import {
	CalendarDays,
	CalendarRange,
	ChevronDown,
	ChevronRight,
	FileText,
	Folder,
	Plus,
	Search,
	Sun,
	Table2,
	Trash2
} from 'lucide-react';
import React from 'react';
import { Button, Kbd } from '@/components';
import { cn } from '@/lib';
import {
	JOURNAL_FOLDER,
	REVIEW_FOLDER,
	TEMPLATE_FOLDER,
	useWorkspace,
	type TTreeNode
} from '../workspace';
import { SyncButton } from './SyncButton';

export const Sidebar: React.FC<TSidebarProps> = (props) => {
	const { onSearch, onSwitch, onClose } = props;
	const workspace = useWorkspace();
	const tree = useFeatureState(workspace.$tree);

	return (
		<nav aria-label="Sidebar" className="flex w-[248px] shrink-0 flex-col">
			<div data-tauri-drag-region className="h-11 shrink-0" />
			<div className="px-2">
				<WorkspaceMenu onSwitch={onSwitch} onClose={onClose} />
				<div className="mt-1 flex flex-col gap-px">
					<NavButton icon={Search} label="Search" shortcut="⌘K" onClick={onSearch} />
					<NavButton
						icon={Sun}
						label="Today"
						shortcut="⌘J"
						onClick={() => void workspace.openToday()}
					/>
					<NavButton
						icon={CalendarRange}
						label="Weekly review"
						onClick={() => void workspace.openWeeklyReview()}
					/>
				</div>
			</div>

			<div className="mt-4 flex items-center px-4 pb-1">
				<span className="text-fg-3 flex-1 text-xs font-medium">Pages</span>
				<Button
					size="icon-xs"
					aria-label="New page"
					title="New page (⌘N)"
					onClick={() => void workspace.createPage('')}
				>
					<Plus />
				</Button>
			</div>
			<div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
				{tree.map((node) => (
					<TreeItem key={node.path} node={node} depth={0} />
				))}
			</div>

			<div className="border-border-1 flex flex-col gap-px border-t p-2">
				<ChangesButton />
				<SyncButton />
			</div>
		</nav>
	);
};

interface TSidebarProps {
	onSearch: () => void;
	onSwitch: () => void;
	onClose: () => void;
}

const NavButton: React.FC<TNavButtonProps> = (props) => {
	const { icon: Icon, label, shortcut, onClick } = props;
	return (
		<button
			type="button"
			onClick={onClick}
			className="group text-fg-2 hover:bg-hover hover:text-fg flex h-7 items-center gap-2 rounded-md px-2 text-sm"
		>
			<Icon className="text-fg-3 group-hover:text-fg-2 size-4" />
			<span className="flex-1 text-left">{label}</span>
			{shortcut != null ? (
				<Kbd className="opacity-0 group-hover:opacity-100">{shortcut}</Kbd>
			) : null}
		</button>
	);
};

interface TNavButtonProps {
	icon: React.FC<{ className?: string }>;
	label: string;
	shortcut?: string;
	onClick: () => void;
}

const WorkspaceMenu: React.FC<{ onSwitch: () => void; onClose: () => void }> = (props) => {
	const { onSwitch, onClose } = props;
	const workspace = useWorkspace();
	const [isOpen, setIsOpen] = React.useState(false);
	return (
		<div className="relative">
			<button
				type="button"
				onClick={() => setIsOpen(!isOpen)}
				className="hover:bg-hover flex h-8 w-full items-center gap-2 rounded-md px-2"
			>
				<span className="bg-primary text-2xs text-on-primary flex size-5 items-center justify-center rounded-[5px] font-semibold">
					{workspace.info.name.charAt(0).toUpperCase()}
				</span>
				<span className="text-fg flex-1 truncate text-left text-sm font-semibold">
					{workspace.info.name}
				</span>
				<ChevronDown className="text-fg-3 size-3.5" />
			</button>
			{isOpen ? (
				<>
					<div className="fixed inset-0 z-10" onClick={() => setIsOpen(false)} />
					<div className="bg-popover shadow-pop absolute top-9 right-0 left-0 z-20 rounded-lg p-1">
						<p className="text-2xs text-fg-3 truncate px-2 py-1">{workspace.root}</p>
						<MenuItem
							label="Open another workspace…"
							onClick={() => (setIsOpen(false), onSwitch())}
						/>
						<MenuItem label="Close workspace" onClick={() => (setIsOpen(false), onClose())} />
					</div>
				</>
			) : null}
		</div>
	);
};

const MenuItem: React.FC<{ label: string; onClick: () => void }> = (props) => {
	const { label, onClick } = props;
	return (
		<button
			type="button"
			onClick={onClick}
			className="text-fg hover:bg-hover flex h-7 w-full items-center rounded-md px-2 text-left text-sm"
		>
			{label}
		</button>
	);
};

const FOLDER_ICONS: Record<string, React.FC<{ className?: string }>> = {
	[JOURNAL_FOLDER]: CalendarDays,
	[REVIEW_FOLDER]: CalendarRange
};

const TreeItem: React.FC<TTreeItemProps> = (props) => {
	const { node, depth } = props;
	const workspace = useWorkspace();
	const isActive = useCompute(workspace.$openPath, (p) => p === node.path, [node.path]);
	const marker = useCompute(
		workspace.versions.$changes,
		(changes) => {
			const inside = changes.filter(
				(c) => c.path === node.path || c.path.startsWith(`${node.path}/`)
			);
			return inside.some((c) => c.origin === 'outside')
				? 'outside'
				: inside.length > 0
					? 'yours'
					: null;
		},
		[node.path]
	);
	const [isExpanded, setIsExpanded] = React.useState(() => node.path === JOURNAL_FOLDER);
	const isFolder = node.kind === 'folder';
	const Icon =
		node.kind === 'database'
			? Table2
			: node.kind === 'page'
				? FileText
				: (FOLDER_ICONS[node.path] ?? Folder);

	const onClick = (): void => {
		if (isFolder) {
			setIsExpanded(!isExpanded);
			return;
		}
		workspace.open(node.path);
	};

	const onDelete = (e: React.MouseEvent): void => {
		e.stopPropagation();
		const what = node.kind === 'page' ? 'page' : 'folder and everything in it';
		if (
			window.confirm(
				`Delete “${node.title}” ${what}? Until you save a version, you can revert this in Changes.`
			)
		) {
			void workspace.remove(node.path);
		}
	};

	return (
		<div>
			<div
				role="button"
				aria-label={node.title}
				tabIndex={0}
				onClick={onClick}
				onKeyDown={(e) => e.key === 'Enter' && onClick()}
				style={{ paddingLeft: 8 + depth * 14 }}
				className={cn(
					'group text-fg-2 hover:bg-hover hover:text-fg flex h-7 items-center gap-1.5 rounded-md pr-1 text-sm',
					isActive && 'bg-press text-fg'
				)}
			>
				{isFolder ? (
					<ChevronRight
						className={cn(
							'text-fg-3 size-3 shrink-0 transition-transform',
							isExpanded && 'rotate-90'
						)}
					/>
				) : null}
				<Icon className="text-fg-3 size-4 shrink-0" />
				<span
					className={cn('min-w-0 flex-1 truncate', node.path === TEMPLATE_FOLDER && 'text-fg-3')}
				>
					{node.title}
				</span>
				{marker != null ? (
					<span
						title={marker === 'outside' ? 'Changed outside Kioku' : 'Edited since the last version'}
						className={cn(
							'size-1.5 shrink-0 rounded-full group-hover:hidden',
							marker === 'outside' ? 'bg-attention' : 'bg-fg-3/60'
						)}
					/>
				) : null}
				{isFolder ? (
					<Button
						size="icon-xs"
						aria-label="New page in folder"
						className="hidden size-5 group-hover:inline-flex"
						onClick={(e) => {
							e.stopPropagation();
							setIsExpanded(true);
							void workspace.createPage(node.path);
						}}
					>
						<Plus />
					</Button>
				) : null}
				<Button
					size="icon-xs"
					aria-label="Delete"
					className="hidden size-5 group-hover:inline-flex"
					onClick={onDelete}
				>
					<Trash2 />
				</Button>
			</div>
			{isFolder && isExpanded
				? node.children.map((child) => <TreeItem key={child.path} node={child} depth={depth + 1} />)
				: null}
		</div>
	);
};

interface TTreeItemProps {
	node: TTreeNode;
	depth: number;
}

/** Shows what isn't in a version yet and opens the Changes panel */
const ChangesButton: React.FC = () => {
	const workspace = useWorkspace();
	const outside = useFeatureState(workspace.versions.$outside).length;
	const yours = useFeatureState(workspace.versions.$yours).length;
	const panel = useFeatureState(workspace.$panel);

	const label =
		outside > 0
			? `${outside} to review`
			: yours > 0
				? `${yours} ${yours === 1 ? 'edit' : 'edits'} not in a version`
				: 'All saved in versions';
	return (
		<button
			type="button"
			onClick={() => workspace.togglePanel('changes')}
			className={cn(
				'hover:bg-hover flex h-8 items-center gap-2 rounded-md px-2 text-sm',
				panel === 'changes' && 'bg-hover',
				outside > 0 ? 'text-fg' : 'text-fg-2'
			)}
		>
			<span
				className={cn(
					'size-2 rounded-full',
					outside > 0 ? 'bg-attention' : yours > 0 ? 'bg-primary' : 'bg-success'
				)}
			/>
			<span className="flex-1 truncate text-left">{label}</span>
			{outside > 0 && yours > 0 ? <span className="text-fg-3 text-xs">+{yours}</span> : null}
		</button>
	);
};
