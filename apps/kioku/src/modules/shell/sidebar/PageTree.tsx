import { useCompute, useFeatureState, useListener } from 'feature-react/state';
import React from 'react';
import {
	EllipsisIcon,
	FileTextIcon,
	FolderIcon,
	IconButton,
	Menu,
	MenuContent,
	MenuItem,
	MenuSeparator,
	MenuShortcut,
	MenuTrigger,
	PlusIcon,
	PointerMenu,
	Spinner,
	Table2Icon,
	TreeRow,
	tryOrTell,
	type TPointerMenuProps
} from '@/components';
import { cn } from '@/lib';
import {
	$shownViews,
	DEFAULT_VIEW,
	layoutOf,
	newRowInTab,
	readDatabaseAhead,
	shownView,
	showView,
	type TDatabaseSchema,
	type TView
} from '../../database';
import {
	IconGlyph,
	isPeekClick,
	opensPage,
	openTargetOf,
	showsMovingBelow,
	useIsReadOnly,
	usePageIcon,
	useShownTitle,
	useWorkspace,
	type TOpenTarget,
	type TTreeNode,
	type WorkspaceCx
} from '../../workspace';
import { STATE_DOT } from '../backup/BackupBadge';
import { pageActions, type TPageAction } from '../page-menu/page-actions';
import { LastEditedFooter } from '../page-menu/PageMenu';
import { RenameField } from '../RenameField';
import type { ShellCx } from '../ShellCx';
import { treeRowProps, type TTreeDrag } from './tree-drag';

/**
 * Pages or Favorites as ARIA's tree, one Tab stop with a roving focus: the row last focused, or the first row while
 * none was or it went. Each row takes the keys of VS Code's explorer: ↑ and ↓ move, → opens a row or goes to its
 * first row inside, ← closes it or goes to its parent, Home and End go to the ends, Enter opens the page, and Shift+F10
 * or the context-menu key opens the row's menu.
 */
export const PageTree: React.FC<{ label: string; nodes: TTreeNode[]; isFavorite?: boolean }> = (
	props
) => {
	const { label, nodes, isFavorite = false } = props;
	const workspace = useWorkspace();
	const { shell } = React.use(TreeContext);
	const ref = React.useRef<HTMLDivElement>(null);
	const [stop, setStop] = React.useState<string | null>(null);
	// Rows fold and go with the tree and its expanded rows, so the stop goes back to the first row when its row does
	const expanded = useFeatureState(shell.$expanded);
	React.useEffect(() => {
		if (
			stop != null &&
			ref.current?.querySelector(`[data-tree-key="${CSS.escape(stop)}"]`) == null
		) {
			setStop(null);
		}
	}, [stop, expanded, nodes]);
	const value = React.useMemo(() => ({ stop, setStop }), [stop]);
	return (
		<TreeStopContext value={value}>
			<div ref={ref} role="tree" aria-label={label} className="flex flex-col">
				{rowKeys(workspace, nodes).map(([key, node], i) => (
					<TreeItem
						key={key}
						node={node}
						depth={0}
						parent=""
						isFavorite={isFavorite}
						isFirst={i === 0}
					/>
				))}
			</div>
		</TreeStopContext>
	);
};

/** The key of the tree's row that holds its Tab stop, `null` for its first row */
const TreeStopContext = React.createContext<{
	stop: string | null;
	setStop: (key: string) => void;
}>({ stop: null, setStop: () => {} });

/** The row a key moves to from `row`, in the order the tree shows its rows */
function treeTarget(row: HTMLElement, key: string): HTMLElement | undefined {
	const rows = Array.from(
		row.closest('[role="tree"]')?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []
	);
	const at = rows.indexOf(row);
	const level = (el: HTMLElement | undefined): number =>
		Number(el?.getAttribute('aria-level') ?? 0);
	switch (key) {
		case 'ArrowDown':
			return rows[at + 1];
		case 'ArrowUp':
			return rows[at - 1];
		case 'Home':
			return rows[0];
		case 'End':
			return rows.at(-1);
		case 'child':
			return level(rows[at + 1]) > level(row) ? rows[at + 1] : undefined;
		case 'parent':
			return rows.slice(0, at).findLast((el) => level(el) < level(row));
		default:
			return undefined;
	}
}

/** The shell, the drag and the databases' views, for every row of the tree */
export const TreeContext = React.createContext<TTreeContext>(null as unknown as TTreeContext);

export interface TTreeContext {
	shell: ShellCx;
	drag: TTreeDrag;
	/** Every database by folder, as Rust reads them, whose views show under it */
	schemas: ReadonlyMap<string, TDatabaseSchema>;
}

/** Whether your edits have waited long enough for the footer to say "Not in a version yet" */
export const OverdueContext = React.createContext(false);

// Memoized, since a tree renders again as rows expand or a page opens, and a row then renders only when its own
// props or what it reads change
const TreeItem: React.FC<TTreeItemProps> = React.memo((props) => {
	const {
		node,
		depth,
		parent,
		isFavorite: isFavoriteRow = false,
		inFavorites = isFavoriteRow,
		isFirst = false
	} = props;
	const workspace = useWorkspace();
	const { shell, drag, schemas } = React.use(TreeContext);
	const isReadOnly = useIsReadOnly();
	const { stop, setStop } = React.use(TreeStopContext);
	// Favorites and Pages expand their rows apart, as in Notion
	const key = `${inFavorites ? 'f:' : ''}${node.path}`;
	const isStop = stop === key || (stop == null && isFirst);
	const isShown = useCompute(workspace.tabs.$path, (p) => p === node.path, [node.path]);
	const hasChanges = useCompute(
		workspace.versions.$changes,
		(changes) => changes.some((c) => c.path === node.path || c.path.startsWith(`${node.path}/`)),
		[node.path]
	);
	// "Not in a version yet" once the edits have waited
	const isVersionOverdue = React.use(OverdueContext);
	const dot = hasChanges && isVersionOverdue ? 'yours' : null;
	// The folder holding this row's children in the tree: its own path, or a page's folder of subpages. A database's
	// rows aren't in the tree, as in Notion, so opening one doesn't expand the database.
	const holder =
		node.kind === 'page' ? (node.companion ?? null) : node.kind === 'folder' ? node.path : null;
	// Also while the open page moves inside it, so the move shows at once where the page goes
	const holdsOpenPage = useCompute(
		workspace.tabs.$path,
		(p) =>
			p != null && ((holder != null && p.startsWith(`${holder}/`)) || showsMovingBelow(node, p)),
		[holder, node]
	);
	// Kept on this device, so a reload opens the same rows
	const isExpanded = useCompute(shell.$expanded, (list) => list.includes(key), [key]);
	const setIsExpanded = (next: boolean): void => shell.setExpanded(key, next);
	// Opening a page inside, from a link or search, reveals it like Notion's sidebar does
	React.useEffect(() => {
		if (holdsOpenPage) {
			shell.setExpanded(key, true);
		}
	}, [holdsOpenPage, shell, key]);
	const [isRenaming, setIsRenaming] = React.useState(false);
	const isFolder = node.kind === 'folder';
	// Any page can hold subpages, kept in the folder of the same name next to it
	const folderInside = node.folder;
	const canHoldPages = node.kind !== 'database';
	// A database's views, in database.yaml's order; one without any shows Kioku's default view
	const views = node.kind === 'database' ? viewsOf(schemas.get(node.path)) : NO_VIEWS;
	const canExpand = isFolder || node.children.length > 0 || views.length > 0;
	// An expanded database marks the view it shows rather than itself, and draws no fill of its own, hovered or not
	const isActive = isShown && !(views.length > 0 && isExpanded);
	const isCurrentWithin = isShown && !isActive;
	const canRename = node.kind === 'page' && !isReadOnly;
	// As typed in the page's title, before the rename to it is written
	const title = useShownTitle(node.path, node.title);
	const shownIcon = usePageIcon(node.path);
	const isFavorite = useCompute(workspace.tree.$favorites, (list) => list.includes(node.path), [
		node.path
	]);
	const Icon =
		node.kind === 'database' ? Table2Icon : node.kind === 'page' ? FileTextIcon : FolderIcon;

	// MARK: - Actions

	const canPeek = node.kind === 'page';

	// A plain folder opens as a list of its pages and shows them in the tree too
	const open = (target: TOpenTarget): void => {
		if (isFolder && target === 'current-tab') {
			setIsExpanded(true);
		}
		workspace.tabs.open(node.path, target);
	};

	const newPageInside = (): void => {
		setIsExpanded(true);
		void workspace.maker.createPage(folderInside);
	};

	const newDatabaseInside = (): void => {
		setIsExpanded(true);
		void tryOrTell("Couldn't make the database", () =>
			workspace.maker.createDatabase(folderInside)
		);
	};

	const actions = pageActions({
		workspace,
		shell,
		path: node.path,
		place: 'sidebar',
		kind: node.kind,
		isFavorite,
		page: null,
		settings: null,
		isTextMode: false,
		sidebar: {
			rename: canRename ? () => setIsRenaming(true) : undefined,
			newPageInside: canHoldPages ? newPageInside : undefined,
			newDatabaseInside: canHoldPages ? newDatabaseInside : undefined
		}
	});

	// A page's or database's menu ends in who edited it last, as Notion's sidebar menu does; a plain folder has none
	const lastEdited = isFolder ? null : <LastEditedFooter path={node.path} />;

	// ⌘⇧R renames the open page here, in its row, when the row shows
	useListener(shell.$renamingPath, ({ value: asked }) => {
		if (asked === node.path && canRename && !isFavoriteRow) {
			shell.$renamingPath.set(null);
			setIsRenaming(true);
		}
	});

	// Right-click opens the row's "…" menu at the pointer, as Notion's sidebar does
	const [menuAt, setMenuAt] = React.useState<TPointerMenuProps['at']>(null);
	const onContextMenu = (e: React.MouseEvent<HTMLElement>): void => {
		e.preventDefault();
		// The context-menu key gives no pointer, so the menu opens under the row's label
		const isFromKeys = e.clientX === 0 && e.clientY === 0;
		const owner = e.currentTarget;
		setMenuAt({ ...(isFromKeys ? menuSpot(owner) : { x: e.clientX, y: e.clientY }), owner });
	};
	const onKeyDown = (e: React.KeyboardEvent<HTMLElement>): void => {
		// Keys in the row's own buttons and its rename field are theirs
		if (isRenaming || e.target !== e.currentTarget || e.metaKey || e.altKey || e.ctrlKey) {
			return;
		}
		const row = e.currentTarget;
		const go = (to: string): void => treeTarget(row, to)?.focus();
		if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
			setMenuAt({ ...menuSpot(row), owner: row });
		} else if (e.shiftKey) {
			return;
		} else if (e.key === 'Enter') {
			open('current-tab');
		} else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
			go(e.key);
		} else if (e.key === 'ArrowRight') {
			if (canExpand && !isExpanded) {
				setIsExpanded(true);
			} else {
				go('child');
			}
		} else if (e.key === 'ArrowLeft') {
			if (canExpand && isExpanded) {
				setIsExpanded(false);
			} else {
				go('parent');
			}
		} else {
			return;
		}
		e.preventDefault();
	};

	// MARK: - UI

	const isOpen = canExpand && isExpanded;
	// The rows inside render after what the person waits for, as a row expanded to reveal a page opened elsewhere, such
	// as from Favorites or a link, adds dozens of rows that the page's own reads and drawing come before
	const areRowsShown = React.useDeferredValue(isOpen);
	const isDragged = drag.dragging?.item.node.path === node.path;
	const isDropInside = drag.dragging?.drop?.inside === key;

	return (
		<>
			<TreeRow
				render={
					<div
						role="treeitem"
						tabIndex={isStop ? 0 : -1}
						aria-label={title}
						aria-level={depth + 1}
						aria-expanded={canExpand ? isExpanded : undefined}
						aria-selected={isActive}
						aria-busy={node.isMoving === true ? true : undefined}
					/>
				}
				isCurrent={isActive}
				isCurrentWithin={isCurrentWithin}
				onFocus={(e: React.FocusEvent<HTMLElement>) => {
					if (e.target === e.currentTarget) {
						setStop(key);
					}
				}}
				{...treeRowProps({ key, node, parent, depth, isFavorite: isFavoriteRow, isOpen })}
				onPointerDown={(e: React.PointerEvent<HTMLElement>) => {
					// The page is read as the button goes down, so it shows as the click opens it
					if (e.button === 0 && !isRenaming) {
						if (node.kind === 'database') {
							readDatabaseAhead(workspace, node.path);
						} else {
							workspace.readAhead(node.path);
						}
					}
					if (!isRenaming && !isReadOnly) {
						drag.start({ node, isFavorite: isFavoriteRow }, e);
					}
				}}
				onClick={(e: React.MouseEvent) => {
					if (e.button !== 0 || isRenaming || drag.wasDropped()) {
						return;
					}
					if (canPeek && isPeekClick(e)) {
						workspace.peekPage(node.path);
					} else {
						open(openTargetOf(e));
					}
				}}
				// Middle click opens the page in a tab behind; on mouse down it would start scrolling
				onMouseDown={(e: React.MouseEvent) => {
					if (e.button === 1) {
						e.preventDefault();
					}
				}}
				onMouseUp={(e: React.MouseEvent) => {
					if (e.button === 1 && !isRenaming) {
						open('background-tab');
					}
				}}
				onKeyDown={onKeyDown}
				onContextMenu={isRenaming ? undefined : onContextMenu}
				depth={depth}
				icon={
					shownIcon != null ? (
						<IconGlyph icon={shownIcon.icon} owner={shownIcon.owner} size="sidebar" />
					) : (
						<Icon />
					)
				}
				isExpanded={isExpanded}
				onExpandedChange={canExpand ? setIsExpanded : undefined}
				expandLabel={
					node.kind === 'database'
						? isExpanded
							? 'Hide views'
							: 'Show views'
						: isExpanded
							? 'Hide pages inside'
							: 'Show pages inside'
				}
				status={
					dot != null ? (
						<span data-state={dot} className={cn('mr-1 size-1.5 rounded-full', STATE_DOT[dot])} />
					) : undefined
				}
				actions={
					<>
						{isReadOnly ? null : canHoldPages ? (
							<IconButton label="New page inside" tabIndex={-1} onClick={newPageInside}>
								<PlusIcon />
							</IconButton>
						) : (
							// A database's +, as its New: a row from its default template, opened here
							<IconButton
								label="New page inside"
								tabIndex={-1}
								onClick={() =>
									void tryOrTell("Couldn't add the page", () => newRowInTab(workspace, node.path))
								}
							>
								<PlusIcon />
							</IconButton>
						)}
						<TreeItemMenu actions={actions} foot={lastEdited} />
					</>
				}
				className={cn(
					isDragged && 'opacity-40',
					node.isMoving === true && 'animate-moving',
					isDropInside &&
						'bg-primary/15 data-current:bg-primary/15 not-data-current:hover:bg-primary/15'
				)}
			>
				{isRenaming ? (
					<RenameField
						path={node.path}
						onDone={() => setIsRenaming(false)}
						// size: a name field inside the row, a regular control's height in the row's 32
						className="control-regular bg-base-100 shadow-card -ml-1 h-(--control-h) flex-1 rounded px-1 leading-(--control-h)"
					/>
				) : (
					<span className="label-fade flex-1">{title}</span>
				)}
				{/* A move still on its way after a moment, see `FileTree.showMove` */}
				{node.isMoving === true ? (
					<span className="animate-moving-in mr-1 flex">
						<Spinner />
					</span>
				) : null}
			</TreeRow>
			<PointerMenu at={menuAt} onClose={() => setMenuAt(null)} className="w-(--w-menu)">
				<TreeActionRows actions={actions} />
				{lastEdited}
			</PointerMenu>
			{areRowsShown
				? views.map((view) => (
						<ViewItem
							key={`${key}:view:${view.name}`}
							treeKey={`${key}:view:${view.name}`}
							folder={node.path}
							view={view}
							views={views}
							depth={depth + 1}
						/>
					))
				: null}
			{areRowsShown
				? rowKeys(workspace, node.children).map(([key, child]) => (
						<TreeItem
							key={key}
							node={child}
							depth={depth + 1}
							parent={folderInside}
							inFavorites={inFavorites}
						/>
					))
				: null}
		</>
	);
});

const NO_VIEWS: readonly TView[] = [];

/** A database's views as the sidebar lists them: its own, or Kioku's default view while it has none */
function viewsOf(schema: TDatabaseSchema | undefined): readonly TView[] {
	if (schema == null) {
		return NO_VIEWS;
	}
	return schema.views.length > 0 ? schema.views : [DEFAULT_VIEW];
}

/**
 * One of a database's views under it, as Notion's sidebar lists them: a click opens the database on that view, here
 * or, with ⌘ or the middle button, in a tab behind. It is marked while its database shows it. It moves and opens with
 * the tree's keys, and a drag doesn't take it, as a view belongs to its database.
 */
const ViewItem: React.FC<TViewItemProps> = (props) => {
	const { treeKey, folder, view, views, depth } = props;
	const workspace = useWorkspace();
	const { stop, setStop } = React.use(TreeStopContext);
	const { root } = workspace;
	// The view picked last, else the database's first, as its view bar shows it
	const isShownView = useCompute($shownViews, () => {
		const name = shownView(root, folder);
		const shown = views.some((v) => v.name === name) ? name : views[0]?.name;
		return shown === view.name;
	}, [root, folder, views, view.name]);
	const isOpenHere = useCompute(workspace.tabs.$path, (p) => p === folder, [folder]);
	const isActive = isOpenHere && isShownView;
	const Icon = layoutOf(view).icon;
	const open = (target: TOpenTarget): void => {
		showView(root, folder, view.name);
		workspace.tabs.open(folder, target);
	};
	const onKeyDown = (e: React.KeyboardEvent<HTMLElement>): void => {
		if (e.target !== e.currentTarget || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) {
			return;
		}
		const row = e.currentTarget;
		if (e.key === 'Enter') {
			open('current-tab');
		} else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
			treeTarget(row, e.key)?.focus();
		} else if (e.key === 'ArrowLeft') {
			treeTarget(row, 'parent')?.focus();
		} else {
			return;
		}
		e.preventDefault();
	};
	return (
		<TreeRow
			render={
				<div
					role="treeitem"
					tabIndex={stop === treeKey ? 0 : -1}
					aria-label={view.name}
					aria-level={depth + 1}
					aria-selected={isActive}
				/>
			}
			isCurrent={isActive}
			data-tree-view-of={folder}
			onFocus={(e: React.FocusEvent<HTMLElement>) => {
				if (e.target === e.currentTarget) {
					setStop(treeKey);
				}
			}}
			{...opensPage(open)}
			onKeyDown={onKeyDown}
			depth={depth}
			icon={<Icon className="text-faint" />}
		>
			<span className="label-fade flex-1">{view.name}</span>
		</TreeRow>
	);
};

interface TViewItemProps {
	/** Its key in the tree, for the tree's Tab stop */
	treeKey: string;
	/** Its database's folder */
	folder: string;
	view: TView;
	/** Every view of its database, in order */
	views: readonly TView[];
	depth: number;
}

interface TTreeItemProps {
	node: TTreeNode;
	depth: number;
	/** The folder the row is in, `''` for the top level and for a favorite */
	parent: string;
	/** A favorite itself, at the top of Favorites */
	isFavorite?: boolean;
	/** Under Favorites, a favorite or a page inside one */
	inFavorites?: boolean;
	/** The tree's first row, its Tab stop while no other row has been focused */
	isFirst?: boolean;
}

/** Where a row's menu opens from the keyboard: under its start, as a click there would put it */
function menuSpot(row: HTMLElement): { x: number; y: number } {
	const box = row.getBoundingClientRect();
	return { x: box.left + 8, y: box.bottom };
}

/** The row's actions behind "…", the same as its right-click menu, and `foot` under them */
const TreeItemMenu: React.FC<{ actions: TPageAction[][]; foot: React.ReactNode }> = (props) => {
	const { actions, foot } = props;
	return (
		<Menu>
			<MenuTrigger
				render={
					// Out of the Tab order, so the tree is one stop; Shift+F10 opens the same menu
					<IconButton label="More" tabIndex={-1}>
						<EllipsisIcon />
					</IconButton>
				}
			/>
			{/* Beside the ⋯, its top at the row's, as Notion's, so the rows under it stay in sight */}
			<MenuContent side="right" align="start" className="w-(--w-menu)">
				<TreeActionRows actions={actions} />
				{foot}
			</MenuContent>
		</Menu>
	);
};

const TreeActionRows: React.FC<{ actions: TPageAction[][] }> = (props) =>
	props.actions.map((group, g) => (
		<React.Fragment key={group[0]?.id}>
			{g > 0 ? <MenuSeparator /> : null}
			{group.map((action) => (
				<MenuItem
					key={action.id}
					intent={action.isDanger === true ? 'error' : 'neutral'}
					onClick={action.run}
				>
					<action.icon />
					{action.label}
					{action.shortcut != null ? <MenuShortcut>{action.shortcut}</MenuShortcut> : null}
				</MenuItem>
			))}
		</React.Fragment>
	));

/*
 * Rows keyed by who their page is, so a row and its open menu stay as the page is renamed. A page's old path keeps
 * its key until the tree is read again, so one made there meanwhile falls back to its path rather than share it.
 */
function rowKeys(workspace: WorkspaceCx, nodes: TTreeNode[]): [string, TTreeNode][] {
	const seen = new Set<string>();
	return nodes.map((node) => {
		const key = workspace.paths.pageKey(node.path);
		if (seen.has(key)) {
			return [node.path, node];
		}
		seen.add(key);
		return [key, node];
	});
}
