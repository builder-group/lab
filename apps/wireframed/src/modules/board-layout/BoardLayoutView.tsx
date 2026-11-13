import React from 'react';
import { Button } from '@/components/ui';
import type { PaletteEntry } from '@/modules/catalog';
import type { DiagramDoc } from '@/modules/diagram';
import type { CommandContext } from '@/modules/editor/commands';
import { ContextMenu } from '@/modules/editor/Menu';
import type { MenuEntry } from '@/modules/editor/menus';
import type { DiagramEditor } from '@/modules/editor/useDiagramEditor';
import { updateViewSettings, useViewSettings } from '@/modules/editor/viewSettings';
import { alignItems, distributeItems, editItems, editRuns, readDocSheet, turnItem, withSheet, type AlignEdge } from './actions';
import { assignToBoard, boardFromZone, itemFromPart, layOutBoard, removeFromBoards } from './autoLayout';
import { BoardCanvas, clampScale, NO_SELECTION, withOutline, zoomPercent, type BoardSelection, type BoardTool, type CanvasHandle, type PlacementGhost, type SheetEditor } from './BoardCanvas';
import { BoardExportDialog, BoardShortcutsDialog } from './BoardDialogs';
import { BoardInspector, type InspectorActions } from './BoardInspector';
import { BoardTray, type TrayPart, type TrayTab } from './BoardTray';
import { boundsOf, fitProblem, outlineOf, outlineProblem, shapeCorners, tidyOutline } from './geometry';
import { classifyParts, syncItems, zoneContents, type BoardPart } from './parts';
import {
	activeBoard,
	addBoard,
	addItemsToBoard,
	boardBox,
	duplicateBoard,
	findItem,
	fitBoardToParts,
	itemBox,
	moveItemsToBoard,
	newId,
	placedNodes,
	removeBoard,
	renameBoard,
	reorderBoards,
	resizeDimensions,
	setSkipped,
	takeItems,
	uniqueBoardName,
	updateBoard,
	wrapBoard
} from './sheet';
import type { Board, BoardCamera, BoardItem, BoardSheet, Box, TrunkingOrientation, TrunkingRun, TrunkingStyle } from './types';
import { boardUnits, nudgeStep, PX_PER_MM } from './units';

const FIT_PADDING_PX = 70;
const FIT_MAX_SCALE = 2.5;
const ZOOM_STEP = 1.25;
const CLICK_SLOP_PX = 4;
const CAMERA_KEY = 'wireframe-board-camera-';
const CAMERA_SAVE_DELAY_MS = 300;

export interface BoardViewHandle {
	zoomBy: (factor: number) => void;
	setZoom: (scale: number) => void;
	fit: () => void;
	reset: () => void;
	openExport: () => void;
	openShortcuts: () => void;
}

export interface BoardFocus {
	nodeId?: string;
	boardId?: string;
}

function rememberedCamera(diagramId: string): BoardCamera | null {
	try {
		const stored = localStorage.getItem(CAMERA_KEY + diagramId);
		if (!stored) return null;
		const parsed = JSON.parse(stored) as BoardCamera;
		return Number.isFinite(parsed.scale) && Number.isFinite(parsed.panX) && Number.isFinite(parsed.panY) ? parsed : null;
	} catch {
		return null;
	}
}

function rememberCamera(diagramId: string, camera: BoardCamera): void {
	try {
		localStorage.setItem(CAMERA_KEY + diagramId, JSON.stringify(camera));
	} catch {
		// A private window may not allow it, and the camera can do without.
	}
}

/** A diagram's sheet, kept in step with what the schematic now says about each part. */
function currentSheet(doc: DiagramDoc): BoardSheet {
	const sheet = readDocSheet(doc, boardUnits());
	const nodes = new Map(doc.nodes.map((node) => [node.id, node]));
	let changed = false;
	const boards = sheet.boards.map((board) => {
		const items = syncItems(board.items, nodes);
		if (items === board.items) return board;
		changed = true;
		return { ...board, items };
	});
	return changed ? { ...sheet, boards } : sheet;
}

export function BoardLayoutView(props: {
	editor: DiagramEditor;
	diagramId: string;
	diagramName: string;
	palette: PaletteEntry[];
	focus: BoardFocus | null;
	onFocusHandled: () => void;
	onNotice: (message: string) => void;
	onShowInSchematic: (nodeId: string) => void;
	menuContext: CommandContext;
	handleRef: React.RefObject<BoardViewHandle | null>;
}) {
	const { editor, diagramId, diagramName, palette, focus, onFocusHandled, onNotice, onShowInSchematic, menuContext, handleRef } = props;
	const { doc, apply, previewDoc, finishGesture, getDoc } = editor;
	const view = useViewSettings();

	const sheet = React.useMemo(() => currentSheet(doc), [doc]);
	const sheetRef = React.useRef(sheet);
	React.useLayoutEffect(() => {
		sheetRef.current = sheet;
	});
	const units = sheet.unitSystem;
	const board = activeBoard(sheet);

	const canvasRef = React.useRef<CanvasHandle | null>(null);
	const [camera, setCamera] = React.useState<BoardCamera>(() => rememberedCamera(diagramId) ?? (sheet.cameraSaved ? sheet.camera : { scale: 1, panX: 60, panY: 40 }));
	const cameraRef = React.useRef(camera);
	React.useLayoutEffect(() => {
		cameraRef.current = camera;
	});
	const [tool, setTool] = React.useState<BoardTool>('pan');
	const [selection, setSelection] = React.useState<BoardSelection>(NO_SELECTION);
	const [trayTab, setTrayTab] = React.useState<TrayTab>('place');
	const [editingBoardId, setEditingBoardId] = React.useState<string | null>(null);
	const [activeCorner, setActiveCorner] = React.useState<number | null>(null);
	const [hint, setHint] = React.useState<string | null>(null);
	const [dialog, setDialog] = React.useState<'export' | 'shortcuts' | null>(null);
	const [hiddenParts, setHiddenParts] = React.useState<Set<string>>(new Set());
	const [placing, setPlacing] = React.useState<{ queue: TrayPart[]; turned: boolean } | null>(null);
	const [trayDrag, setTrayDrag] = React.useState<{ part: TrayPart; parts: TrayPart[]; client: { x: number; y: number } } | null>(null);
	const [isOverTray, setIsOverTray] = React.useState(false);
	const [menu, setMenu] = React.useState<{ x: number; y: number; entries: MenuEntry[] } | null>(null);
	const [optionsOpen, setOptionsOpen] = React.useState(false);
	const [trunkingOpen, setTrunkingOpen] = React.useState(false);

	const save = React.useCallback((target: DiagramDoc, next: BoardSheet) => withSheet(target, { ...next, camera: cameraRef.current, cameraSaved: true }), []);

	// A diagram seen here for the first time keeps the layout it got, without an undo step for it.
	React.useEffect(() => {
		previewDoc((current) => {
			const opened = readDocSheet(current, boardUnits());
			const stored = current.boardLayout as { hasAutoLayouted?: boolean } | undefined;
			return !stored || stored.hasAutoLayouted !== opened.hasAutoLayouted ? withSheet(current, opened) : current;
		});
	}, [previewDoc]);

	const commit = React.useCallback(
		(update: (current: BoardSheet) => BoardSheet) => {
			apply((current) => {
				const base = currentSheet(current);
				const next = update(base);
				return next === base ? current : save(current, next);
			});
		},
		[apply, save]
	);

	const gestureRef = React.useRef<{ doc: DiagramDoc; sheet: BoardSheet } | null>(null);
	const sheetEditor: SheetEditor = React.useMemo(
		() => ({
			commit,
			beginGesture: () => {
				const startDoc = getDoc();
				gestureRef.current = { doc: startDoc, sheet: currentSheet(startDoc) };
			},
			preview: (update) => {
				const gesture = gestureRef.current;
				if (gesture) previewDoc((current) => save(current, update(gesture.sheet)));
			},
			endGesture: () => {
				const gesture = gestureRef.current;
				gestureRef.current = null;
				if (gesture) finishGesture(gesture.doc);
			},
			cancelGesture: () => {
				const gesture = gestureRef.current;
				gestureRef.current = null;
				if (gesture) previewDoc(() => gesture.doc);
			}
		}),
		[commit, finishGesture, getDoc, previewDoc, save]
	);

	const fitBoxes = React.useCallback((boxes: Box[]) => {
		const all = boundsOf(boxes);
		const size = canvasRef.current?.size();
		if (!all || !size) return;
		const scale = clampScale(Math.min((size.width - FIT_PADDING_PX * 2) / Math.max(all.w, 1), (size.height - FIT_PADDING_PX * 2) / Math.max(all.h, 1), FIT_MAX_SCALE));
		setCamera({ scale, panX: (size.width - all.w * scale) / 2 - all.x * scale, panY: (size.height - all.h * scale) / 2 - all.y * scale });
	}, []);

	const sheetBox = (owner: Board, item: { xMm: number; yMm: number; widthMm: number; heightMm: number }): Box => ({ x: owner.x + item.xMm, y: owner.y + item.yMm, w: item.widthMm, h: item.heightMm });

	const fitAll = React.useCallback(() => {
		const current = sheetRef.current;
		fitBoxes(current.boards.flatMap((owner) => [boardBox(owner), ...[...owner.items, ...owner.trunkingRuns].map((item) => sheetBox(owner, item))]));
	}, [fitBoxes]);

	const hasFramedRef = React.useRef(false);
	React.useEffect(() => {
		if (hasFramedRef.current) return;
		hasFramedRef.current = true;
		if (!rememberedCamera(diagramId) && !sheet.cameraSaved) fitAll();
	}, [diagramId, fitAll, sheet.cameraSaved]);

	React.useEffect(() => {
		const timer = window.setTimeout(() => rememberCamera(diagramId, camera), CAMERA_SAVE_DELAY_MS);
		return () => window.clearTimeout(timer);
	}, [camera, diagramId]);

	const zoomBy = React.useCallback((factor: number) => {
		const size = canvasRef.current?.size();
		if (!size) return;
		setCamera((current) => {
			const scale = clampScale(current.scale * factor);
			const ratio = scale / current.scale;
			const x = size.width / 2;
			const y = size.height / 2;
			return { scale, panX: x - (x - current.panX) * ratio, panY: y - (y - current.panY) * ratio };
		});
	}, []);

	React.useImperativeHandle(
		handleRef,
		() => ({
			zoomBy,
			setZoom: (scale) => zoomBy(scale / cameraRef.current.scale),
			fit: fitAll,
			reset: () => zoomBy(PX_PER_MM / cameraRef.current.scale),
			openExport: () => setDialog('export'),
			openShortcuts: () => setDialog('shortcuts')
		}),
		[fitAll, zoomBy]
	);

	const parts = React.useMemo(() => classifyParts(doc.nodes, doc.wires), [doc.nodes, doc.wires]);
	const nodeIds = React.useMemo(() => new Set(doc.nodes.map((node) => node.id)), [doc.nodes]);
	const placed = React.useMemo(() => placedNodes(sheet), [sheet]);
	const toPlace = parts.filter((part) => part.kind === 'board' && !placed.has(part.node.id) && !sheet.skippedNodeIds.includes(part.node.id));
	const elsewhere = parts.filter((part) => part.kind === 'elsewhere' && !placed.has(part.node.id) && !sheet.skippedNodeIds.includes(part.node.id));
	const skipped = parts.filter((part) => sheet.skippedNodeIds.includes(part.node.id) && !placed.has(part.node.id));
	const placedCount = parts.filter((part) => part.kind === 'board' && placed.has(part.node.id)).length;
	const orphans = sheet.boards.flatMap((owner) => owner.items.filter((item) => item.diagramNodeId && !nodeIds.has(item.diagramNodeId)).map((item) => item.id));

	const zones = doc.nodes
		.filter((node) => node.type === 'area')
		.map((zone) => {
			const inside = new Set(zoneContents(doc.nodes, zone.id));
			return {
				id: zone.id,
				label: zone.label.replace(/<[^>]+>/g, '').trim() || 'Zone',
				partCount: parts.filter((part) => inside.has(part.node.id) && part.kind === 'board').length,
				hasBoard: sheet.boards.some((owner) => owner.fromZoneId === zone.id)
			};
		});

	const selectedItems = selection.itemIds.flatMap((id) => {
		const owner = sheet.boards.find((candidate) => candidate.items.some((item) => item.id === id));
		const item = owner?.items.find((candidate) => candidate.id === id);
		return owner && item ? [{ item, board: owner }] : [];
	});
	const selectedRun = selection.runIds.flatMap((id) => sheet.boards.flatMap((owner) => owner.trunkingRuns.filter((run) => run.id === id)))[0] ?? null;

	const placeTrayPart = React.useCallback(
		(part: TrayPart, target: Board, spot: { x: number; y: number } | null, turned = false) => {
			const width = turned ? part.heightMm : part.widthMm;
			const height = turned ? part.widthMm : part.heightMm;
			const base: BoardItem = part.part
				? itemFromPart(part.part)
				: { id: newId(), componentId: part.key, label: part.label, xMm: 0, yMm: 0, widthMm: part.widthMm, heightMm: part.heightMm, category: part.category, rotation: 0, locked: false };
			const item: BoardItem = { ...base, widthMm: width, heightMm: height, rotation: turned ? 90 : 0 };
			commit((current) => {
				const skipCleared = part.part ? setSkipped(current, [part.part.node.id], false) : current;
				if (!spot) return addItemsToBoard({ ...skipCleared, activeBoardId: target.id }, target.id, [item]);
				return updateBoard({ ...skipCleared, activeBoardId: target.id }, target.id, (owner) => ({ ...owner, items: [...owner.items, { ...item, xMm: Math.round(spot.x), yMm: Math.round(spot.y) }] }));
			});
		},
		[commit]
	);

	const beginTrayDrag = (trayParts: TrayPart[], event: React.PointerEvent) => {
		if (event.button !== 0) return;
		const [first] = trayParts;
		if (!first) return;
		const start = { x: event.clientX, y: event.clientY };
		let moved = false;
		const onMove = (move: PointerEvent) => {
			if (!moved && Math.hypot(move.clientX - start.x, move.clientY - start.y) < CLICK_SLOP_PX) return;
			moved = true;
			setTrayDrag({ part: first, parts: trayParts, client: { x: move.clientX, y: move.clientY } });
		};
		const onUp = (up: PointerEvent) => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			setTrayDrag(null);
			if (!moved) {
				// Library parts add straight away. Parts from the schematic get placed by hand.
				if (!first.part) {
					placeTrayPart(first, activeBoard(sheetRef.current), null);
					return;
				}
				setPlacing({ queue: trayParts, turned: false });
				setTool((current) => (current === 'ruler' || current === 'draw' ? 'pan' : current));
				return;
			}
			const element = document.elementFromPoint(up.clientX, up.clientY);
			if (!element?.closest('[data-board-canvas]')) return;
			const handle = canvasRef.current;
			if (!handle) return;
			const point = handle.clientToSheet(up.clientX, up.clientY);
			const target = handle.boardAt(point.x, point.y);
			if (!target) {
				onNotice('Drop it onto a board. Parts live on boards — make one with B, or drop onto an existing board.');
				return;
			}
			placeTrayPart(first, target, { x: point.x - target.x - first.widthMm / 2, y: point.y - target.y - first.heightMm / 2 });
		};
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
	};

	const onPlaceAt = (point: { x: number; y: number }) => {
		const handle = canvasRef.current;
		const [next, ...rest] = placing?.queue ?? [];
		if (!handle || !next) return;
		const target = handle.boardAt(point.x, point.y);
		if (!target) {
			onNotice('Drop it onto a board. Parts live on boards — make one with B, or drop onto an existing board.');
			return;
		}
		const turned = placing?.turned ?? false;
		const width = turned ? next.heightMm : next.widthMm;
		const height = turned ? next.widthMm : next.heightMm;
		placeTrayPart(next, target, { x: point.x - target.x - width / 2, y: point.y - target.y - height / 2 }, turned);
		setPlacing(rest.length > 0 ? { queue: rest, turned } : null);
	};

	const placeAllOnActive = () => {
		const items = toPlace.map((part) => itemFromPart(part));
		commit((current) => addItemsToBoard(current, current.activeBoardId, items));
		onNotice(`Placed ${items.length} ${items.length === 1 ? 'part' : 'parts'} on ${board.name}`);
	};

	const returnToTray = React.useCallback(
		(itemIds: string[]) => {
			if (itemIds.length === 0) return;
			const current = sheetRef.current;
			const isExtraOrOrphan = (id: string) => {
				const found = findItem(current, id);
				return !!found && (!found.item.diagramNodeId || !nodeIds.has(found.item.diagramNodeId));
			};
			const removed = itemIds.filter(isExtraOrOrphan).length;
			commit((latest) => takeItems(latest, itemIds).sheet);
			setSelection(NO_SELECTION);
			const back = itemIds.length - removed;
			if (back > 0) onNotice(back === 1 ? 'Part back in the tray' : `${back} parts back in the tray`);
			else onNotice(removed === 1 ? 'Part removed' : `${removed} parts removed`);
		},
		[commit, nodeIds, onNotice]
	);

	const newBoard = () => {
		commit((current) => addBoard(current).sheet);
		setSelection(NO_SELECTION);
		setTrayTab('boards');
	};

	const stepBoard = (direction: 1 | -1) => {
		const { boards, activeBoardId } = sheetRef.current;
		const index = boards.findIndex((candidate) => candidate.id === activeBoardId);
		const next = boards[(index + direction + boards.length) % boards.length];
		if (next) {
			commit((current) => ({ ...current, activeBoardId: next.id }));
			setSelection(NO_SELECTION);
		}
	};

	const activate = React.useCallback(
		(boardId: string) => {
			// Switching boards isn't an edit worth an undo step.
			if (sheetRef.current.activeBoardId !== boardId) previewDoc((current) => save(current, { ...currentSheet(current), activeBoardId: boardId }));
		},
		[previewDoc, save]
	);

	const autoLayoutBoard = (boardId: string) => {
		const target = sheet.boards.find((candidate) => candidate.id === boardId);
		if (!target) return;
		const onThisBoard = new Set(target.items.flatMap((item) => (item.diagramNodeId ? [item.diagramNodeId] : [])));
		const onBoardParts = parts.filter((part) => onThisBoard.has(part.node.id));
		if (target.items.length === 0 && target.trunkingRuns.length === 0 && toPlace.length === 0) {
			onNotice('Nothing on this board to lay out. Place parts from the tray first.');
			return;
		}
		const custom = new Map(target.items.filter((item) => item.customSize).map((item) => [item.diagramNodeId, item]));
		// A size typed by hand still holds, and a part that isn't on the schematic stays on the board.
		const sized: BoardPart[] = onBoardParts.map((part) => {
			const typed = custom.get(part.node.id);
			return typed ? { ...part, widthMm: typed.widthMm, heightMm: typed.heightMm } : part;
		});
		const toLay = sized.length > 0 ? sized : toPlace;
		commit((current) => {
			const owner = current.boards.find((candidate) => candidate.id === boardId);
			if (!owner) return current;
			const extras = owner.items.filter((item) => !item.diagramNodeId);
			const laidOut = layOutBoard(owner, toLay, doc.nodes, doc.wires);
			const withCustom = { ...laidOut, items: laidOut.items.map((item) => (custom.has(item.diagramNodeId) ? { ...item, customSize: true } : item)) };
			const finished = extras.length > 0 ? wrapBoard({ ...withCustom, items: [...withCustom.items, ...extras.map((item) => ({ ...item, xMm: 0, yMm: 0 }))] }) : withCustom;
			return { ...updateBoard(current, boardId, () => finished), hasAutoLayouted: true };
		});
		onNotice(`${target.name} laid out again`);
	};

	const addTrunking = (style: TrunkingStyle, orientation: TrunkingOrientation) => {
		const width = board.gridInfo.trunkingHeight || 25;
		const { widthMm, heightMm } = board.dimensions;
		const margin = 20;
		const id = newId();
		const run: TrunkingRun =
			orientation === 'horizontal'
				? { id, xMm: margin, yMm: Math.round((heightMm - width) / 2), widthMm: Math.max(60, widthMm - margin * 2), heightMm: width, orientation, style }
				: { id, xMm: Math.round((widthMm - width) / 2), yMm: margin, widthMm: width, heightMm: Math.max(60, heightMm - margin * 2), orientation, style };
		commit((current) => updateBoard(current, board.id, (owner) => ({ ...owner, trunkingRuns: [...owner.trunkingRuns, run] })));
		setSelection({ itemIds: [], runIds: [id] });
		setTrunkingOpen(false);
	};

	const finishPen = (points: { x: number; y: number }[]) => {
		const problem = outlineProblem(points);
		if (problem === 'too-few') {
			onNotice('A board needs at least three corners');
			return;
		}
		if (problem === 'crossing') {
			onNotice('Two edges cross — take corners back with Backspace and go round the other way');
			return;
		}
		if (problem === 'too-small') {
			onNotice('That shape is too small to be a board');
			return;
		}
		const tidy = tidyOutline(points);
		const name = uniqueBoardName(sheetRef.current, `Board ${sheetRef.current.boards.length + 1}`);
		commit((current) => addBoard(current, { name, x: Math.round(tidy.dx * 10) / 10, y: Math.round(tidy.dy * 10) / 10, shape: 'custom', dimensions: { widthMm: tidy.w, heightMm: tidy.h, outline: tidy.points } }).sheet);
		setTool('pan');
		onNotice(`${name} made from your shape`);
	};

	const editShape = (boardId: string) => {
		activate(boardId);
		setSelection(NO_SELECTION);
		setActiveCorner(null);
		setEditingBoardId(boardId);
	};

	const focusRename = (boardId: string) => {
		activate(boardId);
		setSelection(NO_SELECTION);
		updateViewSettings({ rightPanelHidden: false });
		window.setTimeout(() => {
			const input = document.querySelector<HTMLInputElement>('.board-name-input');
			input?.focus();
			input?.select();
		});
	};

	const actions: InspectorActions = {
		updateItems: (ids, patch) => commit((current) => editItems(current, ids, patch)),
		turn: (ids, clockwise) => commit((current) => editItems(current, ids, (item) => (item.locked ? item : turnItem(item, clockwise)))),
		align: (ids, edge, to) => alignSelection(ids, edge, to),
		distribute: (ids, axis) => {
			commit((current) => {
				const owners = current.boards.filter((owner) => owner.items.some((item) => ids.includes(item.id)));
				const ownerItems = owners.flatMap((owner) => owner.items.filter((item) => ids.includes(item.id)));
				const only = owners.length === 1 ? owners[0] : undefined;
				const spaced = new Map(distributeItems(ownerItems, axis, only && (axis === 'x' ? only.dimensions.widthMm : only.dimensions.heightMm)).map((item) => [item.id, item]));
				return editItems(current, ids, (item) => spaced.get(item.id) ?? item);
			});
		},
		toTray: returnToTray,
		lock: (ids) => {
			const anyUnlocked = selectedItems.some(({ item }) => ids.includes(item.id) && !item.locked);
			commit((current) => editItems(current, ids, (item) => ({ ...item, locked: anyUnlocked })));
		},
		moveToBoard: (ids, boardId) => {
			commit((current) => {
				if (boardId === 'new') {
					const made = addBoard(current);
					return moveItemsToBoard(made.sheet, ids, made.board.id);
				}
				return moveItemsToBoard(current, ids, boardId);
			});
			const name = boardId === 'new' ? 'a new board' : sheet.boards.find((candidate) => candidate.id === boardId)?.name;
			onNotice(`Moved to ${name}`);
		},
		showInSchematic: onShowInSchematic,
		updateRun: (id, patch) => commit((current) => editRuns(current, [id], (run) => ({ ...run, ...patch }))),
		deleteRun: (id) => {
			commit((current) => ({ ...current, boards: current.boards.map((owner) => ({ ...owner, trunkingRuns: owner.trunkingRuns.filter((run) => run.id !== id) })) }));
			setSelection(NO_SELECTION);
		},
		updateBoard: (id, update) => commit((current) => updateBoard(current, id, update)),
		rename: (id, name) => commit((current) => renameBoard(current, id, name)),
		setShape: (id, shape) => {
			commit((current) =>
				updateBoard(current, id, (owner) => {
					if (shape === 'custom') {
						return withOutline(owner, shapeCorners(owner.shape, owner.dimensions));
					}
					const { outline: _outline, ...rest } = owner.dimensions;
					return { ...owner, shape, dimensions: rest };
				})
			);
			if (shape === 'custom') editShape(id);
			else setEditingBoardId(null);
		},
		setSize: (id, width, height) => commit((current) => updateBoard(current, id, (owner) => ({ ...owner, sizeLocked: true, dimensions: resizeDimensions(owner.dimensions, width, height) }))),
		fit: (id) => commit((current) => updateBoard(current, id, fitBoardToParts)),
		duplicate: (id) => commit((current) => duplicateBoard(current, id)?.sheet ?? current),
		remove: (id) => {
			const target = sheet.boards.find((candidate) => candidate.id === id);
			if (!target) return;
			if (sheet.boards.length <= 1) {
				onNotice('A sheet keeps at least one board');
				return;
			}
			commit((current) => removeBoard(current, id));
			setSelection(NO_SELECTION);
			const onSchematic = target.items.filter((item) => item.diagramNodeId).length;
			onNotice(onSchematic > 0 ? `${target.name} deleted. Its ${onSchematic} parts are back in the tray.` : `${target.name} deleted`);
		},
		editCorners: (id) => {
			if (id) editShape(id);
			else {
				setEditingBoardId(null);
				setActiveCorner(null);
			}
		},
		updateCorner: (id, index, patch) => {
			commit((current) =>
				updateBoard(current, id, (owner) => {
					const points = shapeCorners(owner.shape, owner.dimensions).map((corner, at) => (at === index ? { ...corner, ...patch } : corner));
					if (outlineProblem(points)) {
						onNotice('Two edges would cross — the corner stays where it was');
						return owner;
					}
					return withOutline(owner, points);
				})
			);
		},
		removeCorner: (id, index) => removeCorner(id, index),
		roundAll: (id, radius) =>
			commit((current) =>
				updateBoard(current, id, (owner) =>
					withOutline(
						owner,
						shapeCorners(owner.shape, owner.dimensions).map((corner) => ({ ...corner, r: radius }))
					)
				)
			)
	};

	function removeCorner(id: string, index: number) {
		const owner = sheetRef.current.boards.find((candidate) => candidate.id === id);
		if (!owner) return;
		const points = shapeCorners(owner.shape, owner.dimensions);
		if (points.length <= 3) {
			onNotice('A board needs at least three corners and some area');
			return;
		}
		const next = points.filter((_corner, at) => at !== index);
		if (outlineProblem(next)) {
			onNotice(outlineProblem(next) === 'crossing' ? 'Two edges would cross — the corner stays where it was' : 'A board needs at least three corners and some area');
			return;
		}
		commit((current) => updateBoard(current, id, (candidate) => withOutline(candidate, next)));
		setActiveCorner(null);
	}

	function alignSelection(ids: string[], edge: AlignEdge, to: 'board' | 'each') {
		commit((current) => {
			const owned = current.boards.flatMap((owner) => owner.items.filter((item) => ids.includes(item.id) && !item.locked).map((item) => ({ item, owner })));
			if (owned.length === 0) return current;
			const moved = new Map<string, BoardItem>();
			if (to === 'board') {
				for (const { item, owner } of owned) {
					const [aligned] = alignItems([item], edge, { x: 0, y: 0, w: owner.dimensions.widthMm, h: owner.dimensions.heightMm });
					if (aligned) moved.set(item.id, aligned);
				}
			} else {
				const frame = boundsOf(owned.map(({ item }) => itemBox(item)));
				if (!frame) return current;
				for (const aligned of alignItems(owned.map(({ item }) => item), edge, frame)) moved.set(aligned.id, aligned);
			}
			return editItems(current, ids, (item) => moved.get(item.id) ?? item);
		});
	}

	const duplicateSelection = () => {
		const [first] = selectedItems;
		if (!first) return;
		const { item, board: owner } = first;
		if (!item.diagramNodeId) {
			const id = newId();
			commit((current) => updateBoard(current, owner.id, (candidate) => ({ ...candidate, items: [...candidate.items, { ...item, id, xMm: item.xMm + 20, yMm: item.yMm + 20 }] })));
			setSelection({ itemIds: [id], runIds: [] });
			return;
		}
		const nextCopy = toPlace.find((part) => part.componentId === item.componentId);
		if (!nextCopy) {
			onNotice('That part is one piece of hardware on your schematic. Add another on the schematic and it will be here to place.');
			return;
		}
		const made = itemFromPart(nextCopy, { x: item.xMm + 20, y: item.yMm + 20 });
		commit((current) => updateBoard(current, owner.id, (candidate) => ({ ...candidate, items: [...candidate.items, made] })));
		setSelection({ itemIds: [made.id], runIds: [] });
	};

	// Show what the schematic asked for: a part, or a whole board.
	React.useEffect(() => {
		if (!focus) return;
		const current = sheetRef.current;
		const found = focus.nodeId ? placedNodes(current).get(focus.nodeId) : undefined;
		const owner = current.boards.find((candidate) => candidate.id === (found?.boardId ?? focus.boardId));
		if (found && owner) {
			activate(owner.id);
			setSelection({ itemIds: [found.item.id], runIds: [] });
			fitBoxes([{ x: owner.x + found.item.xMm - 100, y: owner.y + found.item.yMm - 100, w: found.item.widthMm + 200, h: found.item.heightMm + 200 }]);
		} else if (owner) {
			activate(owner.id);
			setSelection(NO_SELECTION);
			fitBoxes([boardBox(owner)]);
		} else if (focus.nodeId) {
			setTrayTab('place');
		}
		onFocusHandled();
	}, [activate, fitBoxes, focus, onFocusHandled]);

	const selectedIdsRef = React.useRef(selection);
	React.useLayoutEffect(() => {
		selectedIdsRef.current = selection;
	});

	const handleKeyDown = (event: KeyboardEvent) => {
		const target = event.target;
		if (target instanceof HTMLElement && (target.matches('input, select, textarea') || target.isContentEditable)) return;
		if (document.querySelector('dialog[open], [role="menu"]')) return;
		if (canvasRef.current?.handleKey(event)) {
			event.preventDefault();
			return;
		}
		const mod = event.metaKey || event.ctrlKey;
		const key = event.key.toLowerCase();
		const ids = selectedIdsRef.current.itemIds;
		const hasSelection = ids.length > 0;

		if (key === 'escape') {
			if (placing) setPlacing(null);
			else if (editingBoardId) {
				setEditingBoardId(null);
				setActiveCorner(null);
			} else if (tool !== 'pan') setTool('pan');
			else setSelection(NO_SELECTION);
			return;
		}
		if (editingBoardId && !mod) {
			const owner = sheet.boards.find((candidate) => candidate.id === editingBoardId);
			if (owner) {
				const corners = shapeCorners(owner.shape, owner.dimensions);
				if (key === 'enter') {
					setEditingBoardId(null);
					setActiveCorner(null);
					event.preventDefault();
					return;
				}
				if (key === 'tab') {
					event.preventDefault();
					setActiveCorner((current) => (current === null ? 0 : (current + (event.shiftKey ? -1 : 1) + corners.length) % corners.length));
					return;
				}
				if (activeCorner !== null && (key === 'delete' || key === 'backspace')) {
					event.preventDefault();
					removeCorner(owner.id, activeCorner);
					return;
				}
				if (activeCorner !== null && key.startsWith('arrow')) {
					event.preventDefault();
					const step = nudgeStep(units, event.shiftKey);
					const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0;
					const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0;
					const corner = corners[activeCorner];
					if (corner) actions.updateCorner(owner.id, activeCorner, { x: corner.x + dx, y: corner.y + dy });
					return;
				}
			}
		}
		if (key.startsWith('arrow')) {
			event.preventDefault();
			if (!hasSelection && selectedIdsRef.current.runIds.length === 0) return;
			if (mod && event.shiftKey) {
				const edge: AlignEdge = key === 'arrowleft' ? 'left' : key === 'arrowright' ? 'right' : key === 'arrowup' ? 'top' : 'bottom';
				alignSelection(ids, edge, ids.length > 1 ? 'each' : 'board');
				return;
			}
			const step = nudgeStep(units, event.shiftKey);
			const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0;
			const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0;
			const round = (value: number) => Math.round(value * 100) / 100;
			editor.coalesce(
				'board-nudge',
				(current) => {
					const base = currentSheet(current);
					const moved = editItems(base, ids, (item) => (item.locked ? item : { ...item, xMm: round(item.xMm + dx), yMm: round(item.yMm + dy) }));
					return save(current, editRuns(moved, selectedIdsRef.current.runIds, (run) => ({ ...run, xMm: round(run.xMm + dx), yMm: round(run.yMm + dy) })));
				},
				400
			);
			return;
		}
		if (mod && key === 'a') {
			event.preventDefault();
			setSelection({ itemIds: board.items.map((item) => item.id), runIds: [] });
			return;
		}
		if (mod && key === 'd') {
			event.preventDefault();
			duplicateSelection();
			return;
		}
		if (mod) return;
		if (event.shiftKey && event.code === 'Digit1') {
			fitAll();
			return;
		}
		if (event.shiftKey && event.code === 'Digit2') {
			if (selectedItems.length > 0) fitBoxes(selectedItems.map(({ item, board: owner }) => sheetBox(owner, item)));
			return;
		}
		if (event.shiftKey && event.code === 'Digit0') {
			zoomBy(PX_PER_MM / cameraRef.current.scale);
			return;
		}
		switch (key) {
			case 'delete':
			case 'backspace':
				if (selectedRun) actions.deleteRun(selectedRun.id);
				else if (hasSelection) returnToTray(ids);
				break;
			case 'h':
				setTool('pan');
				break;
			case 'v':
				setTool('select');
				break;
			case 'm':
				setTool('ruler');
				break;
			case 'p':
				setPlacing(null);
				setEditingBoardId(null);
				setTool('draw');
				break;
			case 's':
				commit((current) => ({ ...current, snapping: !current.snapping }));
				onNotice(sheet.snapping ? 'Snapping off' : 'Snapping on');
				break;
			case 'b':
				newBoard();
				break;
			case 'n':
				stepBoard(event.shiftKey ? -1 : 1);
				break;
			case 'enter':
				focusRename(board.id);
				break;
			case 'e':
				editShape(board.id);
				break;
			case 'r':
				if (placing) setPlacing({ ...placing, turned: !placing.turned });
				else if (hasSelection) actions.turn(ids, !event.shiftKey);
				break;
			case 'k':
				if (hasSelection) actions.lock(ids);
				break;
			case '+':
			case '=':
				zoomBy(ZOOM_STEP);
				break;
			case '-':
			case '_':
				zoomBy(1 / ZOOM_STEP);
				break;
			default:
				return;
		}
		event.preventDefault();
	};
	const handleKeyRef = React.useRef(handleKeyDown);
	React.useLayoutEffect(() => {
		handleKeyRef.current = handleKeyDown;
	});
	React.useEffect(() => {
		const onKey = (event: KeyboardEvent) => handleKeyRef.current(event);
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, []);

	const moveToBoardEntries = (ids: string[]): MenuEntry[] => [
		...sheet.boards.map((candidate): MenuEntry => ({ type: 'action', label: candidate.name, run: () => actions.moveToBoard(ids, candidate.id) })),
		{ type: 'separator' },
		{ type: 'action', label: 'New board', run: () => actions.moveToBoard(ids, 'new') }
	];

	const boardMenuEntries = (owner: Board): MenuEntry[] => {
		const index = sheet.boards.findIndex((candidate) => candidate.id === owner.id);
		return [
			{ type: 'action', label: 'Edit shape', run: () => editShape(owner.id) },
			{ type: 'action', label: 'Auto layout this board', run: () => autoLayoutBoard(owner.id) },
			{ type: 'action', label: 'Zoom to board', run: () => fitBoxes([boardBox(owner)]) },
			{ type: 'action', label: 'Fit board to its parts', enabled: () => !outlineOf(owner.shape, owner.dimensions) && owner.items.length + owner.trunkingRuns.length > 0, run: () => actions.fit(owner.id) },
			{ type: 'action', label: owner.showRows ? 'Hide row guides' : 'Show row guides', run: () => commit((current) => updateBoard(current, owner.id, (candidate) => ({ ...candidate, showRows: !candidate.showRows }))) },
			{ type: 'separator' },
			{
				type: 'action',
				label: 'Move up',
				enabled: () => index > 0,
				run: () => {
					const order = sheet.boards.map((candidate) => candidate.id);
					order.splice(index - 1, 0, order.splice(index, 1)[0] as string);
					commit((current) => reorderBoards(current, order));
				}
			},
			{
				type: 'action',
				label: 'Move down',
				enabled: () => index < sheet.boards.length - 1,
				run: () => {
					const order = sheet.boards.map((candidate) => candidate.id);
					order.splice(index + 1, 0, order.splice(index, 1)[0] as string);
					commit((current) => reorderBoards(current, order));
				}
			},
			{ type: 'action', label: 'Duplicate board', run: () => actions.duplicate(owner.id) },
			{ type: 'action', label: 'Delete board', enabled: () => sheet.boards.length > 1, run: () => actions.remove(owner.id) },
			{ type: 'separator' },
			{ type: 'action', label: 'Export…', run: () => setDialog('export') }
		];
	};

	const openCanvasMenu = (request: Parameters<React.ComponentProps<typeof BoardCanvas>['onContextMenu']>[0]) => {
		const { x, y, target } = request;
		if (target.kind === 'item') {
			const ids = selection.itemIds.includes(target.id) ? selection.itemIds : [target.id];
			if (!selection.itemIds.includes(target.id)) setSelection({ itemIds: ids, runIds: [] });
			const found = findItem(sheet, target.id);
			const isLocked = found?.item.locked;
			const nodeId = found?.item.diagramNodeId;
			setMenu({
				x,
				y,
				entries: [
					{ type: 'action', label: 'Rotate', run: () => actions.turn(ids, true) },
					{ type: 'action', label: isLocked ? 'Unlock' : 'Lock in place', run: () => commit((current) => editItems(current, ids, (item) => ({ ...item, locked: !isLocked }))) },
					{ type: 'submenu', label: 'Move to board', items: moveToBoardEntries(ids) },
					{ type: 'action', label: ids.length > 1 ? 'Zoom to selection' : 'Zoom to part', run: () => fitBoxes(ids.flatMap((id) => { const hit = findItem(sheet, id); const owner = hit && sheet.boards.find((candidate) => candidate.id === hit.boardId); return hit && owner ? [sheetBox(owner, hit.item)] : []; })) },
					...(nodeId && nodeIds.has(nodeId) ? [{ type: 'action' as const, label: 'Show in schematic', run: () => onShowInSchematic(nodeId) }] : []),
					{ type: 'separator' },
					{ type: 'action', label: 'Return to tray', run: () => returnToTray(ids) }
				]
			});
			return;
		}
		if (target.kind === 'run') {
			const owner = sheet.boards.find((candidate) => candidate.trunkingRuns.some((run) => run.id === target.id));
			const run = owner?.trunkingRuns.find((candidate) => candidate.id === target.id);
			if (!run) return;
			setSelection({ itemIds: [], runIds: [run.id] });
			setMenu({
				x,
				y,
				entries: [
					{ type: 'action', label: 'Turn', run: () => actions.updateRun(run.id, { orientation: run.orientation === 'horizontal' ? 'vertical' : 'horizontal', widthMm: run.heightMm, heightMm: run.widthMm }) },
					{ type: 'action', label: run.style === 'slotted' ? 'Make it a cable slot' : 'Make it slotted trunking', run: () => actions.updateRun(run.id, { style: run.style === 'slotted' ? 'cable-slot' : 'slotted' }) },
					{ type: 'separator' },
					{ type: 'action', label: 'Delete trunking', run: () => actions.deleteRun(run.id) }
				]
			});
			return;
		}
		if (target.kind === 'board') {
			const owner = sheet.boards.find((candidate) => candidate.id === target.id);
			if (owner) {
				activate(owner.id);
				setMenu({ x, y, entries: boardMenuEntries(owner) });
			}
		}
	};

	const trayPartMenu = (trayParts: BoardPart[], event: React.MouseEvent) => {
		const ids = trayParts.map((part) => part.node.id);
		const label = trayParts.length > 1 ? `Place by clicking (${trayParts.length})` : 'Place by clicking';
		const [first] = trayParts;
		const asTray = trayParts.map((part): TrayPart => ({ key: part.node.id, label: part.label, widthMm: part.widthMm, heightMm: part.heightMm, category: part.category, part }));
		setMenu({
			x: event.clientX,
			y: event.clientY,
			entries: [
				{ type: 'action', label, run: () => setPlacing({ queue: asTray, turned: false }) },
				{ type: 'action', label: `Put on ${board.name}`, run: () => commit((current) => assignToBoard(current, ids, current.activeBoardId, doc.nodes, doc.wires).sheet) },
				...(sheet.boards.length > 1
					? [
							{
								type: 'submenu' as const,
								label: 'Put on a board',
								items: sheet.boards.map((candidate): MenuEntry => ({ type: 'action', label: candidate.name, run: () => commit((current) => assignToBoard(current, ids, candidate.id, doc.nodes, doc.wires).sheet) }))
							}
						]
					: []),
				{ type: 'separator' },
				{ type: 'action', label: 'Not going on a board', run: () => commit((current) => setSkipped(removeFromBoards(current, ids), ids, true)) },
				...(first ? [{ type: 'action' as const, label: 'Show in schematic', run: () => onShowInSchematic(first.node.id) }] : [])
			]
		});
	};

	const ghost: PlacementGhost | null = trayDrag
		? { label: trayDrag.part.label, widthMm: trayDrag.part.widthMm, heightMm: trayDrag.part.heightMm, client: trayDrag.client }
		: placing?.queue[0]
			? { label: placing.queue[0].label, widthMm: placing.turned ? placing.queue[0].heightMm : placing.queue[0].widthMm, heightMm: placing.turned ? placing.queue[0].widthMm : placing.queue[0].heightMm }
			: null;

	const statusHint = placing?.queue[0]
		? placing.queue.length > 1
			? `Click a board to place ${placing.queue[0].label} · ${placing.queue.length - 1} to go · R turns it · Esc stops`
			: `Click a board to place ${placing.queue[0].label} · R turns it · Esc stops`
		: hint;

	const badItems = (owner: Board) => owner.items.filter((item) => (item.diagramNodeId && !nodeIds.has(item.diagramNodeId)) || fitProblem(itemBox(item), owner.shape, owner.dimensions)).length;
	const placedComponents = new Set(sheet.boards.flatMap((owner) => owner.items.map((item) => item.componentId)));
	const modelOf = (nodeId: string | undefined) => doc.nodes.find((node) => node.id === nodeId)?.modelId;

	const toolButton = (id: BoardTool, label: string, title: string) => (
		<Button key={id} variant={tool === id ? 'primary' : 'ghost'} aria-pressed={tool === id} title={title} className="h-8 px-2" onClick={() => setTool(id)}>
			{label}
		</Button>
	);

	return (
		<div className="flex min-h-0 flex-1" data-board-layout>
			{view.leftPanelHidden ? null : (
				<BoardTray
					tab={trayTab}
					onTab={setTrayTab}
					isDragOver={isOverTray}
					onHide={() => updateViewSettings({ leftPanelHidden: true })}
					place={{
						toPlace,
						elsewhere,
						skipped,
						orphanCount: orphans.length,
						placedCount,
						units,
						activeBoardName: board.name,
						armedKey: placing?.queue[0]?.key ?? null,
						onPlaceAll: placeAllOnActive,
						onDragStart: beginTrayDrag,
						onPartMenu: trayPartMenu,
						onRestore: (nodeId) => commit((current) => setSkipped(current, [nodeId], false)),
						onShowOrphans: () => setSelection({ itemIds: orphans, runIds: [] })
					}}
					boards={{
						sheet,
						units,
						zones,
						hiddenParts,
						badItems,
						onTogglePartsHidden: (boardId) =>
							setHiddenParts((current) => {
								const next = new Set(current);
								if (next.has(boardId)) next.delete(boardId);
								else next.add(boardId);
								return next;
							}),
						onActivate: (boardId) => {
							activate(boardId);
							setSelection(NO_SELECTION);
						},
						onNewBoard: newBoard,
						onDraw: () => setTool('draw'),
						onFromZone: (zoneId) => {
							const zone = doc.nodes.find((node) => node.id === zoneId);
							if (!zone) return;
							makeFromZone(zoneId);
						},
						onRename: (boardId, name) => commit((current) => renameBoard(current, boardId, name)),
						onBoardMenu: (owner, event) => setMenu({ x: event.clientX, y: event.clientY, entries: boardMenuEntries(owner) }),
						onSelectItem: (item) => setSelection({ itemIds: [item.id], runIds: [] })
					}}
					library={{
						palette,
						units,
						placedComponents,
						onDragStart: beginTrayDrag,
						onAddTrunking: (style) => addTrunking(style, 'horizontal')
					}}
				/>
			)}
			<main className="relative min-w-0 flex-1 overflow-hidden">
				<BoardCanvas
					sheet={sheet}
					camera={camera}
					onCamera={setCamera}
					tool={tool}
					selection={selection}
					onSelect={setSelection}
					editor={sheetEditor}
					wheelDevice={view.wheelDevice}
					ghost={ghost}
					nodeIds={nodeIds}
					editingBoardId={editingBoardId}
					activeCorner={activeCorner}
					onActiveCorner={setActiveCorner}
					onActivateBoard={activate}
					onPlaceAt={onPlaceAt}
					onDropToTray={returnToTray}
					onOverTray={setIsOverTray}
					onDropOffBoard={() => onNotice('Drop it onto a board. Parts live on boards — make one with B, or drop onto an existing board.')}
					onMovedToBoard={(name) => onNotice(`Moved to ${name}`)}
					onFinishPen={finishPen}
					onEditShape={editShape}
					onRename={focusRename}
					onContextMenu={openCanvasMenu}
					onNotice={onNotice}
					onHint={setHint}
					handleRef={canvasRef}
				/>
				<div role="toolbar" aria-label="Board tools" className="border-border bg-card absolute top-3 left-1/2 flex -translate-x-1/2 flex-wrap items-center gap-1 rounded-md border p-1 shadow">
					{view.leftPanelHidden ? (
						<Button variant="ghost" className="h-8 px-2" title="Show the tray" onClick={() => updateViewSettings({ leftPanelHidden: false })}>
							Parts
						</Button>
					) : null}
					{toolButton('pan', 'Pan', 'Pan (H)')}
					{toolButton('select', 'Select', 'Select an area (V)')}
					{toolButton('ruler', 'Ruler', 'Ruler — click two points (M)')}
					{toolButton('draw', 'Draw', 'Draw a board — click its corners (P)')}
					<span aria-hidden className="bg-border mx-1 h-5 w-px" />
					<Button className="h-8 px-2" title="New board (B)" onClick={newBoard}>
						Board
					</Button>
					<div className="relative">
						<Button className="h-8 px-2" aria-expanded={trunkingOpen} title={`Trunking, on ${board.name}`} onClick={() => setTrunkingOpen((open) => !open)}>
							Trunking
						</Button>
						{trunkingOpen ? (
							<div role="group" aria-label={`Trunking, on ${board.name}`} className="border-border bg-card absolute top-full left-0 z-20 mt-1 w-44 rounded-md border p-1 shadow-lg">
								{(
									[
										['slotted', 'horizontal', 'Slotted, across'],
										['slotted', 'vertical', 'Slotted, down'],
										['cable-slot', 'horizontal', 'Cable slot, across'],
										['cable-slot', 'vertical', 'Cable slot, down']
									] as const
								).map(([style, orientation, label]) => (
									<button key={label} type="button" className="hover:bg-muted block w-full rounded px-2 py-1 text-left text-sm" onClick={() => addTrunking(style, orientation)}>
										{label}
									</button>
								))}
							</div>
						) : null}
					</div>
					<Button className="h-8 px-2" title={`Lay out ${board.name} again from the schematic`} onClick={() => autoLayoutBoard(board.id)}>
						Auto layout
					</Button>
					<span aria-hidden className="bg-border mx-1 h-5 w-px" />
					<Button variant="ghost" className="h-8 w-8 px-0" aria-label="Zoom out" onClick={() => zoomBy(1 / ZOOM_STEP)}>
						−
					</Button>
					<button type="button" className="text-muted-foreground w-12 text-center text-xs" title="100 % is real size on a standard screen. Click for real size." aria-label="Real size (100 %)" onClick={() => zoomBy(PX_PER_MM / camera.scale)}>
						{zoomPercent(camera.scale)} %
					</button>
					<Button variant="ghost" className="h-8 w-8 px-0" aria-label="Zoom in" onClick={() => zoomBy(ZOOM_STEP)}>
						+
					</Button>
					<Button variant="ghost" className="h-8 px-2" title="Zoom to fit (Shift 1)" onClick={fitAll}>
						Fit
					</Button>
					<div className="relative">
						<Button variant="ghost" className="h-8 px-2" aria-expanded={optionsOpen} title="Units, snapping, names and guides" onClick={() => setOptionsOpen((open) => !open)}>
							View
						</Button>
						{optionsOpen ? (
							<div role="group" aria-label="View options" className="border-border bg-card absolute top-full right-0 z-20 mt-1 w-52 space-y-2 rounded-md border p-2 text-sm shadow-lg">
								<label className="flex items-center justify-between gap-2">
									Units
									<select aria-label="Units" className="border-border bg-card rounded border text-sm" value={units} onChange={(event) => commit((current) => ({ ...current, unitSystem: event.target.value as BoardSheet['unitSystem'] }))}>
										<option value="metric">Millimetres</option>
										<option value="imperial">Inches</option>
									</select>
								</label>
								<label className="flex items-center gap-2">
									<input type="checkbox" checked={sheet.snapping} onChange={(event) => commit((current) => ({ ...current, snapping: event.target.checked }))} />
									Snap to edges and grid
								</label>
								<label className="flex items-center gap-2">
									<input type="checkbox" checked={sheet.showLabels} onChange={(event) => commit((current) => ({ ...current, showLabels: event.target.checked }))} />
									Part names
								</label>
								<label className="flex items-center gap-2">
									<input type="checkbox" checked={!!board.showRows} onChange={(event) => commit((current) => updateBoard(current, board.id, (owner) => ({ ...owner, showRows: event.target.checked })))} />
									Row guides
								</label>
							</div>
						) : null}
					</div>
					<Button className="h-8 px-2" title="Export — a picture, or a real-size template" onClick={() => setDialog('export')}>
						Export
					</Button>
					<Button variant="ghost" className="h-8 w-8 px-0" aria-label="Keyboard shortcuts" title="Keyboard shortcuts" onClick={() => setDialog('shortcuts')}>
						?
					</Button>
					{view.rightPanelHidden ? (
						<Button variant="ghost" className="h-8 px-2" title="Show the inspector" onClick={() => updateViewSettings({ rightPanelHidden: false })}>
							Inspector
						</Button>
					) : null}
				</div>
				{statusHint ? (
					<p role="status" className="bg-foreground text-background absolute bottom-3 left-1/2 max-w-xl -translate-x-1/2 rounded-md px-3 py-1.5 text-xs shadow">
						{statusHint}
					</p>
				) : null}
			</main>
			{view.rightPanelHidden ? null : (
				<BoardInspector
					sheet={sheet}
					selectedItems={selectedItems}
					selectedRun={selectedRun}
					units={units}
					nodeIds={nodeIds}
					modelOf={modelOf}
					editingCornersOf={editingBoardId}
					activeCorner={activeCorner}
					onActiveCorner={setActiveCorner}
					actions={actions}
					onHide={() => updateViewSettings({ rightPanelHidden: true })}
				/>
			)}
			{menu ? <ContextMenu x={menu.x} y={menu.y} entries={menu.entries} context={menuContext} onClose={() => setMenu(null)} /> : null}
			{dialog === 'export' ? <BoardExportDialog sheet={sheet} diagramName={diagramName} onNotice={onNotice} onClose={() => setDialog(null)} /> : null}
			{dialog === 'shortcuts' ? <BoardShortcutsDialog onClose={() => setDialog(null)} /> : null}
		</div>
	);

	function makeFromZone(zoneId: string) {
		const zone = doc.nodes.find((node) => node.id === zoneId);
		if (!zone) return;
		apply((current) => {
			const base = currentSheet(current);
			const result = boardFromZoneOn(base, current, zoneId);
			return result ? save(current, result) : current;
		});
		const existed = sheet.boards.some((owner) => owner.fromZoneId === zoneId);
		onNotice(existed ? `${zone.label || 'Zone'} updated from its zone` : `${zone.label || 'Zone'} made from its zone`);
		setSelection(NO_SELECTION);
	}
}

function boardFromZoneOn(sheet: BoardSheet, doc: DiagramDoc, zoneId: string): BoardSheet | null {
	const zone = doc.nodes.find((node) => node.id === zoneId);
	if (!zone) return null;
	return boardFromZone(sheet, zone, doc.nodes, doc.wires)?.sheet ?? null;
}
