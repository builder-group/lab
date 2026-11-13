import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ModelProperty, PaletteEntry } from '@/modules/catalog';
import { portAnchor } from '@/modules/engine';
import { buildDiagramScene } from '@/modules/exports/drawing';
import { LAYERS } from '@/modules/exports/scene';
import { isBackgroundNode } from './arrange';
import { BOARD_COMPONENT_ID, boardArtwork, setBoardDevices, type BoardDevice } from './board';
import bareParts from './board-parts.json';
import { addOpenBoardModule, barsAreWired, openBoardDevices, placeOpenBoard, putCoverOn, railModuleInfo, setBoardBars, takeCoverOff, updateOpenBoardDevice } from './boardCover';
import { hasCover } from '@/modules/editor/sections/CoverSection';
import { migrateDoc } from './storage';
import openBoardFixture from './open-board-cases.json';
import { createNode, EMPTY_DOC, type DiagramDoc, type DiagramNode, type DiagramWire } from '.';
import { PANEL_ID, panelTerminals, syncPanelTerminals } from './panel';
import fixture from './board-cover-cases.json';

const fixtureNames = (item: (typeof openBoardFixture.cases)[number], index: number): string => (item.names as string[])[index] as string;
const palette = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../../public/data/palette.json'), 'utf8')) as PaletteEntry[];

interface WireSpec {
	supply?: string;
	way?: number;
	type?: string;
	load: number;
}
interface StepSpec {
	addModule?: string;
	wireModule?: string;
	slot?: number;
	type?: string;
	load?: number;
}
type Case = (typeof fixture.cases)[number];
const specOf = (item: Case) => item.spec as unknown as { name: string; devices: BoardDevice[]; listOnly?: boolean; loads: number; wires: WireSpec[]; steps?: StepSpec[] };

const part = (id: string, x: number, y: number, nodeId: string): DiagramNode => {
	const entry = palette.find((candidate) => candidate.id === id);
	if (!entry) throw new Error(`No ${id}`);
	return { ...createNode(entry, { x, y }), id: nodeId, x, y };
};

let wireCount = 0;
const wireBetween = (sourceNodeId: string, sourcePortId: string, targetNodeId: string, targetPortId: string): DiagramWire => ({ id: `w${wireCount++}`, sourceNodeId, sourcePortId, targetNodeId, targetPortId, midpoints: [], routingMode: 'auto' });

function build(item: Case): { doc: DiagramDoc; loads: DiagramNode[] } {
	const spec = specOf(item);
	const loads = Array.from({ length: spec.loads }, (_, index) => part(fixture.loadId, 900, index * 300, `load-${index}`));
	const first = part(BOARD_COMPONENT_ID, fixture.board.x, fixture.board.y, 'board');
	const start = { ...first, width: 300, height: 400, data: { ...first.data, consumerUnitDevices: [] } };
	let doc: DiagramDoc = { ...EMPTY_DOC, nodes: [start, ...loads], wires: [] };
	if (spec.listOnly) doc = { ...doc, nodes: [{ ...start, data: { ...start.data, consumerUnitDevices: spec.devices } }, ...loads] };
	else doc = setBoardDevices(doc, 'board', spec.devices);
	const board = doc.nodes[0] as DiagramNode;
	const wires = spec.wires.map((wire) => {
		const load = loads[wire.load] as DiagramNode;
		const loadPort = load.ports.find((port) => port.type === (wire.type ?? wire.supply));
		const boardPort = wire.supply ? board.ports.find((port) => port.role === 'in' && port.type === wire.supply) : board.ports.find((port) => port.role === 'out' && port.ordinal === wire.way && port.type === wire.type);
		if (!boardPort || !loadPort) throw new Error(`No port for ${JSON.stringify(wire)}`);
		return wireBetween(board.id, boardPort.id, load.id, loadPort.id);
	});
	return { doc: { ...doc, wires }, loads };
}

function applyStep(step: StepSpec, doc: DiagramDoc, loads: DiagramNode[]): DiagramDoc {
	const panel = doc.nodes.find((node) => node.id === 'board') as DiagramNode;
	if (step.addModule) {
		const module = part(step.addModule, panel.x + 30 + (step.slot as number) * 40, 0, `added-${step.slot as number}`);
		const bare = (bareParts as Record<string, { properties: ModelProperty[] }>)[step.addModule];
		return { ...doc, nodes: [...doc.nodes, { ...module, y: panel.y + 180 - module.height / 2, ...(bare ? { modelProperties: bare.properties } : {}), data: { ...module.data, attachedToId: 'board' } }] };
	}
	const module = doc.nodes.find((node) => node.componentId === step.wireModule && node.data['attachedToId'] === 'board') as DiagramNode;
	const load = loads[step.load as number] as DiagramNode;
	const out = module.ports.find((port) => port.role === 'out' && port.type === step.type) as { id: string };
	const into = load.ports.find((port) => port.type === step.type) as { id: string };
	return { ...doc, wires: [...doc.wires, wireBetween(module.id, out.id, load.id, into.id)] };
}

const boardParts = <T extends { componentId: string }>(nodes: T[]): T[] => nodes.filter((node) => node.componentId !== fixture.loadId);

function shapeOf(doc: DiagramDoc) {
	const index = new Map(doc.nodes.map((node, at) => [node.id, at]));
	const name = (nodeId: string) => (doc.nodes[index.get(nodeId) as number] as DiagramNode).componentId;
	return {
		nodes: boardParts(doc.nodes).map((node) => ({
			componentId: node.componentId,
			label: node.label,
			x: node.x,
			y: node.y,
			width: node.width,
			height: node.height,
			combPhase: node.data['combPhase'] ?? null,
			circuitLabel: node.data['circuitLabel'] ?? null,
			values: Object.fromEntries((node.modelProperties ?? []).map((property) => [property.id, property.value])),
			ports: node.ports.map((port) => {
				const { point } = portAnchor(node, port);
				return { type: port.type, side: port.side, role: port.role ?? null, ordinal: port.ordinal ?? null, marking: port.marking ?? null, x: point.x - node.x, y: point.y - node.y };
			})
		})),
		wires: doc.wires
			.map((wire) => {
				const end = (nodeId: string, portId: string) => {
					const node = doc.nodes[index.get(nodeId) as number] as DiagramNode;
					const at = node.ports.findIndex((port) => port.id === portId);
					return `${name(nodeId)}#${index.get(nodeId) as number}:${node.ports[at]?.type ?? '?'}:${at}`;
				};
				return `${end(wire.sourceNodeId, wire.sourcePortId)} > ${end(wire.targetNodeId, wire.targetPortId)}${wire.connectionType === 'direct' ? ' direct' : ''}`;
			})
			.sort()
	};
}

interface ExpectedNode {
	componentId: string;
	label: string;
	x: number;
	y: number;
	width: number | null;
	height: number | null;
	combPhase: number | null;
	circuitLabel: string | null;
	values: Record<string, string>;
	ports: { type: string; side: string; role?: string; ordinal?: number; marking?: string; x: number; y: number }[];
}
interface ExpectedScene {
	nodes: ExpectedNode[];
	wires: { from: { node: number; port: number; type: string }; to: { node: number; port: number; type: string }; direct: boolean }[];
}

function shapeOfExpected(scene: ExpectedScene) {
	const end = (at: { node: number; port: number; type: string }) => `${(scene.nodes[at.node] as ExpectedNode).componentId}#${at.node}:${at.type ?? '?'}:${at.port}`;
	return {
		nodes: boardParts(scene.nodes).map((node) => ({
			componentId: node.componentId,
			label: node.label,
			x: node.x,
			y: node.y,
			width: node.width,
			height: node.height,
			combPhase: node.combPhase,
			circuitLabel: node.circuitLabel,
			values: node.values,
			ports: node.ports.map((port) => ({ type: port.type, side: port.side, role: port.role ?? null, ordinal: port.ordinal ?? null, marking: port.marking ?? null, x: port.x, y: port.y }))
		})),
		wires: scene.wires.map((wire) => `${end(wire.from)} > ${end(wire.to)}${wire.direct ? ' direct' : ''}`).sort()
	};
}

const reorder = (doc: DiagramDoc, like: ExpectedScene): DiagramDoc => ({ ...doc, nodes: like.nodes.map((node, index) => (node.componentId === fixture.loadId ? (doc.nodes.filter((candidate) => candidate.componentId === fixture.loadId)[like.nodes.slice(0, index).filter((other) => other.componentId === fixture.loadId).length] as DiagramNode) : (boardParts(doc.nodes)[boardParts(like.nodes).indexOf(node)] as DiagramNode))) });

describe('taking the cover off', () => {
	it.each(fixture.cases.map((item) => [item.spec.name, item] as const))('%s', (_name, item) => {
		const { doc } = build(item);
		const off = takeCoverOff(doc, 'board', palette);
		if (!off) throw new Error('No result');
		const expected = item.off as unknown as ExpectedScene;
		expect(boardParts(off.doc.nodes).map((node) => node.componentId)).toEqual(boardParts(expected.nodes).map((node) => node.componentId));
		expect(shapeOf(reorder(off.doc, expected))).toEqual(shapeOfExpected(expected));
		expect(off.addedBreakers).toBe(item.off.addedBreakers);
		expect(off.unratedBreakers).toBe(item.off.unratedBreakers);
		expect(off.fittedMainSwitch ?? null).toBe(item.off.fittedMainSwitch);
	});
});

describe('putting the cover on', () => {
	it.each(fixture.cases.map((item) => [item.spec.name, item] as const))('%s', (_name, item) => {
		const { doc, loads } = build(item);
		let opened = (takeCoverOff(doc, 'board', palette) as { doc: DiagramDoc }).doc;
		for (const step of specOf(item).steps ?? []) opened = applyStep(step, opened, loads);
		const on = putCoverOn(opened, 'board', palette);
		if (!on) throw new Error('No result');
		const expected = item.on as unknown as ExpectedScene & { refused?: string; droppedModules: number };
		expect(on.dropped).toBe(expected.droppedModules);
		if (expected.refused) {
			expect(on.refused).toBe(expected.refused);
			expect(on.doc).toBe(opened);
			return;
		}
		expect(on.refused).toBeUndefined();
		const block = on.doc.nodes.find((node) => node.id === 'board') as DiagramNode;
		const expectedBlock = expected.nodes.find((node) => node.componentId === BOARD_COMPONENT_ID) as ExpectedNode & { devices: Partial<BoardDevice>[] };
		expect(block.componentId).toBe(BOARD_COMPONENT_ID);
		expect(block.data['consumerUnitDevices']).toEqual(expectedBlock.devices.map((device) => expect.objectContaining(device)));
		expect(shapeOf(reorder(on.doc, expected))).toEqual(shapeOfExpected(expected));
	});
});

describe('a board with its cover off', () => {
	it('is placed centred on the point asked for, wired inside', () => {
		const devices = (fixture.cases[2] as Case).spec.devices as BoardDevice[];
		const placed = placeOpenBoard(EMPTY_DOC, devices, { x: 1000, y: 800 }, palette);
		if (!placed) throw new Error('No result');
		const panel = placed.doc.nodes.find((node) => node.id === placed.boardId) as DiagramNode;
		expect(panel.componentId).toBe(PANEL_ID);
		expect(panel.x + panel.width / 2).toBe(1000);
		expect(panel.y + panel.height / 2).toBe(800);
		expect(placed.doc.nodes.filter((node) => node.data['attachedToId'] === panel.id)).toHaveLength(7);
		expect(placed.doc.wires.length).toBeGreaterThan(0);
	});

	it('keeps bar terminals on the bars when resized, and any with a wire on them', () => {
		const ports = panelTerminals(300, 400);
		const node = { ...part(PANEL_ID, 0, 0, 'p'), ports };
		const wide = syncPanelTerminals({ ...node, width: 500 }, [wireBetween('p', (ports[0] as { id: string }).id, 'x', 'y')]);
		expect(wide.ports.length).toBeGreaterThan(ports.length);
		expect(wide.ports.some((port) => port.id === (ports[0] as { id: string }).id)).toBe(true);
		expect(wide.ports.every((port) => port.local?.y === 380)).toBe(true);
		expect(syncPanelTerminals(node, [])).toBe(node);
	});

	it('draws from its size, so a wider board has more slots', () => {
		const slotsAt = (width: number) => boardArtwork({ componentId: PANEL_ID, width, height: 400, data: {} }).filter((item) => item.kind === 'rect' && item.width === 6 && item.height === 18).length;
		expect(slotsAt(300)).toBe(6);
		expect(slotsAt(380)).toBe(8);
	});

	it('runs its wiring in front of the board and behind the modules, on canvas and in exports', async () => {
		const devices = (fixture.cases[2] as Case).spec.devices as BoardDevice[];
		const placed = placeOpenBoard(EMPTY_DOC, devices, { x: 500, y: 500 }, palette);
		if (!placed) throw new Error('No result');
		const panel = placed.doc.nodes.find((node) => node.id === placed.boardId) as DiagramNode;
		expect(isBackgroundNode(panel)).toBe(true);
		expect(isBackgroundNode(placed.doc.nodes.find((node) => node.componentId === 'rcd') as DiagramNode)).toBe(false);
		const { items } = await buildDiagramScene(placed.doc, { loadArtwork: () => Promise.resolve('<svg xmlns="http://www.w3.org/2000/svg"/>') });
		const firstWire = items.findIndex((item) => item.layer.startsWith('WF-WIRE'));
		const lastWire = items.map((item) => item.layer.startsWith('WF-WIRE')).lastIndexOf(true);
		const art = items.flatMap((item, index) => (item.layer === LAYERS.componentArt ? [{ index, isImage: item.kind === 'image' }] : []));
		expect(art.filter((item) => !item.isImage).some((item) => item.index < firstWire)).toBe(true);
		expect(art.filter((item) => item.isImage).every((item) => item.index > lastWire)).toBe(true);
	});

	it('draws a comb with one pin a way', () => {
		const pins = (width: number) => boardArtwork({ componentId: 'din-comb-2p', width, height: 30, data: {} }).filter((item) => item.kind === 'rect' && item.width === 8).length;
		expect(pins(80)).toBe(2);
		expect(pins(200)).toBe(5);
	});
});

describe('an open board', () => {
	const openCase = (name: string): { doc: DiagramDoc; panel: DiagramNode } => {
		const item = fixture.cases.find((candidate) => (candidate.spec as { name: string }).name === name) as Case;
		const start = build(item);
		const off = takeCoverOff(start.doc, 'board', palette);
		if (!off) throw new Error('Cover would not come off');
		return { doc: off.doc, panel: off.doc.nodes.find((node) => node.id === 'board') as DiagramNode };
	};
	const withoutId = <T extends { id: string }>({ id: _id, ...rest }: T) => rest;

	describe.each(openBoardFixture.cases.map((item) => [item.name, item] as const))('%s', (name, item) => {
		it('lists the same devices', () => {
			const { doc, panel } = openCase(name);
			const ours = openBoardDevices(panel, doc);
			expect(ours.map(({ device }) => withoutId(device))).toEqual(item.devices.map(({ device }) => device));
			expect(ours.map(({ module }) => module.componentId)).toEqual(item.devices.map(({ module }) => (fixtureNames(item, module))));
			expect(barsAreWired(panel, doc.wires)).toBe(item.wiredBars);
		});

		it('moves the bars the same', () => {
			const { doc } = openCase(name);
			for (const position of ['top', 'none', 'bottom'] as const) {
				const theirs = item.bars[position];
				const next = setBoardBars(doc, 'board', position);
				if (!theirs) {
					expect(next).toBeNull();
					continue;
				}
				const moved = next?.nodes.find((node) => node.id === 'board') as DiagramNode;
				expect(moved.height).toBe(theirs.height);
				expect(moved.data['barPosition'] ?? null).toBe(theirs.barPosition);
				expect(next?.nodes.filter((node) => node.data['attachedToId'] === 'board').map((node) => node.y - moved.y)).toEqual(theirs.moduleYs);
				expect(moved.ports.filter((port) => port.local && (port.type === 'N' || port.type === 'PE')).map((port) => ({ type: port.type, side: port.side, x: port.local?.x, y: port.local?.y }))).toEqual(theirs.bars);
			}
		});

		it('adds a module in the same place', () => {
			const { doc } = openCase(name);
			for (const type of ['mcb', 'rcd', 'isolator'] as const) {
				const theirs = item.add[type];
				const next = addOpenBoardModule(doc, 'board', type, palette) as DiagramDoc;
				const moved = next.nodes.find((node) => node.id === 'board') as DiagramNode;
				const added = next.nodes[next.nodes.length - 1] as DiagramNode;
				expect({ componentId: added.componentId, x: added.x - moved.x, y: added.y - moved.y, boardWidth: moved.width, attached: added.data['attachedToId'] === 'board' }).toEqual(theirs);
			}
		});

		it('reads its modules the same', () => {
			const { doc, panel } = openCase(name);
			const onRail = doc.nodes.filter((node) => node.data['attachedToId'] === 'board');
			expect(onRail.map((module) => {
				const info = railModuleInfo(module, panel, doc);
				return info && { way: info.way, feeds: info.feeds, rating: info.rating, circuit: info.circuit };
			})).toEqual(item.din.map((entry) => entry.info));
		});
	});

	it('edits a module from the list', () => {
		const { doc, panel } = openCase('typical board');
		const first = openBoardDevices(panel, doc).find(({ device }) => device.type === 'mcb')?.module as DiagramNode;
		const next = updateOpenBoardDevice(doc, first.id, { ratedCurrent: '32 A', label: 'Oven' });
		const after = openBoardDevices(next.nodes.find((node) => node.id === 'board') as DiagramNode, next).find(({ module }) => module.id === first.id);
		expect(after?.device.ratedCurrent).toBe('32 A');
		expect(after?.device.label).toBe('Oven');
	});
});

describe('boards opened before they became a distribution panel', () => {
	it('become an open board that takes its cover back, and a plain enclosure stays as it is', () => {
		const item = fixture.cases.find((candidate) => (candidate.spec as { name: string }).name === 'typical board') as Case;
		const off = takeCoverOff(build(item).doc, 'board', palette) as { doc: DiagramDoc };
		const stripBars = (node: DiagramNode): DiagramNode => (node.id === 'board' ? { ...node, componentId: 'din-rail-enclosure', ports: node.ports.filter((port) => !port.local) } : { ...node, data: { ...node.data, boardDevice: { id: node.id, type: 'mcb' } } });
		const old: DiagramDoc = { ...off.doc, nodes: off.doc.nodes.map(stripBars), wires: [] };
		const plain = { ...(old.nodes[0] as DiagramNode), id: 'plain' };
		const migrated = migrateDoc({ ...old, nodes: [...old.nodes, plain] });
		const board = migrated.nodes.find((node) => node.id === 'board') as DiagramNode;
		expect(board.componentId).toBe(PANEL_ID);
		expect(hasCover(board.componentId)).toBe(true);
		expect(board.ports.some((port) => port.local && port.type === 'N')).toBe(true);
		expect(migrated.nodes.find((node) => node.id === 'plain')?.componentId).toBe('din-rail-enclosure');
		expect(putCoverOn(migrated, 'board', palette)?.refused).toBeUndefined();
	});
});
