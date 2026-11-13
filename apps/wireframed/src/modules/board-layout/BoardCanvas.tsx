import React from 'react';
import { cn } from '@/lib';
import { createWheelClassifier, wheelAction } from '@/modules/editor/wheel';
import { categoryTint } from './drawing';
import { boundsOf, boardPath, fitProblem, measureGaps, outlineOf, shapeCorners, snapBox, tidyOutline, type GapMeasure, type SnapGuide } from './geometry';
import { boardBox, boardRows, itemBox } from './sheet';
import type { Board, BoardCamera, BoardItem, BoardSheet, Box, OutlinePoint, TrunkingRun } from './types';
import { formatLength, formatSize, PX_PER_MM } from './units';

export type BoardTool = 'pan' | 'select' | 'ruler' | 'draw';

export interface BoardSelection {
	itemIds: string[];
	runIds: string[];
}

export const NO_SELECTION: BoardSelection = { itemIds: [], runIds: [] };

export const MIN_SCALE = 0.02;
export const MAX_SCALE = 8;
export const clampScale = (scale: number): number => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

/** What the canvas asks of the sheet. Gestures preview from where they began and finish as one undo step. */
export interface SheetEditor {
	commit: (update: (sheet: BoardSheet) => BoardSheet) => void;
	beginGesture: () => void;
	preview: (update: (start: BoardSheet) => BoardSheet) => void;
	endGesture: () => void;
	cancelGesture: () => void;
}

export interface PlacementGhost {
	label: string;
	widthMm: number;
	heightMm: number;
	/** Where the pointer is while dragging from the tray, in the page. */
	client?: { x: number; y: number };
}

export interface CanvasHandle {
	/** Keys for whatever tool is in the middle of something. True when it used the key. */
	handleKey: (event: KeyboardEvent) => boolean;
	clientToSheet: (x: number, y: number) => { x: number; y: number };
	boardAt: (x: number, y: number) => Board | null;
	size: () => { width: number; height: number };
	clearMeasure: () => void;
}

const SNAP_PX = 7;
const GRID_MM = 5;
const POINT_SNAP_PX = 12;
const CLICK_SLOP_PX = 4;

type Gesture =
	| { kind: 'pan'; startX: number; startY: number; camera: BoardCamera }
	| { kind: 'marquee'; start: { x: number; y: number }; additive: boolean }
	| { kind: 'items'; startX: number; startY: number; moved: boolean; pointer: { x: number; y: number }; ids: string[]; primary: Box; boardId: string }
	| { kind: 'run'; startX: number; startY: number; moved: boolean; runId: string; boardId: string; run: TrunkingRun }
	| { kind: 'run-end'; end: 'start' | 'finish'; runId: string; boardId: string; run: TrunkingRun; start: { x: number; y: number } }
	| { kind: 'board'; startX: number; startY: number; moved: boolean; boardId: string; origin: { x: number; y: number } }
	| { kind: 'corner'; boardId: string; index: number; points: OutlinePoint[]; start: { x: number; y: number }; origin: OutlinePoint; board: Board };

interface Pen {
	points: { x: number; y: number }[];
	cursor: { x: number; y: number } | null;
	typed: string;
}

interface Measure {
	a: { x: number; y: number } | null;
	b: { x: number; y: number } | null;
	cursor: { x: number; y: number } | null;
}

const screenLabelStyle = { fontFamily: 'var(--font-sans, system-ui)' };

/** Applies a shape edit to a board, moving it so its outline stays measured from its own top left. */
export function withOutline(board: Board, points: OutlinePoint[]): Board {
	const tidy = tidyOutline(points);
	const round = (value: number) => Math.round(value * 10) / 10;
	const dx = round(tidy.dx);
	const dy = round(tidy.dy);
	return {
		...board,
		x: round(board.x + dx),
		y: round(board.y + dy),
		shape: 'custom',
		dimensions: { ...board.dimensions, widthMm: tidy.w, heightMm: tidy.h, outline: tidy.points },
		items: dx || dy ? board.items.map((item) => ({ ...item, xMm: round(item.xMm - dx), yMm: round(item.yMm - dy) })) : board.items,
		trunkingRuns: dx || dy ? board.trunkingRuns.map((run) => ({ ...run, xMm: round(run.xMm - dx), yMm: round(run.yMm - dy) })) : board.trunkingRuns
	};
}

export function BoardCanvas(props: {
	sheet: BoardSheet;
	camera: BoardCamera;
	onCamera: (update: (current: BoardCamera) => BoardCamera) => void;
	tool: BoardTool;
	selection: BoardSelection;
	onSelect: (selection: BoardSelection) => void;
	editor: SheetEditor;
	wheelDevice: 'mouse' | 'trackpad' | null;
	ghost: PlacementGhost | null;
	nodeIds: Set<string>;
	editingBoardId: string | null;
	activeCorner: number | null;
	onActiveCorner: (index: number | null) => void;
	onActivateBoard: (boardId: string) => void;
	onPlaceAt: (point: { x: number; y: number }) => void;
	onDropToTray: (itemIds: string[]) => void;
	onOverTray: (isOver: boolean) => void;
	onDropOffBoard: () => void;
	onMovedToBoard: (boardName: string) => void;
	onFinishPen: (points: { x: number; y: number }[]) => void;
	onEditShape: (boardId: string) => void;
	onRename: (boardId: string) => void;
	onContextMenu: (request: { x: number; y: number; target: { kind: 'item'; id: string } | { kind: 'run'; id: string } | { kind: 'board'; id: string } | { kind: 'canvas' } }) => void;
	onNotice: (message: string) => void;
	onHint: (hint: string | null) => void;
	handleRef: React.RefObject<CanvasHandle | null>;
}) {
	const { sheet, camera, onCamera, tool, selection, onSelect, editor, wheelDevice, ghost, nodeIds, editingBoardId, activeCorner, onActiveCorner, onActivateBoard, onPlaceAt, onDropToTray, onOverTray, onDropOffBoard, onMovedToBoard, onFinishPen, onEditShape, onRename, onContextMenu, onNotice, onHint, handleRef } = props;
	const { scale } = camera;
	const svgRef = React.useRef<SVGSVGElement>(null);
	const gestureRef = React.useRef<Gesture | null>(null);
	const [guides, setGuides] = React.useState<SnapGuide[]>([]);
	const [marquee, setMarquee] = React.useState<Box | null>(null);
	const [hoverPoint, setHoverPoint] = React.useState<{ x: number; y: number } | null>(null);
	const [pen, setPen] = React.useState<Pen>({ points: [], cursor: null, typed: '' });
	const [measure, setMeasure] = React.useState<Measure>({ a: null, b: null, cursor: null });
	const [isAltHeld, setIsAltHeld] = React.useState(false);
	const [isSpaceHeld, setIsSpaceHeld] = React.useState(false);
	const altRef = React.useRef(false);

	const sheetRef = React.useRef(sheet);
	const cameraRef = React.useRef(camera);
	React.useLayoutEffect(() => {
		sheetRef.current = sheet;
		cameraRef.current = camera;
	});

	const clientToSheet = React.useCallback((clientX: number, clientY: number) => {
		const rect = svgRef.current?.getBoundingClientRect();
		const current = cameraRef.current;
		return { x: (clientX - (rect?.left ?? 0) - current.panX) / current.scale, y: (clientY - (rect?.top ?? 0) - current.panY) / current.scale };
	}, []);

	const boardAt = React.useCallback((x: number, y: number): Board | null => {
		const boards = sheetRef.current.boards;
		for (let index = boards.length - 1; index >= 0; index--) {
			const board = boards[index] as Board;
			const box = boardBox(board);
			if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return board;
		}
		return null;
	}, []);

	/** Corners and edges to measure from, on the sheet. */
	const snapTargets = React.useCallback(() => {
		const corners: { x: number; y: number }[] = [];
		const segments: [{ x: number; y: number }, { x: number; y: number }][] = [];
		for (const board of sheetRef.current.boards) {
			const outline = shapeCorners(board.shape, board.dimensions).map((point) => ({ x: board.x + point.x, y: board.y + point.y }));
			outline.forEach((point, index) => {
				corners.push(point);
				segments.push([point, outline[(index + 1) % outline.length] as { x: number; y: number }]);
			});
			for (const box of [...board.items, ...board.trunkingRuns]) {
				const left = board.x + box.xMm;
				const top = board.y + box.yMm;
				const square = [
					{ x: left, y: top },
					{ x: left + box.widthMm, y: top },
					{ x: left + box.widthMm, y: top + box.heightMm },
					{ x: left, y: top + box.heightMm }
				];
				square.forEach((point, index) => {
					corners.push(point);
					segments.push([point, square[(index + 1) % 4] as { x: number; y: number }]);
				});
			}
		}
		return { corners, segments };
	}, []);

	const snapPoint = React.useCallback(
		(point: { x: number; y: number }) => {
			const reach = POINT_SNAP_PX / cameraRef.current.scale;
			const { corners, segments } = snapTargets();
			let best: { x: number; y: number } | null = null;
			let bestDistance = reach;
			for (const corner of corners) {
				const distance = Math.hypot(corner.x - point.x, corner.y - point.y);
				if (distance < bestDistance) {
					best = corner;
					bestDistance = distance;
				}
			}
			if (best) return best;
			bestDistance = reach * 0.7;
			for (const [from, to] of segments) {
				const dx = to.x - from.x;
				const dy = to.y - from.y;
				const length = dx * dx + dy * dy;
				if (length === 0) continue;
				const t = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / length));
				const projected = { x: from.x + dx * t, y: from.y + dy * t };
				const distance = Math.hypot(projected.x - point.x, projected.y - point.y);
				if (distance < bestDistance) {
					best = projected;
					bestDistance = distance;
				}
			}
			return best ?? point;
		},
		[snapTargets]
	);

	/** The next pen corner: on the grid, or square to the last one with shift held at 45° steps. */
	const penPoint = React.useCallback(
		(raw: { x: number; y: number }, shift: boolean, alt: boolean) => {
			let point = alt ? raw : snapPoint(raw);
			if (!alt && point === raw) point = { x: Math.round(raw.x / GRID_MM) * GRID_MM, y: Math.round(raw.y / GRID_MM) * GRID_MM };
			const last = pen.points[pen.points.length - 1];
			if (shift && last) {
				const angle = Math.round(Math.atan2(point.y - last.y, point.x - last.x) / (Math.PI / 4)) * (Math.PI / 4);
				const length = Math.hypot(point.x - last.x, point.y - last.y);
				point = { x: last.x + Math.cos(angle) * length, y: last.y + Math.sin(angle) * length };
			}
			return point;
		},
		[pen.points, snapPoint]
	);

	const finishPen = React.useCallback(() => {
		if (pen.points.length > 0) onFinishPen(pen.points);
		setPen({ points: [], cursor: null, typed: '' });
	}, [onFinishPen, pen.points]);

	React.useEffect(() => {
		if (tool !== 'draw') setPen({ points: [], cursor: null, typed: '' });
		if (tool !== 'ruler') setMeasure({ a: null, b: null, cursor: null });
	}, [tool]);

	React.useEffect(() => {
		if (tool === 'draw') {
			if (pen.points.length === 0) onHint("Click where the board's first corner goes");
			else if (pen.points.length < 3) onHint(pen.typed ? `Length of the next edge: ${pen.typed} mm` : 'Click the next corner, or type its length · Shift for 45° · Backspace takes one back');
			else onHint(pen.typed ? `Length of the next edge: ${pen.typed} mm` : 'Click the first corner or press Enter to finish · type a length · Backspace takes one back');
		} else if (tool === 'ruler') {
			onHint(!measure.a ? 'Click the first point — it snaps to corners and edges' : !measure.b ? 'Click the second point' : 'Click to measure again · Esc to clear');
		} else if (editingBoardId !== null) {
			onHint(activeCorner !== null ? 'Drag the corner, or nudge it with the arrows · Delete removes it · Tab for the next · Esc to finish' : "Drag a corner · press an edge's middle to add one · Esc to finish");
		} else onHint(null);
	}, [activeCorner, editingBoardId, measure.a, measure.b, onHint, pen.points.length, pen.typed, tool]);

	React.useImperativeHandle(
		handleRef,
		() => ({
			clientToSheet,
			boardAt,
			size: () => {
				const rect = svgRef.current?.getBoundingClientRect();
				return { width: rect?.width ?? 800, height: rect?.height ?? 600 };
			},
			clearMeasure: () => setMeasure({ a: null, b: null, cursor: null }),
			handleKey: (event) => {
				if (tool === 'draw') {
					if (/^[0-9.]$/.test(event.key) && pen.points.length > 0) {
						setPen((current) => ({ ...current, typed: current.typed + event.key }));
						return true;
					}
					if (event.key === 'Backspace') {
						if (pen.typed) setPen((current) => ({ ...current, typed: current.typed.slice(0, -1) }));
						else setPen((current) => ({ ...current, points: current.points.slice(0, -1) }));
						return true;
					}
					if (event.key === 'Enter') {
						if (pen.typed) {
							const length = Number(pen.typed);
							const last = pen.points[pen.points.length - 1];
							const { cursor } = pen;
							if (!last || !cursor || !Number.isFinite(length) || length <= 0 || Math.hypot(cursor.x - last.x, cursor.y - last.y) < 0.01) {
								onNotice('Point the way the edge goes, then type its length');
							} else {
								const reach = Math.hypot(cursor.x - last.x, cursor.y - last.y);
								const next = { x: last.x + ((cursor.x - last.x) / reach) * length, y: last.y + ((cursor.y - last.y) / reach) * length };
								setPen((current) => ({ ...current, points: [...current.points, next], typed: '' }));
							}
						} else finishPen();
						return true;
					}
					if (event.key === 'Escape') {
						finishPen();
						return true;
					}
				}
				if (tool === 'ruler' && event.key === 'Escape' && measure.a) {
					setMeasure({ a: null, b: null, cursor: null });
					return true;
				}
				return false;
			}
		}),
		[boardAt, clientToSheet, finishPen, measure.a, onNotice, pen, tool]
	);

	React.useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			altRef.current = event.altKey;
			setIsAltHeld(event.altKey);
			if (event.code === 'Space' && !(event.target instanceof HTMLInputElement)) setIsSpaceHeld(event.type === 'keydown');
		};
		window.addEventListener('keydown', onKey);
		window.addEventListener('keyup', onKey);
		return () => {
			window.removeEventListener('keydown', onKey);
			window.removeEventListener('keyup', onKey);
		};
	}, []);

	React.useEffect(() => {
		const svg = svgRef.current;
		if (!svg) return;
		const classify = createWheelClassifier();
		const onWheel = (event: WheelEvent) => {
			event.preventDefault();
			const action = wheelAction(event, classify(event), wheelDevice);
			if (action.kind === 'pan') {
				onCamera((current) => ({ ...current, panX: current.panX - action.dx, panY: current.panY - action.dy }));
				return;
			}
			const rect = svg.getBoundingClientRect();
			const x = event.clientX - rect.left;
			const y = event.clientY - rect.top;
			onCamera((current) => {
				const next = clampScale(current.scale * action.factor);
				const ratio = next / current.scale;
				return { scale: next, panX: x - (x - current.panX) * ratio, panY: y - (y - current.panY) * ratio };
			});
		};
		svg.addEventListener('wheel', onWheel, { passive: false });
		return () => svg.removeEventListener('wheel', onWheel);
	}, [onCamera, wheelDevice]);

	const selectedItems = React.useMemo(() => new Set(selection.itemIds), [selection.itemIds]);
	const selectedRuns = React.useMemo(() => new Set(selection.runIds), [selection.runIds]);

	const beginItemDrag = (event: React.PointerEvent, item: BoardItem, board: Board) => {
		const additive = event.shiftKey;
		const isSelected = selectedItems.has(item.id);
		let ids: string[];
		if (additive) {
			ids = isSelected ? selection.itemIds.filter((id) => id !== item.id) : [...selection.itemIds, item.id];
			onSelect({ itemIds: ids, runIds: selection.runIds });
		} else if (isSelected) {
			ids = selection.itemIds;
		} else {
			ids = [item.id];
			onSelect({ itemIds: ids, runIds: [] });
		}
		onActivateBoard(board.id);
		if (!ids.includes(item.id) || item.locked) return;
		const unlocked = board.items.filter((candidate) => ids.includes(candidate.id) && !candidate.locked);
		const primary = boundsOf(unlocked.map(itemBox));
		if (!primary) return;
		gestureRef.current = { kind: 'items', startX: event.clientX, startY: event.clientY, moved: false, pointer: { x: event.clientX, y: event.clientY }, ids: unlocked.map((candidate) => candidate.id), primary, boardId: board.id };
	};

	const updateItemsDrag = (gesture: Extract<Gesture, { kind: 'items' }>, event: React.PointerEvent) => {
		const dx = (event.clientX - gesture.startX) / scale;
		const dy = (event.clientY - gesture.startY) / scale;
		if (!gesture.moved && Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < CLICK_SLOP_PX) return;
		if (!gesture.moved) {
			gesture.moved = true;
			editor.beginGesture();
		}
		gesture.pointer = { x: event.clientX, y: event.clientY };
		onOverTray(!!document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-board-tray]'));
		const board = sheet.boards.find((candidate) => candidate.id === gesture.boardId);
		if (!board) return;
		const moved = { ...gesture.primary, x: gesture.primary.x + dx, y: gesture.primary.y + dy };
		let snapDx = 0;
		let snapDy = 0;
		let lines: SnapGuide[] = [];
		if (sheet.snapping && !event.altKey) {
			const others = [
				...board.items.filter((item) => !gesture.ids.includes(item.id)).map(itemBox),
				...board.trunkingRuns.map(itemBox),
				{ x: 0, y: 0, w: board.dimensions.widthMm, h: board.dimensions.heightMm }
			];
			const snap = snapBox(moved, others, SNAP_PX / scale, GRID_MM);
			snapDx = snap.dx;
			snapDy = snap.dy;
			lines = snap.guides;
		}
		setGuides(lines.map((guide) => ({ ...guide, at: guide.at + (guide.axis === 'x' ? board.x : board.y), from: guide.from + (guide.axis === 'x' ? board.y : board.x), to: guide.to + (guide.axis === 'x' ? board.y : board.x) })));
		const finalDx = Math.round((dx + snapDx) * 10) / 10;
		const finalDy = Math.round((dy + snapDy) * 10) / 10;
		const ids = new Set(gesture.ids);
		editor.preview((start) => ({
			...start,
			boards: start.boards.map((candidate) => {
				if (!candidate.items.some((item) => ids.has(item.id))) return candidate;
				return { ...candidate, items: candidate.items.map((item) => (ids.has(item.id) ? { ...item, xMm: item.xMm + finalDx, yMm: item.yMm + finalDy } : item)) };
			})
		}));
	};

	const finishItemsDrag = (gesture: Extract<Gesture, { kind: 'items' }>, event: React.PointerEvent) => {
		setGuides([]);
		onOverTray(false);
		if (!gesture.moved) return;
		const element = document.elementFromPoint(event.clientX, event.clientY);
		if (element?.closest('[data-board-tray]')) {
			editor.cancelGesture();
			onDropToTray(gesture.ids);
			return;
		}
		const point = clientToSheet(event.clientX, event.clientY);
		const target = boardAt(point.x, point.y);
		if (!target) {
			editor.cancelGesture();
			onDropOffBoard();
			return;
		}
		if (target.id !== gesture.boardId) {
			const ids = new Set(gesture.ids);
			editor.preview((start) => {
				const from = start.boards.find((candidate) => candidate.id === gesture.boardId);
				if (!from) return start;
				const current = sheetRef.current.boards.find((candidate) => candidate.id === gesture.boardId);
				const moving = (current?.items ?? []).filter((item) => ids.has(item.id)).map((item) => ({ ...item, xMm: Math.round((item.xMm + from.x - target.x) * 10) / 10, yMm: Math.round((item.yMm + from.y - target.y) * 10) / 10 }));
				return {
					...start,
					activeBoardId: target.id,
					boards: start.boards.map((candidate) => {
						if (candidate.id === gesture.boardId) return { ...candidate, items: candidate.items.filter((item) => !ids.has(item.id)) };
						if (candidate.id === target.id) return { ...candidate, items: [...candidate.items, ...moving] };
						return candidate;
					})
				};
			});
			onMovedToBoard(target.name);
		}
		editor.endGesture();
	};

	const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
		if (event.button === 2) return;
		const target = event.target as Element;
		event.currentTarget.setPointerCapture(event.pointerId);
		const point = clientToSheet(event.clientX, event.clientY);

		if (event.button === 1 || isSpaceHeld) {
			gestureRef.current = { kind: 'pan', startX: event.clientX, startY: event.clientY, camera };
			return;
		}
		if (tool === 'ruler') {
			const snapped = event.altKey ? point : snapPoint(point);
			setMeasure((current) => (!current.a || current.b ? { a: snapped, b: null, cursor: snapped } : { ...current, b: snapped }));
			return;
		}
		if (tool === 'draw') {
			const first = pen.points[0];
			if (first && pen.points.length >= 3 && Math.hypot(first.x - point.x, first.y - point.y) < POINT_SNAP_PX / scale) {
				finishPen();
				return;
			}
			const next = penPoint(point, event.shiftKey, event.altKey);
			setPen((current) => ({ ...current, points: [...current.points, next], typed: '' }));
			return;
		}
		if (ghost) {
			onPlaceAt(point);
			return;
		}

		const corner = target.closest('[data-corner]');
		if (corner && editingBoardId) {
			const board = sheet.boards.find((candidate) => candidate.id === editingBoardId);
			if (!board) return;
			const index = Number(corner.getAttribute('data-corner'));
			const points = shapeCorners(board.shape, board.dimensions);
			const origin = points[index];
			if (!origin) return;
			onActiveCorner(index);
			editor.beginGesture();
			gestureRef.current = { kind: 'corner', boardId: board.id, index, points, start: point, origin, board };
			return;
		}
		const edge = target.closest('[data-edge]');
		if (edge && editingBoardId) {
			const board = sheet.boards.find((candidate) => candidate.id === editingBoardId);
			if (!board) return;
			const index = Number(edge.getAttribute('data-edge'));
			const points = shapeCorners(board.shape, board.dimensions);
			const from = points[index] as OutlinePoint;
			const to = points[(index + 1) % points.length] as OutlinePoint;
			const added = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
			const next = [...points.slice(0, index + 1), added, ...points.slice(index + 1)];
			onActiveCorner(index + 1);
			editor.beginGesture();
			editor.preview((start) => ({ ...start, boards: start.boards.map((candidate) => (candidate.id === board.id ? withOutline(candidate, next) : candidate)) }));
			gestureRef.current = { kind: 'corner', boardId: board.id, index: index + 1, points: next, start: point, origin: added, board };
			return;
		}
		const runEnd = target.closest('[data-run-end]');
		if (runEnd) {
			const runId = runEnd.getAttribute('data-run-id') as string;
			const board = sheet.boards.find((candidate) => candidate.trunkingRuns.some((run) => run.id === runId));
			const run = board?.trunkingRuns.find((candidate) => candidate.id === runId);
			if (!board || !run) return;
			editor.beginGesture();
			gestureRef.current = { kind: 'run-end', end: runEnd.getAttribute('data-run-end') as 'start' | 'finish', runId, boardId: board.id, run, start: point };
			return;
		}
		const itemElement = target.closest('[data-board-item]');
		if (itemElement) {
			const id = itemElement.getAttribute('data-board-item') as string;
			for (const board of sheet.boards) {
				const item = board.items.find((candidate) => candidate.id === id);
				if (item) {
					beginItemDrag(event, item, board);
					return;
				}
			}
		}
		const runElement = target.closest('[data-board-run]');
		if (runElement) {
			const id = runElement.getAttribute('data-board-run') as string;
			const board = sheet.boards.find((candidate) => candidate.trunkingRuns.some((run) => run.id === id));
			const run = board?.trunkingRuns.find((candidate) => candidate.id === id);
			if (board && run) {
				onSelect({ itemIds: [], runIds: [id] });
				onActivateBoard(board.id);
				gestureRef.current = { kind: 'run', startX: event.clientX, startY: event.clientY, moved: false, runId: id, boardId: board.id, run };
				return;
			}
		}
		const label = target.closest('[data-board-label]');
		const boardElement = target.closest('[data-board]');
		const hitBoardId = label?.getAttribute('data-board-label') ?? boardElement?.getAttribute('data-board');
		if (hitBoardId) {
			const board = sheet.boards.find((candidate) => candidate.id === hitBoardId);
			if (!board) return;
			onActivateBoard(board.id);
			if (label || event.altKey) {
				if (!event.shiftKey) onSelect(NO_SELECTION);
				gestureRef.current = { kind: 'board', startX: event.clientX, startY: event.clientY, moved: false, boardId: board.id, origin: { x: board.x, y: board.y } };
				return;
			}
		}
		if (!event.shiftKey) onSelect(NO_SELECTION);
		if (tool === 'select' || event.shiftKey) {
			gestureRef.current = { kind: 'marquee', start: point, additive: event.shiftKey };
			return;
		}
		gestureRef.current = { kind: 'pan', startX: event.clientX, startY: event.clientY, camera };
	};

	const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
		const point = clientToSheet(event.clientX, event.clientY);
		setHoverPoint(point);
		if (tool === 'ruler' && !gestureRef.current) {
			setMeasure((current) => (current.a && !current.b ? { ...current, cursor: event.altKey ? point : snapPoint(point) } : current));
		}
		if (tool === 'draw' && !gestureRef.current) {
			const next = penPoint(point, event.shiftKey, event.altKey);
			setPen((current) => ({ ...current, cursor: next }));
		}
		const gesture = gestureRef.current;
		if (!gesture) return;
		switch (gesture.kind) {
			case 'pan':
				onCamera((current) => ({ ...current, panX: gesture.camera.panX + event.clientX - gesture.startX, panY: gesture.camera.panY + event.clientY - gesture.startY }));
				break;
			case 'marquee': {
				const { start } = gesture;
				setMarquee({ x: Math.min(start.x, point.x), y: Math.min(start.y, point.y), w: Math.abs(point.x - start.x), h: Math.abs(point.y - start.y) });
				break;
			}
			case 'items':
				updateItemsDrag(gesture, event);
				break;
			case 'run': {
				if (!gesture.moved && Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < CLICK_SLOP_PX) break;
				if (!gesture.moved) {
					gesture.moved = true;
					editor.beginGesture();
				}
				const board = sheet.boards.find((candidate) => candidate.id === gesture.boardId);
				if (!board) break;
				const dx = (event.clientX - gesture.startX) / scale;
				const dy = (event.clientY - gesture.startY) / scale;
				const moved = { ...itemBox(gesture.run), x: gesture.run.xMm + dx, y: gesture.run.yMm + dy };
				let snapDx = 0;
				let snapDy = 0;
				if (sheet.snapping && !event.altKey) {
					const others = [
						...board.items.map(itemBox),
						...board.trunkingRuns.filter((run) => run.id !== gesture.runId).map(itemBox),
						{ x: 0, y: 0, w: board.dimensions.widthMm, h: board.dimensions.heightMm }
					];
					const snap = snapBox(moved, others, SNAP_PX / scale, GRID_MM);
					snapDx = snap.dx;
					snapDy = snap.dy;
				}
				const xMm = Math.round((moved.x + snapDx) * 10) / 10;
				const yMm = Math.round((moved.y + snapDy) * 10) / 10;
				editor.preview((start) => ({
					...start,
					boards: start.boards.map((candidate) => (candidate.id === gesture.boardId ? { ...candidate, trunkingRuns: candidate.trunkingRuns.map((run) => (run.id === gesture.runId ? { ...run, xMm, yMm } : run)) } : candidate))
				}));
				break;
			}
			case 'run-end': {
				const isAcross = gesture.run.orientation === 'horizontal';
				const delta = isAcross ? point.x - gesture.start.x : point.y - gesture.start.y;
				const snapped = sheet.snapping && !event.altKey ? Math.round(delta / GRID_MM) * GRID_MM : delta;
				const startAt = isAcross ? gesture.run.xMm : gesture.run.yMm;
				const length = isAcross ? gesture.run.widthMm : gesture.run.heightMm;
				const nextLength = Math.max(20, gesture.end === 'finish' ? length + snapped : length - snapped);
				const nextStart = gesture.end === 'finish' ? startAt : startAt + length - nextLength;
				editor.preview((start) => ({
					...start,
					boards: start.boards.map((candidate) =>
						candidate.id === gesture.boardId
							? {
									...candidate,
									trunkingRuns: candidate.trunkingRuns.map((run) =>
										run.id === gesture.runId ? (isAcross ? { ...run, xMm: Math.round(nextStart * 10) / 10, widthMm: Math.round(nextLength * 10) / 10 } : { ...run, yMm: Math.round(nextStart * 10) / 10, heightMm: Math.round(nextLength * 10) / 10 }) : run
									)
								}
							: candidate
					)
				}));
				break;
			}
			case 'board': {
				if (!gesture.moved && Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < CLICK_SLOP_PX) break;
				if (!gesture.moved) {
					gesture.moved = true;
					editor.beginGesture();
				}
				const x = Math.round((gesture.origin.x + (event.clientX - gesture.startX) / scale) * 10) / 10;
				const y = Math.round((gesture.origin.y + (event.clientY - gesture.startY) / scale) * 10) / 10;
				editor.preview((start) => ({ ...start, boards: start.boards.map((candidate) => (candidate.id === gesture.boardId ? { ...candidate, x, y } : candidate)) }));
				break;
			}
			case 'corner': {
				const dx = point.x - gesture.start.x;
				const dy = point.y - gesture.start.y;
				let x = gesture.origin.x + dx;
				let y = gesture.origin.y + dy;
				if (event.shiftKey) {
					if (Math.abs(dx) > Math.abs(dy)) y = gesture.origin.y;
					else x = gesture.origin.x;
				}
				if (sheet.snapping && !event.altKey) {
					x = Math.round(x / GRID_MM) * GRID_MM;
					y = Math.round(y / GRID_MM) * GRID_MM;
				}
				const points = gesture.points.map((corner, index) => (index === gesture.index ? { ...corner, x, y } : corner));
				editor.preview((start) => ({ ...start, boards: start.boards.map((candidate) => (candidate.id === gesture.boardId ? withOutline(gesture.board, points) : candidate)) }));
				break;
			}
			default:
				break;
		}
	};

	const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
		const gesture = gestureRef.current;
		gestureRef.current = null;
		if (!gesture) return;
		switch (gesture.kind) {
			case 'marquee': {
				if (marquee) {
					const ids = sheet.boards.flatMap((board) =>
						board.items
							.filter((item) => {
								const box = { x: board.x + item.xMm, y: board.y + item.yMm, w: item.widthMm, h: item.heightMm };
								return box.x < marquee.x + marquee.w && box.x + box.w > marquee.x && box.y < marquee.y + marquee.h && box.y + box.h > marquee.y;
							})
							.map((item) => item.id)
					);
					onSelect({ itemIds: gesture.additive ? [...new Set([...selection.itemIds, ...ids])] : ids, runIds: [] });
				}
				setMarquee(null);
				break;
			}
			case 'items':
				finishItemsDrag(gesture, event);
				break;
			case 'run':
			case 'board':
				if (gesture.moved) editor.endGesture();
				break;
			case 'run-end':
				editor.endGesture();
				break;
			case 'corner': {
				const current = sheetRef.current.boards.find((board) => board.id === gesture.boardId);
				const outline = current ? outlineOf(current.shape, current.dimensions) : null;
				if (outline && crosses(outline)) {
					editor.cancelGesture();
					onNotice('Two edges would cross — the corner stays where it was');
				} else editor.endGesture();
				break;
			}
			default:
				break;
		}
	};

	const handleContextMenu = (event: React.MouseEvent) => {
		event.preventDefault();
		const target = event.target as Element;
		const item = target.closest('[data-board-item]')?.getAttribute('data-board-item');
		const run = target.closest('[data-board-run]')?.getAttribute('data-board-run');
		const board = target.closest('[data-board]')?.getAttribute('data-board') ?? target.closest('[data-board-label]')?.getAttribute('data-board-label');
		const at = { x: event.clientX, y: event.clientY };
		if (item) onContextMenu({ ...at, target: { kind: 'item', id: item } });
		else if (run) onContextMenu({ ...at, target: { kind: 'run', id: run } });
		else if (board) onContextMenu({ ...at, target: { kind: 'board', id: board } });
		else onContextMenu({ ...at, target: { kind: 'canvas' } });
	};

	const onDoubleClick = (event: React.MouseEvent) => {
		const target = event.target as Element;
		const label = target.closest('[data-board-label]')?.getAttribute('data-board-label');
		if (label) {
			onRename(label);
			return;
		}
		if (target.closest('[data-board-item], [data-board-run]')) return;
		const board = target.closest('[data-board]')?.getAttribute('data-board');
		if (board) onEditShape(board);
	};

	const px = (pixels: number) => pixels / scale;

	const singleItem = selection.itemIds.length === 1 ? (selection.itemIds[0] as string) : null;
	const gaps = React.useMemo((): { board: Board; gaps: GapMeasure[] } | null => {
		if (!isAltHeld || !singleItem) return null;
		for (const board of sheet.boards) {
			const item = board.items.find((candidate) => candidate.id === singleItem);
			if (item) {
				const others = [...board.items.filter((candidate) => candidate.id !== singleItem).map(itemBox), ...board.trunkingRuns.map(itemBox)];
				return { board, gaps: measureGaps(itemBox(item), others, { x: 0, y: 0, w: board.dimensions.widthMm, h: board.dimensions.heightMm }) };
			}
		}
		return null;
	}, [isAltHeld, sheet.boards, singleItem]);

	const ghostAt = ghost?.client ? clientToSheet(ghost.client.x, ghost.client.y) : hoverPoint;
	const ruler = measure.a && (measure.b ?? measure.cursor) ? { a: measure.a, b: (measure.b ?? measure.cursor) as { x: number; y: number } } : null;
	const cursorClass = isSpaceHeld || tool === 'pan' ? 'cursor-grab' : tool === 'ruler' || tool === 'draw' || ghost ? 'cursor-crosshair' : 'cursor-default';

	return (
		<svg
			ref={svgRef}
			role="application"
			aria-label="Board layout"
			data-board-canvas
			className={cn('bg-muted absolute inset-0 h-full w-full touch-none select-none', cursorClass)}
			onPointerDown={handlePointerDown}
			onPointerMove={handlePointerMove}
			onPointerUp={handlePointerUp}
			onPointerCancel={(event) => {
				handlePointerUp(event);
			}}
			onContextMenu={handleContextMenu}
			onDoubleClick={onDoubleClick}
		>
			<g transform={`translate(${camera.panX} ${camera.panY}) scale(${scale})`}>
				{sheet.boards.map((board) => (
					<BoardGraphic
						key={board.id}
						board={board}
						scale={scale}
						isActive={board.id === sheet.activeBoardId}
						isEditing={board.id === editingBoardId}
						activeCorner={board.id === editingBoardId ? activeCorner : null}
						selectedItems={selectedItems}
						selectedRuns={selectedRuns}
						showLabels={sheet.showLabels}
						units={sheet.unitSystem}
						nodeIds={nodeIds}
					/>
				))}
				{guides.map((guide, index) => (
					<line
						key={index}
						x1={guide.axis === 'x' ? guide.at : guide.from}
						y1={guide.axis === 'x' ? guide.from : guide.at}
						x2={guide.axis === 'x' ? guide.at : guide.to}
						y2={guide.axis === 'x' ? guide.to : guide.at}
						stroke="var(--color-primary)"
						strokeWidth={px(1)}
						strokeDasharray={`${px(4)} ${px(3)}`}
						pointerEvents="none"
					/>
				))}
				{gaps?.gaps.map((gap) => {
					const offsetX = gaps.board.x;
					const offsetY = gaps.board.y;
					return (
						<g key={gap.side} pointerEvents="none">
							<line x1={gap.x1 + offsetX} y1={gap.y1 + offsetY} x2={gap.x2 + offsetX} y2={gap.y2 + offsetY} stroke="var(--color-primary)" strokeWidth={px(1.5)} />
							<text x={(gap.x1 + gap.x2) / 2 + offsetX} y={(gap.y1 + gap.y2) / 2 + offsetY - px(4)} fontSize={px(11)} textAnchor="middle" fill="var(--color-foreground)" style={screenLabelStyle}>
								{formatLength(gap.distance, sheet.unitSystem)}
							</text>
						</g>
					);
				})}
				{ghost && ghostAt && (tool === 'pan' || tool === 'select') ? (
					<g pointerEvents="none" data-board-ghost>
						<rect
							x={ghostAt.x - ghost.widthMm / 2}
							y={ghostAt.y - ghost.heightMm / 2}
							width={ghost.widthMm}
							height={ghost.heightMm}
							fill="var(--color-primary)"
							fillOpacity={0.25}
							stroke="var(--color-primary)"
							strokeWidth={px(1.5)}
							strokeDasharray={`${px(5)} ${px(3)}`}
						/>
						<text x={ghostAt.x} y={ghostAt.y} fontSize={px(12)} textAnchor="middle" fill="var(--color-foreground)" style={screenLabelStyle}>
							{ghost.label}
						</text>
					</g>
				) : null}
				{marquee ? <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} fill="var(--color-primary)" fillOpacity={0.12} stroke="var(--color-primary)" strokeWidth={px(1)} pointerEvents="none" /> : null}
				{ruler ? (
					<g pointerEvents="none" data-board-ruler>
						<line x1={ruler.a.x} y1={ruler.a.y} x2={ruler.b.x} y2={ruler.b.y} stroke="var(--color-destructive)" strokeWidth={px(1.5)} />
						<circle cx={ruler.a.x} cy={ruler.a.y} r={px(4)} fill="var(--color-destructive)" />
						<circle cx={ruler.b.x} cy={ruler.b.y} r={px(4)} fill="var(--color-destructive)" />
						<RulerLabel a={ruler.a} b={ruler.b} scale={scale} units={sheet.unitSystem} />
					</g>
				) : null}
				{tool === 'draw' && pen.points.length > 0 ? (
					<g pointerEvents="none" data-board-pen>
						<polyline
							points={[...pen.points, ...(pen.cursor ? [pen.cursor] : [])].map((point) => `${point.x},${point.y}`).join(' ')}
							fill="var(--color-primary)"
							fillOpacity={0.12}
							stroke="var(--color-primary)"
							strokeWidth={px(2)}
						/>
						{pen.points.map((point, index) => (
							<circle key={index} cx={point.x} cy={point.y} r={px(index === 0 ? 6 : 4)} fill={index === 0 ? 'var(--color-primary)' : 'var(--color-card)'} stroke="var(--color-primary)" strokeWidth={px(1.5)} />
						))}
						{pen.cursor ? <RulerLabel a={pen.points[pen.points.length - 1] as { x: number; y: number }} b={pen.cursor} scale={scale} units={sheet.unitSystem} /> : null}
					</g>
				) : null}
			</g>
		</svg>
	);
}

function crosses(points: OutlinePoint[]): boolean {
	const count = points.length;
	const side = (a: OutlinePoint, b: OutlinePoint, c: OutlinePoint) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
	for (let i = 0; i < count; i++) {
		for (let j = i + 2; j < count; j++) {
			if ((j + 1) % count === i) continue;
			const a = points[i] as OutlinePoint;
			const b = points[(i + 1) % count] as OutlinePoint;
			const c = points[j] as OutlinePoint;
			const d = points[(j + 1) % count] as OutlinePoint;
			if (side(c, d, a) * side(c, d, b) < 0 && side(a, b, c) * side(a, b, d) < 0) return true;
		}
	}
	return false;
}

function RulerLabel(props: { a: { x: number; y: number }; b: { x: number; y: number }; scale: number; units: BoardSheet['unitSystem'] }) {
	const { a, b, scale, units } = props;
	const px = (pixels: number) => pixels / scale;
	const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
	const text = formatLength(Math.hypot(b.x - a.x, b.y - a.y), units);
	return (
		<g>
			<rect x={middle.x - px(text.length * 3.6 + 6)} y={middle.y - px(22)} width={px(text.length * 7.2 + 12)} height={px(18)} rx={px(3)} fill="var(--color-foreground)" />
			<text x={middle.x} y={middle.y - px(9)} fontSize={px(12)} textAnchor="middle" fill="var(--color-background)" style={screenLabelStyle}>
				{text}
			</text>
		</g>
	);
}

const BoardGraphic = React.memo(function BoardGraphic(props: {
	board: Board;
	scale: number;
	isActive: boolean;
	isEditing: boolean;
	activeCorner: number | null;
	selectedItems: Set<string>;
	selectedRuns: Set<string>;
	showLabels: boolean;
	units: BoardSheet['unitSystem'];
	nodeIds: Set<string>;
}) {
	const { board, scale, isActive, isEditing, activeCorner, selectedItems, selectedRuns, showLabels, units, nodeIds } = props;
	const px = (pixels: number) => pixels / scale;
	const corners = isEditing ? shapeCorners(board.shape, board.dimensions) : [];
	const rows = board.showRows ? boardRows(board) : [];
	const itemsBox = (item: BoardItem) => itemBox(item);
	return (
		<g transform={`translate(${board.x} ${board.y})`}>
			<g data-board-label={board.id} style={{ cursor: 'move' }} aria-label={`${board.name}: drag to move, double-click to rename`}>
				<title>{`${board.name} — drag to move, double-click to rename`}</title>
				<rect x={0} y={px(-24)} width={Math.max(px(board.name.length * 7.2 + 18), px(60))} height={px(22)} rx={px(3)} fill={isActive ? 'var(--color-primary)' : 'var(--color-secondary)'} />
				<text x={px(9)} y={px(-9)} fontSize={px(12)} fontWeight={600} fill="var(--color-foreground)" style={screenLabelStyle}>
					{board.name}
				</text>
			</g>
			<path
				data-board={board.id}
				d={boardPath(board.shape, board.dimensions)}
				fill="hsl(38 45% 88%)"
				stroke={isActive ? 'var(--color-primary)' : 'hsl(38 30% 45%)'}
				strokeWidth={px(isActive ? 2.5 : 1.5)}
			/>
			{rows.map((row) => (
				<g key={row.index} pointerEvents="none">
					<rect x={0} y={row.top} width={board.dimensions.widthMm} height={row.bottom - row.top} fill="var(--color-primary)" fillOpacity={row.index % 2 ? 0.05 : 0.1} />
					<text x={px(6)} y={row.top + px(13)} fontSize={px(10)} fill="var(--color-muted-foreground)" style={screenLabelStyle}>
						Row {row.index}
					</text>
				</g>
			))}
			{board.trunkingRuns.map((run) => {
				const isSelected = selectedRuns.has(run.id);
				const across = run.orientation === 'horizontal';
				const length = across ? run.widthMm : run.heightMm;
				const slots: number[] = [];
				if (run.style === 'slotted') for (let at = 15; at < length - 5; at += 20) slots.push(at);
				return (
					<g key={run.id} data-board-run={run.id} style={{ cursor: 'move' }}>
						<rect
							x={run.xMm}
							y={run.yMm}
							width={run.widthMm}
							height={run.heightMm}
							rx={Math.min(2, run.widthMm / 4, run.heightMm / 4)}
							fill={run.style === 'cable-slot' ? 'hsl(38 25% 78%)' : 'hsl(210 12% 84%)'}
							stroke={isSelected ? 'var(--color-primary)' : 'hsl(210 10% 50%)'}
							strokeWidth={px(isSelected ? 2.5 : 1)}
							strokeDasharray={run.style === 'cable-slot' ? `${px(6)} ${px(4)}` : undefined}
						/>
						{slots.map((at) =>
							across ? (
								<line key={at} x1={run.xMm + at} y1={run.yMm + run.heightMm * 0.18} x2={run.xMm + at} y2={run.yMm + run.heightMm * 0.82} stroke="hsl(210 10% 62%)" strokeWidth={px(1)} />
							) : (
								<line key={at} x1={run.xMm + run.widthMm * 0.18} y1={run.yMm + at} x2={run.xMm + run.widthMm * 0.82} y2={run.yMm + at} stroke="hsl(210 10% 62%)" strokeWidth={px(1)} />
							)
						)}
						{isSelected
							? (['start', 'finish'] as const).map((end) => {
									const atX = across ? (end === 'start' ? run.xMm : run.xMm + run.widthMm) : run.xMm + run.widthMm / 2;
									const atY = across ? run.yMm + run.heightMm / 2 : end === 'start' ? run.yMm : run.yMm + run.heightMm;
									return <rect key={end} data-run-end={end} data-run-id={run.id} x={atX - px(5)} y={atY - px(5)} width={px(10)} height={px(10)} fill="var(--color-card)" stroke="var(--color-primary)" strokeWidth={px(1.5)} style={{ cursor: across ? 'ew-resize' : 'ns-resize' }} />;
								})
							: null}
					</g>
				);
			})}
			{board.items.map((item) => {
				const isSelected = selectedItems.has(item.id);
				const isOrphan = !!item.diagramNodeId && !nodeIds.has(item.diagramNodeId);
				const problem = fitProblem(itemsBox(item), board.shape, board.dimensions);
				const isBad = isOrphan || problem !== null;
				const screenWidth = item.widthMm * scale;
				const screenHeight = item.heightMm * scale;
				const fits = Math.floor(screenWidth / 6.6);
				const label = item.label.length > fits ? `${item.label.slice(0, Math.max(0, fits - 1))}…` : item.label;
				return (
					<g key={item.id} data-board-item={item.id} style={{ cursor: item.locked ? 'not-allowed' : 'move' }}>
						<title>{`${item.label}, ${formatSize(item.widthMm, item.heightMm, units)}`}</title>
						<rect
							x={item.xMm}
							y={item.yMm}
							width={item.widthMm}
							height={item.heightMm}
							rx={Math.min(3, item.widthMm / 6, item.heightMm / 6)}
							fill={categoryTint(item.category)}
							stroke={isSelected ? 'var(--color-primary)' : isBad ? 'var(--color-destructive)' : 'var(--color-foreground)'}
							strokeWidth={px(isSelected ? 3 : isBad ? 2 : 1)}
							strokeDasharray={isOrphan ? `${px(5)} ${px(3)}` : undefined}
						/>
						{showLabels && fits >= 3 && screenHeight >= 13 ? (
							<text x={item.xMm + item.widthMm / 2} y={item.yMm + item.heightMm / 2 + (screenHeight >= 30 ? px(-2) : px(4))} fontSize={px(11)} fontWeight={500} textAnchor="middle" fill="var(--color-foreground)" pointerEvents="none" style={screenLabelStyle}>
								{label}
							</text>
						) : null}
						{showLabels && screenHeight >= 30 && fits >= formatSize(item.widthMm, item.heightMm, units).length * 0.85 ? (
							<text x={item.xMm + item.widthMm / 2} y={item.yMm + item.heightMm / 2 + px(11)} fontSize={px(9.5)} textAnchor="middle" fill="var(--color-muted-foreground)" pointerEvents="none" style={screenLabelStyle}>
								{formatSize(item.widthMm, item.heightMm, units)}
							</text>
						) : null}
						{item.locked ? (
							<text x={item.xMm + px(4)} y={item.yMm + px(12)} fontSize={px(10)} fill="var(--color-muted-foreground)" pointerEvents="none" style={screenLabelStyle}>
								locked
							</text>
						) : null}
						{item.rotation ? (
							<text x={item.xMm + item.widthMm - px(4)} y={item.yMm + px(12)} fontSize={px(9)} textAnchor="end" fill="var(--color-muted-foreground)" pointerEvents="none" style={screenLabelStyle}>
								{item.rotation}°
							</text>
						) : null}
					</g>
				);
			})}
			{board.items.length === 0 && board.trunkingRuns.length === 0 && board.dimensions.widthMm * scale > 400 ? (
				<g pointerEvents="none">
					<text x={board.dimensions.widthMm / 2} y={board.dimensions.heightMm / 2 - px(6)} fontSize={px(13)} fontWeight={500} textAnchor="middle" fill="var(--color-muted-foreground)" style={screenLabelStyle}>
						Nothing on {board.name} yet
					</text>
					<text x={board.dimensions.widthMm / 2} y={board.dimensions.heightMm / 2 + px(12)} fontSize={px(11)} textAnchor="middle" fill="var(--color-muted-foreground)" style={screenLabelStyle}>
						Drag parts here from the tray, or click one in the tray and click here.
					</text>
				</g>
			) : null}
			{isEditing ? (
				<g>
					{corners.map((corner, index) => {
						const next = corners[(index + 1) % corners.length] as OutlinePoint;
						return <rect key={`edge-${index}`} data-edge={index} x={(corner.x + next.x) / 2 - px(4)} y={(corner.y + next.y) / 2 - px(4)} width={px(8)} height={px(8)} fill="var(--color-card)" stroke="var(--color-muted-foreground)" strokeWidth={px(1)} style={{ cursor: 'copy' }}><title>Add a corner here</title></rect>;
					})}
					{corners.map((corner, index) => (
						<circle key={`corner-${index}`} data-corner={index} cx={corner.x} cy={corner.y} r={px(index === activeCorner ? 7 : 5.5)} fill={index === activeCorner ? 'var(--color-primary)' : 'var(--color-card)'} stroke="var(--color-primary)" strokeWidth={px(2)} style={{ cursor: 'grab' }} />
					))}
				</g>
			) : null}
		</g>
	);
});

export const zoomPercent = (scale: number): number => Math.round((scale / PX_PER_MM) * 100);
