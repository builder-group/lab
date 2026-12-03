import { useEventCallback } from 'feature-react/state';
import React from 'react';
import { clearSelection, holdSelection } from '@/lib';
import { orderName, type TTreeNode } from '../../workspace';

/*
 * Dragging rows of the sidebar, like Notion's: between two rows a line shows where the page goes, on a row that can
 * hold pages the row lights up and the page goes inside it, after the pages it lists. A page dropped on a database
 * becomes one of its rows, as Move to makes it. A collapsed row opens after the pointer rests on it a moment. Escape
 * cancels. A page never goes into itself or a page inside it. A database's views show under it and stay there: the
 * pointer over them drops after the database, and a database's rows aren't in the sidebar, so they never leave it
 * from here. Favorites reorder among themselves, and a page dropped among them becomes one there.
 *
 * Rows carry where they are as data attributes (`treeRowProps`), and the drop is worked out from the row under the
 * pointer and the tree it was drawn from.
 */

/** A row being dragged */
export interface TTreeDragItem {
	node: TTreeNode;
	/** A top-level row of Favorites, which only moves among the favorites */
	isFavorite: boolean;
}

/** Where a drop puts the dragged row */
export type TTreeDrop =
	| {
			kind: 'place';
			/** The folder it goes into, `''` for the top level */
			folder: string;
			/** Where among the rest of the folder, as the sidebar shows them */
			index: number;
			others: string[];
			/** The row that lights up for a drop inside it */
			inside: string | null;
			line: TDropLine | null;
	  }
	| { kind: 'favorite'; before: string | null; line: TDropLine | null; inside: null };

/** The line between rows, in the tree's scrolled content */
export interface TDropLine {
	top: number;
	left: number;
}

/** What a row says about itself for a drag, as data attributes */
export function treeRowProps(row: TTreeRow): Record<string, string | undefined> {
	return {
		'data-tree-key': row.key,
		'data-tree-path': row.node.path,
		'data-tree-section': row.isFavorite ? 'favorites' : 'pages',
		'data-tree-parent': row.parent,
		'data-tree-depth': String(row.depth),
		'data-tree-open': row.isOpen ? '' : undefined
	};
}

export interface TTreeRow {
	key: string;
	node: TTreeNode;
	/** The folder the row is in, `''` for the top level and for Favorites' own rows */
	parent: string;
	depth: number;
	isFavorite: boolean;
	/** Expanded with rows under it */
	isOpen: boolean;
}

export function useTreeDrag(options: TTreeDragOptions): TTreeDrag {
	const { containerRef } = options;
	const [state, setState] = React.useState<TDragState | null>(null);
	const onDrop = useEventCallback((item: TTreeDragItem, drop: TTreeDrop) =>
		options.onDrop(item, drop)
	);
	const onRest = useEventCallback((key: string) => options.onRest(key));
	const dropOf = useEventCallback((item: TTreeDragItem, x: number, y: number) =>
		findDrop(item, x, y, options.tree(), options.favorites(), containerRef.current)
	);
	// No drop yet: a click right after the window loads is a click
	const droppedAtRef = React.useRef(-Infinity);
	const stopRef = React.useRef<(() => void) | null>(null);

	React.useEffect(() => () => stopRef.current?.(), []);

	const start = React.useCallback(
		(item: TTreeDragItem, event: React.PointerEvent<HTMLElement>): void => {
			if (event.button !== 0 || (event.target as Element).closest('button, input')) {
				return;
			}
			stopRef.current?.();
			const element = event.currentTarget;
			const rect = element.getBoundingClientRect();
			const from = { x: event.clientX, y: event.clientY };
			let isActive = false;
			let drop: TTreeDrop | null = null;
			// The collapsed row the pointer rests on, which opens after a moment
			let resting: { key: string; timer: number } | null = null;

			const rest = (key: string | null): void => {
				if (resting?.key === key) {
					return;
				}
				if (resting != null) {
					window.clearTimeout(resting.timer);
				}
				resting =
					key == null ? null : { key, timer: window.setTimeout(() => onRest(key), REST_MS) };
			};
			const move = (e: PointerEvent): void => {
				if (!isActive && Math.hypot(e.clientX - from.x, e.clientY - from.y) < DRAG_DISTANCE) {
					return;
				}
				if (!isActive) {
					clearSelection();
				}
				isActive = true;
				e.preventDefault();
				scrollNear(containerRef.current, e.clientY);
				drop = dropOf(item, e.clientX, e.clientY);
				rest(drop?.inside ?? null);
				setState({
					item,
					drop,
					x: e.clientX,
					y: e.clientY,
					width: rect.width
				});
			};
			const up = (): void => {
				stop();
				if (isActive) {
					droppedAtRef.current = performance.now();
					if (drop != null) {
						onDrop(item, drop);
					}
				}
			};
			const key = (e: KeyboardEvent): void => {
				if (e.key === 'Escape' && isActive) {
					e.preventDefault();
					e.stopPropagation();
					droppedAtRef.current = performance.now();
					stop();
				}
			};
			const stop = (): void => {
				rest(null);
				window.removeEventListener('pointermove', move);
				window.removeEventListener('pointerup', up);
				window.removeEventListener('pointercancel', stop);
				window.removeEventListener('keydown', key, true);
				releaseSelection();
				stopRef.current = null;
				setState(null);
			};
			window.addEventListener('pointermove', move);
			window.addEventListener('pointerup', up);
			window.addEventListener('pointercancel', stop);
			window.addEventListener('keydown', key, true);
			// A drag never selects text, such as the "Pages" label it passes
			const releaseSelection = holdSelection();
			stopRef.current = stop;
		},
		[containerRef, dropOf, onDrop, onRest]
	);

	const wasDropped = React.useCallback(
		(): boolean => performance.now() - droppedAtRef.current < CLICK_AFTER_DROP_MS,
		[]
	);

	return { dragging: state, start, wasDropped };
}

export interface TTreeDragOptions {
	/** The tree's scrolling element, which holds the rows */
	containerRef: React.RefObject<HTMLElement | null>;
	/** The tree as the sidebar shows it, read when the pointer moves */
	tree: () => TTreeNode[];
	favorites: () => string[];
	onDrop: (item: TTreeDragItem, drop: TTreeDrop) => void;
	/** The pointer rested on the collapsed row of `key` */
	onRest: (key: string) => void;
}

export interface TTreeDrag {
	dragging: TDragState | null;
	/** Call from a row's `onPointerDown` */
	start: (item: TTreeDragItem, event: React.PointerEvent<HTMLElement>) => void;
	/** Whether a drag just ended, so the click it causes doesn't open the row */
	wasDropped: () => boolean;
}

export interface TDragState {
	item: TTreeDragItem;
	drop: TTreeDrop | null;
	x: number;
	y: number;
	width: number;
}

/** The drop at the point, `null` where the row can't go */
function findDrop(
	item: TTreeDragItem,
	x: number,
	y: number,
	tree: TTreeNode[],
	favorites: string[],
	container: HTMLElement | null
): TTreeDrop | null {
	if (container == null) {
		return null;
	}
	const found = document
		.elementsFromPoint(x, y)
		.map((e) => e.closest<HTMLElement>('[data-tree-key], [data-tree-zone], [data-tree-view-of]'))
		.find((e) => e != null && container.contains(e));
	// A database's view stands for the end of its database: the page goes after the database
	const database = found?.dataset['treeViewOf'] != null ? databaseRowOf(found) : null;
	const element = database ?? found;
	if (element == null) {
		return null;
	}
	const zone = element.dataset['treeZone'];
	// The Favorites heading puts the page first among them
	if (zone === 'favorites') {
		const first = container.querySelector<HTMLElement>('[data-tree-section="favorites"]');
		return {
			kind: 'favorite',
			before: favorites.find((favorite) => favorite !== item.node.path) ?? null,
			line: first == null ? null : lineAt(first, container, 'top', 0),
			inside: null
		};
	}
	if (zone === 'end') {
		const rows = container.querySelectorAll<HTMLElement>('[data-tree-section="pages"]');
		const last = rows.item(rows.length - 1) as HTMLElement | null;
		return item.isFavorite ? null : placeAt(item, tree, '', null, lineUnder(last, container));
	}
	const path = element.dataset['treePath'] ?? '';
	const key = element.dataset['treeKey'] ?? '';
	const parent = element.dataset['treeParent'] ?? '';
	const depth = Number(element.dataset['treeDepth'] ?? 0);
	const isOpen = element.dataset['treeOpen'] != null;
	const isFavoriteRow = element.dataset['treeSection'] === 'favorites';
	const rect = element.getBoundingClientRect();
	const part = database != null ? 1 : (y - rect.top) / rect.height;

	if (isFavoriteRow) {
		// Favorites take pages before or after one of them, never inside
		if (path === item.node.path) {
			return null;
		}
		const rest = favorites.filter((favorite) => favorite !== item.node.path);
		const before = part < 0.5 ? path : (rest[rest.indexOf(path) + 1] ?? null);
		return {
			kind: 'favorite',
			before,
			line: lineAt(element, container, part < 0.5 ? 'top' : 'bottom', 0),
			inside: null
		};
	}
	if (item.isFavorite) {
		return null;
	}
	const node = findIn(tree, path);
	if (node == null || isInside(path, item.node)) {
		return null;
	}
	// A database holds pages as its rows, not folders or other databases
	const canHold =
		path !== item.node.path && (node.kind !== 'database' || item.node.kind === 'page');
	// The middle of a row that holds pages puts the page inside it; its edges, before or after it
	const where = canHold && part > 0.25 && part < 0.75 ? 'inside' : part < 0.5 ? 'before' : 'after';
	if (where === 'inside') {
		return placeAt(item, tree, node.folder, null, null, key);
	}
	// After an open row is before its first row inside
	if (where === 'after' && isOpen && node.children.length > 0) {
		const first = node.children[0];
		return placeAt(
			item,
			tree,
			node.folder,
			first?.path ?? null,
			lineAt(element, container, 'bottom', depth + 1)
		);
	}
	const folderNode = parent === '' ? null : findHolder(tree, parent);
	// A plain folder keeps no order, so a row in one goes into the folder
	if (folderNode != null && folderNode.kind === 'folder') {
		const parentRow = container.querySelector<HTMLElement>(
			`[data-tree-section="pages"][data-tree-path="${CSS.escape(folderNode.path)}"]`
		);
		return placeAt(item, tree, parent, null, null, parentRow?.dataset['treeKey'] ?? null);
	}
	const siblings = childrenOf(tree, parent);
	const index = siblings.findIndex((child) => child.path === path) + (where === 'after' ? 1 : 0);
	const before = siblings[index]?.path ?? null;
	// After an open database is after its views
	const edge = where === 'after' && isOpen ? lastViewRow(element) : element;
	return placeAt(
		item,
		tree,
		parent,
		before,
		lineAt(edge, container, where === 'before' ? 'top' : 'bottom', depth)
	);
}

/** The row of the database whose view `view` is, the row above its views */
function databaseRowOf(view: HTMLElement): HTMLElement | null {
	let row = view.previousElementSibling;
	while (row instanceof HTMLElement && row.dataset['treeViewOf'] != null) {
		row = row.previousElementSibling;
	}
	return row instanceof HTMLElement && row.dataset['treeKey'] != null ? row : null;
}

/** The last of the views under a database's `row`, or the row itself when none shows */
function lastViewRow(row: HTMLElement): HTMLElement {
	let last = row;
	while (
		last.nextElementSibling instanceof HTMLElement &&
		last.nextElementSibling.dataset['treeViewOf'] != null
	) {
		last = last.nextElementSibling;
	}
	return last;
}

/** A drop into `folder` before the row at `before`, or last */
function placeAt(
	item: TTreeDragItem,
	tree: TTreeNode[],
	folder: string,
	before: string | null,
	line: TDropLine | null,
	inside: string | null = null
): TTreeDrop | null {
	if (isInside(folder, item.node) || folder === item.node.folder) {
		return null;
	}
	const others = childrenOf(tree, folder).filter((child) => child.path !== item.node.path);
	const at = before == null ? -1 : others.findIndex((child) => child.path === before);
	return {
		kind: 'place',
		folder,
		index: at < 0 ? others.length : at,
		others: others.map(orderName),
		inside,
		line
	};
}

/** Whether `path` is the dragged row's own or below it */
function isInside(path: string, node: TTreeNode): boolean {
	const own = node.folder;
	return path === own || path.startsWith(`${own}/`);
}

/** The rows in `folder`, `''` for the top level, as the sidebar shows them */
export function childrenOf(tree: TTreeNode[], folder: string): TTreeNode[] {
	if (folder === '') {
		return tree;
	}
	return findHolder(tree, folder)?.children ?? [];
}

/** The row whose pages are in `folder` */
function findHolder(nodes: TTreeNode[], folder: string): TTreeNode | null {
	for (const node of nodes) {
		if (node.folder === folder) {
			return node;
		}
		if (folder.startsWith(`${node.folder}/`)) {
			return findHolder(node.children, folder);
		}
	}
	return null;
}

function findIn(nodes: TTreeNode[], path: string): TTreeNode | null {
	for (const node of nodes) {
		if (node.path === path) {
			return node;
		}
		if (path.startsWith(`${node.folder}/`)) {
			return findIn(node.children, path);
		}
	}
	return null;
}

function lineAt(
	row: HTMLElement,
	container: HTMLElement,
	edge: 'top' | 'bottom',
	depth: number
): TDropLine {
	const rect = row.getBoundingClientRect();
	const box = container.getBoundingClientRect();
	const y = edge === 'top' ? rect.top : rect.bottom;
	return {
		top: y - box.top + container.scrollTop,
		left: rect.left - box.left + ROW_INSET + depth * DEPTH_INDENT
	};
}

function lineUnder(row: HTMLElement | null, container: HTMLElement): TDropLine | null {
	return row == null ? null : lineAt(row, container, 'bottom', 0);
}

/** Scrolls the tree while the pointer is near its top or bottom edge */
function scrollNear(container: HTMLElement | null, y: number): void {
	if (container == null) {
		return;
	}
	const box = container.getBoundingClientRect();
	if (y < box.top + EDGE) {
		container.scrollTop -= SCROLL_STEP;
	} else if (y > box.bottom - EDGE) {
		container.scrollTop += SCROLL_STEP;
	}
}

// Pixels the pointer moves before a press becomes a drag, and the rest before a collapsed row opens, like Notion's
const DRAG_DISTANCE = 4;
const REST_MS = 600;
const CLICK_AFTER_DROP_MS = 300;
// A row's left padding and the indent of each level, as `TreeItem` lays them out
const ROW_INSET = 8;
const DEPTH_INDENT = 12;
const EDGE = 24;
const SCROLL_STEP = 8;
