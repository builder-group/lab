import type { DiagramDoc, DiagramNode } from '@/modules/diagram';
import { assignToBoard, boardFromZone, openSheet, removeFromBoards } from './autoLayout';
import { isBoardPart } from './parts';
import { placedNodes, saveSheet, setSkipped } from './sheet';
import type { Board, BoardItem, BoardSheet, TrunkingRun, UnitSystem } from './types';

const sheetCache = new WeakMap<object, BoardSheet>();

/** Reads a diagram's sheet. The same saved layout always gives the same sheet, ids and all. */
export function readDocSheet(doc: DiagramDoc, unitSystem: UnitSystem): BoardSheet {
	const saved = doc.boardLayout;
	if (saved && typeof saved === 'object') {
		const known = sheetCache.get(saved);
		// Not laid out yet, so the schematic may have since given it something to lay out.
		if (known?.hasAutoLayouted) return known;
		const sheet = openSheet(saved, doc.nodes, doc.wires, { unitSystem });
		sheetCache.set(saved, sheet);
		return sheet;
	}
	const known = sheetCache.get(doc);
	if (known) return known;
	const sheet = openSheet(null, doc.nodes, doc.wires, { unitSystem });
	sheetCache.set(doc, sheet);
	return sheet;
}

/** A doc holding this sheet. Remembers the sheet, so reading it back gives the very same one. */
export function withSheet(doc: DiagramDoc, sheet: BoardSheet): DiagramDoc {
	const saved = saveSheet(sheet);
	sheetCache.set(saved, sheet);
	return { ...doc, boardLayout: saved };
}

const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

/** Where a schematic part stands with the boards. */
export function boardStatus(doc: DiagramDoc, node: DiagramNode, unitSystem: UnitSystem) {
	const part = isBoardPart(node, doc.nodes, doc.wires);
	if (!part || node.type === 'area') return null;
	const sheet = readDocSheet(doc, unitSystem);
	const placed = placedNodes(sheet).get(node.id);
	const isSkipped = sheet.skippedNodeIds.includes(node.id);
	const status: 'placed' | 'skipped' | 'elsewhere' | 'to-place' = placed ? 'placed' : isSkipped ? 'skipped' : part.kind === 'elsewhere' ? 'elsewhere' : 'to-place';
	return { sheet, part, boardId: placed?.boardId ?? null, status };
}

/** Puts parts on a board from the schematic, or (`null`) says they aren't going on one. */
export function assignNodes(doc: DiagramDoc, nodeIds: string[], boardId: string | null, unitSystem: UnitSystem): { doc: DiagramDoc; message: string; boardId: string | null } {
	const sheet = readDocSheet(doc, unitSystem);
	const known = nodeIds.flatMap((id) => {
		const node = doc.nodes.find((candidate) => candidate.id === id);
		return node && isBoardPart(node, doc.nodes, doc.wires) ? [node] : [];
	});
	const what = known.length === 1 ? (known[0] as DiagramNode).label : plural(known.length, 'part');
	const ids = known.map((node) => node.id);
	if (boardId === null) {
		return {
			doc: withSheet(doc, setSkipped(removeFromBoards(sheet, ids), ids, true)),
			message: `${what} ${known.length === 1 ? 'is' : 'are'} not going on a board`,
			boardId: null
		};
	}
	const result = assignToBoard(sheet, ids, boardId, doc.nodes, doc.wires);
	const board = result.sheet.boards.find((candidate) => candidate.id === result.boardId);
	return {
		doc: withSheet(doc, result.sheet),
		message: boardId === 'new' ? `${what} moved to a new board, ${board?.name}` : `${what} moved to ${board?.name}`,
		boardId: result.boardId
	};
}

/** Messages for making or updating a board from a zone. */
export function makeBoardFromZone(doc: DiagramDoc, zoneId: string, unitSystem: UnitSystem): { doc: DiagramDoc; message: string; boardId: string } | null {
	const zone = doc.nodes.find((node) => node.id === zoneId);
	if (!zone) return null;
	const sheet = readDocSheet(doc, unitSystem);
	const result = boardFromZone(sheet, zone, doc.nodes, doc.wires);
	if (!result) return null;
	const name = result.sheet.boards.find((board) => board.id === result.boardId)?.name ?? 'Board';
	const parts = plural(result.count, 'part');
	if (result.existed && result.count === 0) return { doc, message: `${name} already holds everything in this zone`, boardId: result.boardId };
	const message = result.existed ? `Added ${parts} to ${name}` : result.count === 0 ? `Made ${name} — nothing in the zone mounts on a board yet` : `Made ${name} with ${parts} from the zone`;
	return { doc: withSheet(doc, result.sheet), message, boardId: result.boardId };
}

export function editItems(sheet: BoardSheet, itemIds: string[], update: (item: BoardItem, board: Board) => BoardItem): BoardSheet {
	const ids = new Set(itemIds);
	return {
		...sheet,
		boards: sheet.boards.map((board) => (board.items.some((item) => ids.has(item.id)) ? { ...board, items: board.items.map((item) => (ids.has(item.id) ? update(item, board) : item)) } : board))
	};
}

export function editRuns(sheet: BoardSheet, runIds: string[], update: (run: TrunkingRun, board: Board) => TrunkingRun): BoardSheet {
	const ids = new Set(runIds);
	return {
		...sheet,
		boards: sheet.boards.map((board) => (board.trunkingRuns.some((run) => ids.has(run.id)) ? { ...board, trunkingRuns: board.trunkingRuns.map((run) => (ids.has(run.id) ? update(run, board) : run)) } : board))
	};
}

/** Quarter turn about a part's centre. Its footprint swaps width and height. */
export function turnItem(item: BoardItem, clockwise = true): BoardItem {
	const round = (value: number) => Math.round(value * 10) / 10;
	const rotation = (((item.rotation ?? 0) + (clockwise ? 90 : 270)) % 360) as number;
	return {
		...item,
		rotation,
		widthMm: item.heightMm,
		heightMm: item.widthMm,
		xMm: round(item.xMm + (item.widthMm - item.heightMm) / 2),
		yMm: round(item.yMm + (item.heightMm - item.widthMm) / 2)
	};
}

export type AlignEdge = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';

/** Lines boxes up against a frame: the board, or the bounds of the boxes themselves. */
export function alignItems<T extends { xMm: number; yMm: number; widthMm: number; heightMm: number }>(items: T[], edge: AlignEdge, frame: { x: number; y: number; w: number; h: number }): T[] {
	return items.map((item) => {
		switch (edge) {
			case 'left':
				return { ...item, xMm: frame.x };
			case 'centre':
				return { ...item, xMm: frame.x + (frame.w - item.widthMm) / 2 };
			case 'right':
				return { ...item, xMm: frame.x + frame.w - item.widthMm };
			case 'top':
				return { ...item, yMm: frame.y };
			case 'middle':
				return { ...item, yMm: frame.y + (frame.h - item.heightMm) / 2 };
			default:
				return { ...item, yMm: frame.y + frame.h - item.heightMm };
		}
	});
}

/**
 * Spaces three or more boxes evenly between the outermost two, leaving those where they are. When
 * they don't fit there they sit side by side instead, moved back only as far as `boardMm` needs.
 */
export function distributeItems<T extends { id: string; xMm: number; yMm: number; widthMm: number; heightMm: number }>(items: T[], axis: 'x' | 'y', boardMm?: number): T[] {
	if (items.length < 3) return items;
	const key = axis === 'x' ? 'xMm' : 'yMm';
	const size = axis === 'x' ? 'widthMm' : 'heightMm';
	const ordered = [...items].sort((a, b) => a[key] - b[key]);
	const first = ordered[0] as T;
	const last = ordered[ordered.length - 1] as T;
	const total = ordered.reduce((sum, item) => sum + item[size], 0);
	const room = last[key] + last[size] - first[key] - total;
	const gap = Math.max(0, room) / (ordered.length - 1);
	const overrun = room < 0 && boardMm !== undefined ? Math.max(0, first[key] + total - boardMm) : 0;
	let at = Math.max(Math.min(first[key], 0), first[key] - overrun);
	const placed = new Map<string, number>();
	for (const item of ordered) {
		placed.set(item.id, Math.round(at * 10) / 10);
		at += item[size] + gap;
	}
	return items.map((item) => ({ ...item, [key]: placed.get(item.id) as number }));
}
