import { archCutout, boundsOf, firstFreeSpot, outlineOf, outlineProblem, scaleOutline } from './geometry';
import partsData from './parts-data.json';
import {
	BOARD_SHAPES,
	type Board,
	type BoardDimensions,
	type BoardItem,
	type BoardShape,
	type BoardSheet,
	type Box,
	type GridInfo,
	type OutlinePoint,
	type SavedBoardLayout,
	type TrunkingRun,
	type UnitSystem
} from './types';

const SAVED_VERSION = 2;
const GAP_BETWEEN_BOARDS_MM = 240;
export const MIN_BOARD_MM = 100;
const LEGACY_BOARD_ID = 'main-board';
const DEFAULT_GRID: GridInfo = { subRowHeight: 80, mainRowCount: 2, boardPadding: 35, trunkingHeight: 25 };
const PLACE_MARGIN_MM = 20;
const PLACE_GAP_MM = 16;
const ROW_CLEARANCE_MM = 28;
const DEFAULT_ROW_MM = 150;

export const BOARD_PRESETS = partsData.presets as Record<string, { label: string; widthMm: number; heightMm: number }>;

export const newId = (): string => crypto.randomUUID();

const numberOr = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object';

export function createBoard(input: Partial<Board> & { name: string }): Board {
	const { id, x, y, shape, dimensions, gridInfo, items, trunkingRuns, sizeLocked, fromZoneId, showRows, name } = input;
	const preset = BOARD_PRESETS['medium'] as { widthMm: number; heightMm: number };
	return {
		id: id ?? newId(),
		name,
		x: x ?? 0,
		y: y ?? 0,
		shape: shape ?? 'rectangle',
		dimensions: dimensions ?? { widthMm: preset.widthMm, heightMm: preset.heightMm },
		gridInfo: gridInfo ?? { ...DEFAULT_GRID },
		items: items ?? [],
		trunkingRuns: trunkingRuns ?? [],
		...(sizeLocked ? { sizeLocked: true } : {}),
		...(fromZoneId ? { fromZoneId } : {}),
		...(showRows !== undefined ? { showRows } : {})
	};
}

export function createSheet(unitSystem: UnitSystem = 'metric'): BoardSheet {
	const board = createBoard({ name: 'Main board' });
	return {
		boards: [board],
		activeBoardId: board.id,
		unitSystem,
		camera: { scale: 1, panX: 60, panY: 40 },
		cameraSaved: false,
		hasAutoLayouted: false,
		skippedNodeIds: [],
		showLabels: true,
		snapping: true
	};
}

function normaliseOutline(value: unknown): OutlinePoint[] | null {
	const points = listOf(value)
		.filter((point): point is OutlinePoint => isRecord(point) && Number.isFinite(point['x']) && Number.isFinite(point['y']))
		.map((point) => ({ x: point.x, y: point.y, ...(Number.isFinite(point.r) && (point.r as number) > 0 ? { r: point.r as number } : {}) }));
	return points.length >= 3 && !outlineProblem(points) ? points : null;
}

function normaliseDimensions(value: unknown): BoardDimensions {
	const source = isRecord(value) ? value : {};
	const preset = BOARD_PRESETS['medium'] as { widthMm: number; heightMm: number };
	const dimensions: BoardDimensions = {
		widthMm: Math.max(MIN_BOARD_MM, numberOr(source['widthMm'], preset.widthMm)),
		heightMm: Math.max(MIN_BOARD_MM, numberOr(source['heightMm'], preset.heightMm))
	};
	for (const key of ['archWidthMm', 'archHeightMm', 'archCornerRadiusMm', 'archInsetXMm'] as const) {
		const field = source[key];
		if (typeof field === 'number' && Number.isFinite(field)) dimensions[key] = field;
	}
	const outline = normaliseOutline(source['outline']);
	if (outline) dimensions.outline = outline;
	return dimensions;
}

function normaliseShape(shape: unknown, value: unknown): { shape: BoardShape; dimensions: BoardDimensions } {
	const known = BOARD_SHAPES.includes(shape as BoardShape) ? (shape as BoardShape) : 'rectangle';
	const dimensions = normaliseDimensions(value);
	return known === 'custom' && !dimensions.outline ? { shape: 'rectangle', dimensions } : { shape: known, dimensions };
}

function normaliseGrid(value: unknown): GridInfo {
	const source = isRecord(value) ? value : {};
	return {
		subRowHeight: numberOr(source['subRowHeight'], DEFAULT_GRID.subRowHeight),
		mainRowCount: Math.max(1, Math.min(6, Math.round(numberOr(source['mainRowCount'], DEFAULT_GRID.mainRowCount)))),
		boardPadding: numberOr(source['boardPadding'], DEFAULT_GRID.boardPadding),
		trunkingHeight: numberOr(source['trunkingHeight'], DEFAULT_GRID.trunkingHeight)
	};
}

const hasBox = (value: unknown): value is Record<string, unknown> =>
	isRecord(value) &&
	typeof value['id'] === 'string' &&
	Number.isFinite(value['xMm']) &&
	Number.isFinite(value['yMm']) &&
	Number.isFinite(value['widthMm']) &&
	Number.isFinite(value['heightMm']);

const normaliseItems = (value: unknown): BoardItem[] => listOf(value).filter(hasBox) as unknown as BoardItem[];

const normaliseRuns = (value: unknown): TrunkingRun[] =>
	(listOf(value).filter(hasBox) as unknown as TrunkingRun[]).map((run) => ({
		...run,
		orientation: run.orientation === 'vertical' ? 'vertical' : 'horizontal',
		style: run.style === 'cable-slot' ? 'cable-slot' : 'slotted'
	}));

/** Older files measured a left or right arch's width without its inset. */
function legacyArchDimensions(shape: BoardShape, dimensions: BoardDimensions): BoardDimensions {
	if (shape !== 'wheel-arch-left' && shape !== 'wheel-arch-right') return dimensions;
	const inset = dimensions.archInsetXMm ?? 0;
	if (!inset) return dimensions;
	const width = dimensions.archWidthMm || Math.round(dimensions.widthMm * 0.5);
	return { ...dimensions, archWidthMm: width + inset, archInsetXMm: 0 };
}

function normaliseBoard(value: unknown, index: number): Board | null {
	if (!isRecord(value)) return null;
	return createBoard({
		id: typeof value['id'] === 'string' && value['id'] ? value['id'] : `board-${index + 1}`,
		name: typeof value['name'] === 'string' && value['name'].trim() ? value['name'] : `Board ${index + 1}`,
		x: numberOr(value['x'], 0),
		y: numberOr(value['y'], 0),
		...normaliseShape(value['shape'], value['dimensions']),
		gridInfo: normaliseGrid(value['gridInfo']),
		items: normaliseItems(value['items']),
		trunkingRuns: normaliseRuns(value['trunkingRuns']),
		sizeLocked: !!value['sizeLocked'],
		...(typeof value['fromZoneId'] === 'string' ? { fromZoneId: value['fromZoneId'] } : {}),
		...(typeof value['showRows'] === 'boolean' ? { showRows: value['showRows'] } : {})
	});
}

/** Reads what a diagram saved, repairing anything wrong. Older files held one board at the top level. */
export function readSheet(saved: unknown, options: { unitSystem?: UnitSystem } = {}): BoardSheet {
	const fallbackUnits = options.unitSystem ?? 'metric';
	if (!isRecord(saved)) return createSheet(fallbackUnits);
	let boards = listOf(saved['boards']).flatMap((board, index) => normaliseBoard(board, index) ?? []);
	if (boards.length === 0) {
		const { shape, dimensions } = normaliseShape(saved['boardShape'], saved['boardDimensions']);
		boards = [
			createBoard({
				id: LEGACY_BOARD_ID,
				name: 'Main board',
				shape,
				dimensions: legacyArchDimensions(shape, dimensions),
				gridInfo: normaliseGrid(saved['gridInfo']),
				items: normaliseItems(saved['items']),
				trunkingRuns: normaliseRuns(saved['trunkingRuns'])
			})
		];
	}
	const boardIds = new Set<string>();
	boards = boards.map((board, index) => {
		const id = boardIds.has(board.id) ? `${board.id}-${index + 1}` : board.id;
		boardIds.add(id);
		return id === board.id ? board : { ...board, id };
	});
	// A part is one piece of hardware, so it can only be in one place.
	const itemIds = new Set<string>();
	const nodeIds = new Set<string>();
	boards = boards.map((board) => ({
		...board,
		items: board.items.filter((item) => {
			if (itemIds.has(item.id)) return false;
			itemIds.add(item.id);
			if (!item.diagramNodeId) return true;
			if (nodeIds.has(item.diagramNodeId)) return false;
			nodeIds.add(item.diagramNodeId);
			return true;
		})
	}));
	const first = boards[0] as Board;
	return {
		boards,
		activeBoardId: boards.some((board) => board.id === saved['activeBoardId']) ? (saved['activeBoardId'] as string) : first.id,
		unitSystem: saved['unitSystem'] === 'imperial' ? 'imperial' : saved['unitSystem'] === 'metric' ? 'metric' : fallbackUnits,
		camera: {
			scale: Math.min(8, Math.max(0.02, numberOr(saved['scale'], 1))),
			panX: numberOr(saved['panX'], 60),
			panY: numberOr(saved['panY'], 40)
		},
		cameraSaved: saved['version'] === SAVED_VERSION && saved['cameraSaved'] === true,
		hasAutoLayouted: !!saved['hasAutoLayouted'],
		skippedNodeIds: listOf(saved['skippedNodeIds']).filter((id): id is string => typeof id === 'string'),
		showLabels: saved['showLabels'] !== false,
		snapping: saved['snapping'] !== false
	};
}

export function saveSheet(sheet: BoardSheet): SavedBoardLayout {
	const first = sheet.boards[0] ?? createBoard({ name: 'Main board' });
	return {
		items: first.items,
		trunkingRuns: first.trunkingRuns,
		boardShape: first.shape,
		boardDimensions: first.dimensions,
		gridInfo: first.gridInfo,
		unitSystem: sheet.unitSystem,
		scale: sheet.camera.scale,
		panX: sheet.camera.panX,
		panY: sheet.camera.panY,
		hasAutoLayouted: sheet.hasAutoLayouted,
		version: SAVED_VERSION,
		boards: sheet.boards,
		activeBoardId: sheet.activeBoardId,
		skippedNodeIds: sheet.skippedNodeIds,
		showLabels: sheet.showLabels,
		snapping: sheet.snapping,
		cameraSaved: sheet.cameraSaved
	};
}

export const boardById = (sheet: BoardSheet, id: string | undefined): Board | undefined => (id ? sheet.boards.find((board) => board.id === id) : undefined);

export const activeBoard = (sheet: BoardSheet): Board => (boardById(sheet, sheet.activeBoardId) ?? sheet.boards[0]) as Board;

export function placedNodes(sheet: BoardSheet): Map<string, { boardId: string; item: BoardItem }> {
	const placed = new Map<string, { boardId: string; item: BoardItem }>();
	for (const board of sheet.boards) {
		for (const item of board.items) {
			if (item.diagramNodeId && !placed.has(item.diagramNodeId)) placed.set(item.diagramNodeId, { boardId: board.id, item });
		}
	}
	return placed;
}

export function findItem(sheet: BoardSheet, itemId: string): { boardId: string; item: BoardItem } | null {
	for (const board of sheet.boards) {
		const item = board.items.find((candidate) => candidate.id === itemId);
		if (item) return { boardId: board.id, item };
	}
	return null;
}

function nextBoardName(sheet: BoardSheet): string {
	const taken = new Set(sheet.boards.map((board) => board.name.trim().toLowerCase()));
	for (let number = sheet.boards.length + 1; ; number++) {
		const name = `Board ${number}`;
		if (!taken.has(name.toLowerCase())) return name;
	}
}

export function uniqueBoardName(sheet: BoardSheet, wanted: string, exceptId?: string): string {
	const base = wanted.trim() || nextBoardName(sheet);
	const taken = new Set(sheet.boards.filter((board) => board.id !== exceptId).map((board) => board.name.trim().toLowerCase()));
	if (!taken.has(base.toLowerCase())) return base;
	for (let number = 2; ; number++) {
		const name = `${base} ${number}`;
		if (!taken.has(name.toLowerCase())) return name;
	}
}

export const boardBox = (board: Board): Box => ({ x: board.x, y: board.y, w: board.dimensions.widthMm, h: board.dimensions.heightMm });
export const itemBox = (item: { xMm: number; yMm: number; widthMm: number; heightMm: number }): Box => ({ x: item.xMm, y: item.yMm, w: item.widthMm, h: item.heightMm });

export function updateBoard(sheet: BoardSheet, boardId: string, update: (board: Board) => Board): BoardSheet {
	let changed = false;
	const boards = sheet.boards.map((board) => {
		if (board.id !== boardId) return board;
		const next = update(board);
		if (next !== board) changed = true;
		return next;
	});
	return changed ? { ...sheet, boards } : sheet;
}

export function renameBoard(sheet: BoardSheet, boardId: string, name: string): BoardSheet {
	const wanted = name.trim();
	if (!wanted) return sheet;
	return updateBoard(sheet, boardId, (board) => (board.name === wanted ? board : { ...board, name: uniqueBoardName(sheet, wanted, boardId) }));
}

export function addBoard(sheet: BoardSheet, input: Partial<Board> & { name?: string } = {}): { sheet: BoardSheet; board: Board } {
	const all = boundsOf(sheet.boards.map(boardBox));
	const spot = all ? { x: all.x + all.w + GAP_BETWEEN_BOARDS_MM, y: all.y } : { x: 0, y: 0 };
	const board = createBoard({ ...input, name: uniqueBoardName(sheet, input.name ?? nextBoardName(sheet)), x: input.x ?? spot.x, y: input.y ?? spot.y });
	return { sheet: { ...sheet, boards: [...sheet.boards, board], activeBoardId: board.id }, board };
}

/** The last board can't go: a sheet always has somewhere to put parts. */
export function removeBoard(sheet: BoardSheet, boardId: string): BoardSheet {
	if (sheet.boards.length <= 1) return sheet;
	const boards = sheet.boards.filter((board) => board.id !== boardId);
	if (boards.length === sheet.boards.length) return sheet;
	return { ...sheet, boards, activeBoardId: sheet.activeBoardId === boardId ? (boards[0] as Board).id : sheet.activeBoardId };
}

/** Copies a board without parts from the schematic, since each of those is one piece of hardware. */
export function duplicateBoard(sheet: BoardSheet, boardId: string): { sheet: BoardSheet; board: Board } | null {
	const source = boardById(sheet, boardId);
	if (!source) return null;
	const { id: _id, fromZoneId: _fromZoneId, x: _x, y: _y, ...rest } = source;
	return addBoard(sheet, {
		...rest,
		name: `${source.name} copy`,
		items: source.items.filter((item) => !item.diagramNodeId).map((item) => ({ ...item, id: newId() })),
		trunkingRuns: source.trunkingRuns.map((run) => ({ ...run, id: newId() }))
	});
}

export function reorderBoards(sheet: BoardSheet, order: string[]): BoardSheet {
	const byId = new Map(sheet.boards.map((board) => [board.id, board]));
	const boards = order.flatMap((id) => byId.get(id) ?? []);
	for (const board of sheet.boards) if (!boards.includes(board)) boards.push(board);
	return { ...sheet, boards };
}

export function takeItems(sheet: BoardSheet, itemIds: string[]): { sheet: BoardSheet; taken: { boardId: string; item: BoardItem }[] } {
	const ids = new Set(itemIds);
	if (ids.size === 0) return { sheet, taken: [] };
	const taken: { boardId: string; item: BoardItem }[] = [];
	const boards = sheet.boards.map((board) => {
		if (!board.items.some((item) => ids.has(item.id))) return board;
		const kept: BoardItem[] = [];
		for (const item of board.items) {
			if (ids.has(item.id)) taken.push({ boardId: board.id, item });
			else kept.push(item);
		}
		return { ...board, items: kept };
	});
	return { sheet: taken.length ? { ...sheet, boards } : sheet, taken };
}

const ceilTo = (value: number, step: number): number => Math.ceil(value / step) * step;

/** Finds each part a free spot, biggest first. A board that can grow does; otherwise they wait below it. */
export function placeOnBoard(board: Board, items: BoardItem[]): Board {
	if (items.length === 0) return board;
	let { dimensions } = board;
	const placed = [...board.items];
	const boxes: Box[] = [...board.items.map(itemBox), ...board.trunkingRuns.map(itemBox)];
	const isFixed = board.sizeLocked || !!outlineOf(board.shape, board.dimensions);
	const biggestFirst = [...items].sort((a, b) => b.widthMm * b.heightMm - a.widthMm * a.heightMm);
	const options = { gap: PLACE_GAP_MM, margin: PLACE_MARGIN_MM };
	let overflowX = PLACE_MARGIN_MM;
	for (const item of biggestFirst) {
		let spot = firstFreeSpot(item.widthMm, item.heightMm, boxes, board.shape, dimensions, options);
		if (!spot && !isFixed) {
			const all = boundsOf(boxes);
			const below = all ? all.y + all.h + PLACE_GAP_MM : PLACE_MARGIN_MM;
			dimensions = {
				...dimensions,
				widthMm: ceilTo(Math.max(dimensions.widthMm, item.widthMm + PLACE_MARGIN_MM * 2), 10),
				heightMm: ceilTo(Math.max(dimensions.heightMm, below + item.heightMm + PLACE_MARGIN_MM), 10)
			};
			spot = firstFreeSpot(item.widthMm, item.heightMm, boxes, board.shape, dimensions, options) ?? { x: PLACE_MARGIN_MM, y: below };
		}
		if (!spot) {
			spot = { x: overflowX, y: dimensions.heightMm + 40 };
			overflowX += item.widthMm + PLACE_GAP_MM;
		}
		const moved = { ...item, xMm: spot.x, yMm: spot.y };
		placed.push(moved);
		boxes.push(itemBox(moved));
	}
	return { ...board, dimensions, items: placed };
}

/** Moves parts to a board. Ones given a spot go there, the rest find their own. */
export function moveItemsToBoard(sheet: BoardSheet, itemIds: string[], boardId: string, spots?: Map<string, { x: number; y: number }>): BoardSheet {
	const target = boardById(sheet, boardId);
	if (!target) return sheet;
	const moving = itemIds.filter((id) => !target.items.some((item) => item.id === id) || spots?.has(id));
	if (moving.length === 0) return sheet;
	const { sheet: without, taken } = takeItems(sheet, moving);
	if (taken.length === 0) return sheet;
	const atSpots = taken.flatMap(({ item }) => {
		const spot = spots?.get(item.id);
		return spot ? [{ ...item, xMm: spot.x, yMm: spot.y }] : [];
	});
	const looking = taken.filter(({ item }) => !spots?.has(item.id)).map(({ item }) => item);
	return updateBoard({ ...without, activeBoardId: boardId }, boardId, (board) => placeOnBoard({ ...board, items: [...board.items, ...atSpots] }, looking));
}

export const addItemsToBoard = (sheet: BoardSheet, boardId: string, items: BoardItem[]): BoardSheet =>
	items.length === 0 ? sheet : updateBoard(sheet, boardId, (board) => placeOnBoard(board, items));

export function itemIdsForNodes(sheet: BoardSheet, nodeIds: string[]): string[] {
	const wanted = new Set(nodeIds);
	return sheet.boards.flatMap((board) => board.items.filter((item) => item.diagramNodeId && wanted.has(item.diagramNodeId)).map((item) => item.id));
}

export function setSkipped(sheet: BoardSheet, nodeIds: string[], skipped: boolean): BoardSheet {
	const ids = new Set(sheet.skippedNodeIds);
	for (const id of nodeIds) {
		if (skipped) ids.add(id);
		else ids.delete(id);
	}
	return { ...sheet, skippedNodeIds: [...ids] };
}

/** The rows the row guides show, between trunking runs or at an even spacing. */
export function boardRows(board: Board): { index: number; top: number; bottom: number }[] {
	const height = board.dimensions.heightMm;
	const padding = Math.min(board.gridInfo.boardPadding, height / 4);
	const top = padding;
	const bottom = height - padding;
	const bands: { y0: number; y1: number }[] = [];
	const across = board.trunkingRuns.filter((run) => run.orientation === 'horizontal').sort((a, b) => a.yMm - b.yMm);
	for (const run of across) {
		const last = bands[bands.length - 1];
		if (last && run.yMm < last.y1 + 1) last.y1 = Math.max(last.y1, run.yMm + run.heightMm);
		else bands.push({ y0: run.yMm, y1: run.yMm + run.heightMm });
	}
	const inRange = bands.filter((band) => band.y1 > top && band.y0 < bottom);
	const rows: { top: number; bottom: number }[] = [];
	if (inRange.length === 0) {
		const count = Math.max(1, Math.round((bottom - top) / DEFAULT_ROW_MM));
		const each = (bottom - top) / count;
		for (let index = 0; index < count; index++) rows.push({ top: top + index * each, bottom: top + (index + 1) * each });
	} else {
		let from = top;
		for (const band of inRange) {
			rows.push({ top: from, bottom: band.y0 - ROW_CLEARANCE_MM });
			from = band.y1 + ROW_CLEARANCE_MM;
		}
		rows.push({ top: from, bottom });
	}
	const round = (value: number) => Math.round(value * 10) / 10;
	return rows.filter((row) => row.bottom - row.top >= 20).map((row, index) => ({ index: index + 1, top: round(row.top), bottom: round(row.bottom) }));
}

/** Changes a board's size, and a drawn outline stretches with it. */
export function resizeDimensions(dimensions: BoardDimensions, widthMm: number, heightMm: number): BoardDimensions {
	const next: BoardDimensions = { ...dimensions, widthMm, heightMm };
	if (dimensions.outline && dimensions.widthMm > 0 && dimensions.heightMm > 0) {
		next.outline = scaleOutline(dimensions.outline, widthMm / dimensions.widthMm, heightMm / dimensions.heightMm);
	}
	return next;
}

/** Grows or shrinks a board to wrap what is on it, keeping a wheel arch's cut-out its real size. */
export function wrapBoard(board: Board, padding = 35): Board {
	if (board.sizeLocked || outlineOf(board.shape, board.dimensions)) return board;
	const boxes = [...board.items.map(itemBox), ...board.trunkingRuns.map(itemBox)];
	const all = boundsOf(boxes);
	if (!all) return board;
	let width = Math.max(400, ceilTo(all.x + all.w + padding, 10));
	let height = Math.max(300, ceilTo(all.y + all.h + padding, 10));
	let dimensions = board.dimensions;
	const arch = archCutout(board.shape, board.dimensions);
	if (arch) {
		const archWidth = Math.round((arch.x1 - arch.x0) * 10) / 10;
		const archHeight = Math.round((board.dimensions.heightMm - arch.top) * 10) / 10;
		dimensions = { ...dimensions, archWidthMm: archWidth, archHeightMm: archHeight, ...(arch.radius > 0 ? { archCornerRadiusMm: arch.radius } : {}) };
		const shoulder = board.shape === 'wheel-arch-center' ? 200 : 100 + Math.max(0, dimensions.archInsetXMm ?? 0);
		width = Math.max(width, ceilTo(archWidth + shoulder, 10));
		const grown = archCutout(board.shape, { ...dimensions, widthMm: width, heightMm: archHeight + 1e6 });
		const overArch = grown ? boxes.filter((box) => box.x < grown.x1 && box.x + box.w > grown.x0) : [];
		const lowest = overArch.reduce((most, box) => Math.max(most, box.y + box.h), 0);
		height = Math.max(height, ceilTo(lowest + 10 + archHeight, 10), ceilTo(archHeight + 100, 10));
	}
	if (dimensions === board.dimensions && width === board.dimensions.widthMm && height === board.dimensions.heightMm) return board;
	return { ...board, dimensions: { ...dimensions, widthMm: width, heightMm: height } };
}

/** "Fit to its parts": a plain board also moves to start where its parts start. */
export function fitBoardToParts(board: Board, padding = 35): Board {
	let next: Board = { ...board };
	delete next.sizeLocked;
	if (outlineOf(next.shape, next.dimensions)) return board;
	const all = boundsOf([...next.items.map(itemBox), ...next.trunkingRuns.map(itemBox)]);
	if (!all) return board;
	if (next.shape === 'rectangle') {
		const round = (value: number) => Math.round(value * 10) / 10;
		const dx = round(all.x - padding);
		const dy = round(all.y - padding);
		if (dx || dy) {
			next = {
				...next,
				x: round(next.x + dx),
				y: round(next.y + dy),
				items: next.items.map((item) => ({ ...item, xMm: round(item.xMm - dx), yMm: round(item.yMm - dy) })),
				trunkingRuns: next.trunkingRuns.map((run) => ({ ...run, xMm: round(run.xMm - dx), yMm: round(run.yMm - dy) }))
			};
		}
	}
	const wrapped = wrapBoard(next, padding);
	const { sizeLocked: _sizeLocked, ...unlocked } = wrapped;
	return unlocked;
}
