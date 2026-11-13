import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PaletteEntry } from '@/modules/catalog';
import { createNode, importDiagramFile, migrateDoc, parseDiagramFile, type DiagramDoc, type DiagramNode, type DiagramWire } from '@/modules/diagram';
import { filterLibrary } from './parts';
import { alignItems, assignNodes, distributeItems, readDocSheet, turnItem, withSheet } from './actions';
import { boardFromZone, layOutBoard, openSheet } from './autoLayout';
import { archCutout, boardPath, firstFreeSpot, fitProblem, insetCorners, measureGaps, outlineProblem, shapeCorners, snapBox, tidyOutline } from './geometry';
import { classifyParts, syncItems, type BoardPart } from './parts';
import { boardRows, createBoard, fitBoardToParts, placedNodes, placeOnBoard, readSheet, resizeDimensions, saveSheet, wrapBoard } from './sheet';
import type { Board, BoardItem } from './types';
import { formatLength, parseLength } from './units';
import reference from './layout-cases.json';

const palette = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../../public/data/palette.json'), 'utf8')) as PaletteEntry[];
const entries = new Map(palette.map((entry) => [entry.id, entry]));

interface NodeSpec {
	id: string;
	componentId: string;
	x?: number;
	y?: number;
	width?: number;
	height?: number;
	modelId?: string;
	label?: string;
}

function nodeFrom(spec: NodeSpec): DiagramNode {
	const entry = entries.get(spec.componentId);
	if (!entry) throw new Error(`Not in the palette: ${spec.componentId}`);
	const { modelId: _modelId, ...node } = createNode(entry, { x: 0, y: 0 });
	return {
		...node,
		id: spec.id,
		x: spec.x ?? 0,
		y: spec.y ?? 0,
		width: spec.width ?? entry.width,
		height: spec.height ?? entry.height,
		label: spec.label ?? entry.label,
		...(spec.modelId ? { modelId: spec.modelId } : {})
	};
}

const stripIds = (board: Board) => ({
	dimensions: board.dimensions,
	gridInfo: board.gridInfo,
	items: board.items.map(({ id: _id, ...item }) => item),
	trunkingRuns: board.trunkingRuns.map(({ id: _id, ...run }) => run)
});

const systems = reference.systems as unknown as Record<
	string,
	{ nodes: NodeSpec[]; wires: DiagramWire[]; parts: unknown[][]; plain: unknown; arch: unknown; locked: unknown; keepSize: unknown; outline: unknown }
>;

describe('classifying parts', () => {
	it('sizes and places every catalogue part', () => {
		const nodes = palette.filter((entry) => !['rect', 'circle', 'triangle', 'line', 'text', 'image', 'area'].includes(entry.type)).map((entry) => nodeFrom({ id: `n-${entry.id}`, componentId: entry.id }));
		const ours = classifyParts(nodes, []).map((part) => [part.componentId, part.category, part.widthMm, part.heightMm, part.kind, part.reason ?? null, part.genericSize]);
		expect(ours).toEqual(reference.classify);
	});
});

describe.each(Object.entries(systems))('auto layout, %s', (_name, system) => {
	const nodes = system.nodes.map(nodeFrom);
	const plain = createBoard({ name: 'Main board' });
	let parts: BoardPart[] = [];
	let onBoard: BoardPart[] = [];
	beforeAll(() => {
		parts = classifyParts(nodes, system.wires);
		onBoard = parts.filter((part) => part.kind === 'board');
	});

	it('classifies the system', () => {
		expect(parts.map((part) => [part.node.id, part.category, part.widthMm, part.heightMm, part.kind, part.reason ?? null, part.genericSize])).toEqual(system.parts);
	});
	it('lays out a plain board', () => {
		expect(stripIds(layOutBoard(plain, onBoard, nodes, system.wires))).toEqual(system.plain);
	});
	it('lays out a wheel-arch board', () => {
		const board = { ...plain, shape: 'wheel-arch-left' as const, dimensions: { widthMm: 1200, heightMm: 700 } };
		expect(stripIds(layOutBoard(board, onBoard, nodes, system.wires))).toEqual(system.arch);
	});
	it('lays out a board of fixed size, however it got fixed', () => {
		const board = { ...plain, sizeLocked: true, dimensions: { widthMm: 800, heightMm: 500 } };
		expect(stripIds(layOutBoard(board, onBoard, nodes, system.wires))).toEqual(system.locked);
		expect(stripIds(layOutBoard(board, onBoard, nodes, system.wires, { keepSize: true }))).toEqual(system.keepSize);
	});
	it('lays out a drawn outline', () => {
		const board = {
			...plain,
			shape: 'custom' as const,
			dimensions: { widthMm: 1000, heightMm: 800, outline: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }, { x: 400, y: 800 }, { x: 0, y: 300 }] }
		};
		expect(stripIds(layOutBoard(board, onBoard, nodes, system.wires))).toEqual(system.outline);
	});
});

describe('opening a sheet', () => {
	it.each(reference.hydrate)('lays out a fresh diagram: $system', (expected) => {
		const system = systems[expected.system];
		if (!system) throw new Error('no system');
		const sheet = openSheet(null, system.nodes.map(nodeFrom), system.wires, { unitSystem: 'metric' });
		expect(sheet.boards.map(stripIds)).toEqual(expected.boards);
		expect(sheet.hasAutoLayouted).toBe(expected.hasAutoLayouted);
		expect(sheet.camera).toEqual(expected.camera);
	});
	it('leaves an empty diagram with one empty board, ready to lay out later', () => {
		const sheet = openSheet(null, [], []);
		expect(sheet.boards).toHaveLength(1);
		expect(sheet.hasAutoLayouted).toBe(false);
	});
	it('reads old and damaged files', () => {
		for (const { input, sheet } of reference.normalise) {
			const ours = readSheet(input, { unitSystem: 'metric' });
			const generated = input ? ours : { ...ours, activeBoardId: 'generated', boards: ours.boards.map((board) => ({ ...board, id: 'generated' })) };
			expect(generated).toEqual(sheet);
		}
	});
	it('saves in the expected form', () => {
		const input = reference.normalise[2]?.input;
		expect(saveSheet(readSheet(input))).toEqual(reference.saved);
	});
	it('comes back the same after saving', () => {
		const sheet = openSheet(null, (systems['van'] as { nodes: NodeSpec[] }).nodes.map(nodeFrom), (systems['van'] as { wires: DiagramWire[] }).wires);
		expect(readSheet(JSON.parse(JSON.stringify(saveSheet(sheet))))).toEqual({ ...sheet, cameraSaved: false });
	});
});

describe('board shapes', () => {
	it.each(reference.shapes)('draws and fits: $shape', (expected) => {
		const shape = expected.shape as Board['shape'];
		const dimensions = expected.dimensions as Board['dimensions'];
		expect(boardPath(shape, dimensions)).toBe(expected.path);
		expect(archCutout(shape, dimensions)).toEqual(expected.arch);
		expect(shapeCorners(shape, dimensions)).toEqual(expected.corners);
		expect(insetCorners(shapeCorners(shape, dimensions))).toEqual(expected.inset);
		expect(fitProblem({ x: 40, y: dimensions.heightMm - 110, w: 100, h: 100 }, shape, dimensions)).toBe(expected.fits);
		expect(fitProblem({ x: dimensions.widthMm / 2 - 20, y: 20, w: 40, h: 40 }, shape, dimensions)).toBe(expected.fitsMiddle);
		expect(fitProblem({ x: -5, y: 10, w: 40, h: 40 }, shape, dimensions)).toBe(expected.off);
	});
	it('finds the same free spots', () => {
		for (const { shape, dimensions, w, h, placed, options, spot } of reference.freeSpots) {
			expect(firstFreeSpot(w, h, placed, shape as Board['shape'], dimensions as Board['dimensions'], options ?? {})).toEqual(spot);
		}
	});
	it('checks and tidies drawn outlines the same way', () => {
		for (const outline of reference.outlines) {
			if (outline.problem) expect(outlineProblem(outline.problem)).toBe(outline.result);
			if (outline.tidy) expect(tidyOutline(outline.tidy)).toEqual(outline.result);
		}
	});
	it('stretches an outline with its board', () => {
		for (const { dimensions, w, h, result } of reference.resize) expect(resizeDimensions(dimensions, w, h)).toEqual(result);
	});
});

describe('snapping and measuring', () => {
	it('snaps and measures as expected', () => {
		for (const snap of reference.snaps) {
			if ('gapsOf' in snap && snap.gapsOf) expect(measureGaps(snap.gapsOf, snap.others, snap.frame)).toEqual(snap.result);
			else if (snap.box) expect(snapBox(snap.box, snap.others, snap.tolerance as number, snap.grid as number)).toEqual(snap.result);
		}
	});
});

describe('boards', () => {
	it('shows the same row guides', () => {
		for (const { heightMm, trunkingRuns, rows } of reference.rows) {
			const board = createBoard({ name: 'B', dimensions: { widthMm: 800, heightMm }, trunkingRuns: trunkingRuns as Board['trunkingRuns'] });
			expect(boardRows(board)).toEqual(rows);
		}
	});
	it('wraps and fits to parts the same way', () => {
		for (const { shape, extra, wrap, fit } of reference.wraps) {
			const items = [
				{ id: 'a', componentId: 'x', label: 'a', xMm: 80, yMm: 60, widthMm: 200, heightMm: 100 },
				{ id: 'b', componentId: 'y', label: 'b', xMm: 400, yMm: 300, widthMm: 123, heightMm: 77 }
			];
			const board = createBoard({ name: 'B', shape: shape as Board['shape'], items, dimensions: { widthMm: 1200, heightMm: 900, ...extra } });
			expect(stripIds(wrapBoard(board))).toEqual(wrap);
			const fitted = fitBoardToParts(board);
			expect({ ...stripIds(fitted), x: fitted.x, y: fitted.y }).toEqual(fit);
		}
	});
	it('places parts the same way, growing a board unless its size is fixed', () => {
		const start = createBoard({
			name: 'B',
			items: [{ id: 'a', componentId: 'x', label: 'a', xMm: 80, yMm: 60, widthMm: 200, heightMm: 100 }],
			dimensions: { widthMm: 400, heightMm: 300 }
		});
		const extra = [
			{ id: 'p', componentId: 'p', label: 'p', xMm: 0, yMm: 0, widthMm: 100, heightMm: 60 },
			{ id: 'q', componentId: 'q', label: 'q', xMm: 0, yMm: 0, widthMm: 300, heightMm: 200 }
		];
		const place = reference.place as { grows: unknown; locked: unknown };
		expect(stripIds(placeOnBoard(start, extra))).toEqual(place.grows);
		expect(stripIds(placeOnBoard({ ...start, sizeLocked: true }, extra))).toEqual(place.locked);
	});
	it('follows the schematic when a model changes, unless the size was typed', () => {
		const [{ nodes, items, result }] = reference.sync as unknown as [{ nodes: NodeSpec[]; items: Board['items']; result: unknown }];
		const byId = new Map(nodes.map((spec) => [spec.id, nodeFrom(spec)]));
		expect(syncItems(items, byId)).toEqual(result);
	});
});

describe('in the document', () => {
	const van = () => systems['van'] as { nodes: NodeSpec[]; wires: DiagramWire[] };
	const docWithBoards = (): DiagramDoc => {
		const nodes = van().nodes.map(nodeFrom);
		return withSheet({ version: 1, nodes, wires: [] }, readDocSheet({ version: 1, nodes, wires: [] }, 'metric'));
	};
	it('leaves old diagrams with no boards as they were', () => {
		const old: DiagramDoc = { version: 1, nodes: [], wires: [] };
		expect('boardLayout' in migrateDoc(old)).toBe(false);
	});
	it('drops the null an older file holds for a diagram with no boards', () => {
		expect('boardLayout' in migrateDoc({ version: 1, nodes: [], wires: [], boardLayout: null })).toBe(false);
	});
	it('keeps the layout through migration and through its JSON file', () => {
		const doc = docWithBoards();
		expect(migrateDoc(doc).boardLayout).toEqual(doc.boardLayout);
		const { doc: read } = parseDiagramFile(JSON.stringify({ name: 'x', doc }));
		expect(read.boardLayout).toEqual(JSON.parse(JSON.stringify(doc.boardLayout)));
	});
	it('comes across with an older file, node ids and all', async () => {
		const doc = docWithBoards();
		const placed = readSheet(doc.boardLayout).boards[0]?.items[0];
		const saved = JSON.parse(JSON.stringify(doc.boardLayout)) as { boards: Board[] };
		const file = {
			version: 3,
			projectName: 'Older file',
			wires: [],
			boardLayout: saved,
			nodes: van().nodes.slice(0, 2).map((spec) => ({ id: spec.id, type: entries.get(spec.componentId)?.type, x: 0, y: 0, ports: [], data: { componentId: spec.componentId, label: 'x' } }))
		};
		const source = { loadPalette: () => Promise.resolve(palette), loadLibrary: () => Promise.reject(new Error('none')) };
		const { doc: imported } = await importDiagramFile(JSON.stringify(file), source);
		expect(readSheet(imported.boardLayout).boards[0]?.items[0]?.diagramNodeId).toBe(placed?.diagramNodeId);
	});
	it('reads the same sheet back from the same save', () => {
		const doc = docWithBoards();
		expect(readDocSheet(doc, 'metric')).toBe(readDocSheet(doc, 'metric'));
	});
	it('assigns a part from the schematic, and says when it isn\'t going on a board', () => {
		const doc = docWithBoards();
		const moved = assignNodes(doc, ['shunt'], 'new', 'metric');
		const sheet = readDocSheet(moved.doc, 'metric');
		expect(sheet.boards).toHaveLength(2);
		expect(sheet.boards[1]?.items.map((item) => item.diagramNodeId)).toEqual(['shunt']);
		expect(sheet.boards[0]?.items.some((item) => item.diagramNodeId === 'shunt')).toBe(false);
		expect(moved.message).toContain('moved to a new board, Board 2');
		const skipped = assignNodes(moved.doc, ['shunt'], null, 'metric');
		const after = readDocSheet(skipped.doc, 'metric');
		expect(after.skippedNodeIds).toContain('shunt');
		expect(placedNodes(after).has('shunt')).toBe(false);
	});
});

describe('arranging parts', () => {
	const item = (id: string, xMm: number, yMm: number, widthMm = 50, heightMm = 20): BoardItem => ({ id, componentId: 'x', label: id, xMm, yMm, widthMm, heightMm });
	it('turns a part about its centre', () => {
		const turned = turnItem(item('a', 100, 100, 60, 20));
		expect(turned).toMatchObject({ rotation: 90, widthMm: 20, heightMm: 60, xMm: 120, yMm: 80 });
		expect(turnItem(turned, false)).toMatchObject({ rotation: 0, widthMm: 60, heightMm: 20, xMm: 100, yMm: 100 });
	});
	it('aligns to a frame on each edge', () => {
		const frame = { x: 0, y: 0, w: 200, h: 100 };
		const [a] = alignItems([item('a', 30, 30)], 'right', frame);
		expect(a?.xMm).toBe(150);
		expect(alignItems([item('a', 30, 30)], 'bottom', frame)[0]?.yMm).toBe(80);
		expect(alignItems([item('a', 30, 30)], 'centre', frame)[0]?.xMm).toBe(75);
		expect(alignItems([item('a', 30, 30)], 'middle', frame)[0]?.yMm).toBe(40);
	});
	it('spaces parts evenly, leaving the outer two where they are', () => {
		const spaced = distributeItems([item('a', 0, 0, 10), item('b', 15, 0, 20), item('c', 100, 0, 10)], 'x');
		expect(spaced.map((part) => part.xMm)).toEqual([0, 45, 100]);
		expect(distributeItems([item('a', 0, 0), item('b', 5, 0)], 'x')[1]?.xMm).toBe(5);
	});
	it('formats and reads lengths in the unit being worked in', () => {
		expect(formatLength(25.4, 'imperial')).toBe('1″');
		expect(formatLength(31.75, 'imperial')).toBe('1 1/4″');
		expect(formatLength(123.44, 'metric')).toBe('123.4 mm');
		expect(parseLength('2', 'imperial')).toBeCloseTo(50.8);
		expect(parseLength('abc', 'metric')).toBeNull();
	});
});

describe('board from a zone', () => {
	const [expected] = reference.zones as unknown as [{ inZone: string[]; made: Summary; updated: Summary; again: Summary }];
	interface Summary {
		count: number;
		existed: boolean;
		boards: { name: string; fromZoneId: string | null; x: number; y: number; items: unknown[]; trunkingRuns: unknown[]; dimensions: unknown; gridInfo: unknown }[];
	}
	const summary = (result: NonNullable<ReturnType<typeof boardFromZone>>) => ({
		count: result.count,
		existed: result.existed,
		boards: result.sheet.boards.map((board) => ({ name: board.name, fromZoneId: board.fromZoneId ?? null, x: board.x, y: board.y, ...stripIds(board) }))
	});
	it('makes it, and updates it', () => {
		const van = systems['van'] as { nodes: NodeSpec[]; wires: DiagramWire[] };
		const inZone = new Set(expected.inZone);
		const nodes = van.nodes.map((spec) => {
			const node = nodeFrom(spec);
			if (spec.id === 'zone') return { ...node, x: 0, y: 0, width: 2000, height: 2000, label: 'Under seat' };
			const at = inZone.has(spec.id) ? 100 : 5000;
			return { ...node, x: at, y: at };
		});
		const zone = nodes.find((node) => node.id === 'zone') as DiagramNode;
		const made = boardFromZone(readSheet(null), zone, nodes, van.wires);
		if (!made) throw new Error('no board');
		expect(summary(made)).toEqual(expected.made);
		const moved = nodes.map((node) => (node.id === 'midi' ? { ...node, x: 200, y: 200 } : node));
		const updated = boardFromZone(made.sheet, zone, moved, van.wires);
		if (!updated) throw new Error('no update');
		expect(summary(updated)).toEqual(expected.updated);
		const again = boardFromZone(updated.sheet, zone, moved, van.wires);
		if (!again) throw new Error('no second update');
		expect(summary(again)).toEqual(expected.again);
	});
	it('offers nothing for anything but a zone', () => {
		const node = nodeFrom({ id: 'a', componentId: 'busbar' });
		expect(boardFromZone(readSheet(null), node, [node], [])).toBeNull();
	});
});

describe('the Library tab', () => {
	const entry = (id: string, brand = 'generic') => ({ entry: { id, label: id, brand } as PaletteEntry });
	const meta = { van: { families: ['campervan'] }, boat: { families: ['marine'] }, any: { families: [] } } as unknown as Parameters<typeof filterLibrary>[1]['meta'];
	const entries = [entry('van'), entry('boat', 'victron'), entry('any'), entry('unknown')];

	it('filters by build type and counts what that alone hid', () => {
		const { shown, hiddenByBuild } = filterLibrary(entries, { query: '', brand: '', family: 'marine', meta });
		expect(shown.map((item) => item.entry.id)).toEqual(['boat', 'any', 'unknown']);
		expect(hiddenByBuild).toBe(1);
	});

	it('does not count what search or brand hid', () => {
		expect(filterLibrary(entries, { query: 'boat', brand: '', family: 'campervan', meta })).toEqual({ shown: [], hiddenByBuild: 1 });
		expect(filterLibrary(entries, { query: 'van', brand: 'victron', family: 'marine', meta }).hiddenByBuild).toBe(0);
	});

	it('keeps everything with no build chosen, or before the details load', () => {
		expect(filterLibrary(entries, { query: '', brand: '', family: null, meta }).shown).toHaveLength(4);
		expect(filterLibrary(entries, { query: '', brand: '', family: 'marine', meta: null }).shown).toHaveLength(4);
	});
});
