import type { CatalogPort, PaletteEntry } from '@/modules/catalog';
import { blockWidth, boardBlock, type BoardDevice as BlockDevice } from '@/modules/diagram/board';
import { createNode } from '@/modules/diagram/operations';
import type { DiagramDoc, DiagramNode, DiagramWire } from '@/modules/diagram/types';
import { breakerAtMost, isAcLoad, isShorePowerInlet, readConceptNumber, sizeWire, standardOf, wireType } from '@/modules/engine';
import { sizingBuffers } from '@/modules/settings/store';
import templates from './device-templates.json';
import { AC_POWER_PORTS, faceSupply, OPPOSITE_SIDE } from './materialise';
import type { DesignPlan } from './plan';

const SHORE_BOARD_SLOTS = 4;

export interface BoardDevice extends Record<string, unknown> {
	id: string;
	label?: string;
	ratedCurrent?: string;
}

const touches = (wire: DiagramWire, nodeId: string, portId: string): boolean =>
	(wire.sourceNodeId === nodeId && wire.sourcePortId === portId) ||
	(wire.targetNodeId === nodeId && wire.targetPortId === portId);

const otherEnd = (wire: DiagramWire, nodeId: string): string =>
	wire.sourceNodeId === nodeId ? wire.targetNodeId : wire.sourceNodeId;

function ratedAmps(node: DiagramNode): number | null {
	const value = readConceptNumber(node.modelProperties ?? [], 'DEVICE_RATED_CURRENT');
	return value !== null && value > 0 ? value : null;
}

function outGroups(board: DiagramNode): CatalogPort[][] {
	const groups = new Map<number, CatalogPort[]>();
	for (const port of board.ports) {
		if (port.role !== 'out') continue;
		const ordinal = port.ordinal ?? 1;
		groups.set(ordinal, [...(groups.get(ordinal) ?? []), port]);
	}
	return [...groups.keys()].sort((a, b) => a - b).map((ordinal) => groups.get(ordinal) as CatalogPort[]);
}

const LINE_CONDUCTORS = new Set(['L', 'L1', 'L2', 'L3']);

/** The size each AC line cable wants before any board is fitted. */
function lineCableSizes(doc: DiagramDoc): Map<string, number> {
	const sizes = new Map<string, number>();
	for (const wire of doc.wires) {
		if (!LINE_CONDUCTORS.has(wireType(doc, wire.id) ?? '')) continue;
		const size = sizeWire(doc, wire.id).suggestedSize;
		if (size !== null) sizes.set(wire.id, size);
	}
	return sizes;
}

/**
 * Whether a breaker of this rating leaves every line cable no bigger than it was. Asks the
 * engine what each would want with a real breaker feeding this circuit.
 */
function cableSuits(doc: DiagramDoc, board: DiagramNode, group: CatalogPort[], rating: number, part: PaletteEntry, sizes: Map<string, number>): boolean {
	const live = group.find((port) => port.type === 'L');
	if (!live) return true;
	const breaker = createNode(part, { x: board.x, y: board.y });
	const output = breaker.ports.find((port) => (port.type === 'L' || port.type === 'L1') && port.role === 'out');
	if (!output) return true;
	const others = (breaker.modelProperties ?? []).filter((property) => property.id !== 'rated-current' && property.id !== 'trip-curve');
	const fitted = {
		...breaker,
		modelProperties: [...others, { id: 'rated-current', name: 'Rated Current', value: `${rating} A`, visible: true }, { id: 'trip-curve', name: 'Trip Curve', value: templates.mcb.tripCurve, visible: true }]
	};
	const liveWires = doc.wires.filter((wire) => touches(wire, board.id, live.id));
	const rewired = doc.wires.map((wire) => {
		if (!liveWires.includes(wire)) return wire;
		return wire.sourceNodeId === board.id && wire.sourcePortId === live.id
			? { ...wire, sourceNodeId: fitted.id, sourcePortId: output.id }
			: { ...wire, targetNodeId: fitted.id, targetPortId: output.id };
	});
	const trial: DiagramDoc = { ...doc, nodes: [...doc.nodes, fitted], wires: rewired };
	return [...sizes].every(([wireId, size]) => {
		const wanted = sizeWire(trial, wireId).suggestedSize;
		return wanted !== null && wanted <= size + 1e-9;
	});
}

/** Fits a board with an RCD and one breaker per wired circuit, sized for what that circuit draws. */
function fitBoard(doc: DiagramDoc, board: DiagramNode, palette: Map<string, PaletteEntry>): DiagramNode {
	const liveWires = (group: CatalogPort[]): DiagramWire[] => {
		const live = group.find((port) => port.type === 'L');
		return live ? doc.wires.filter((wire) => touches(wire, board.id, live.id)) : [];
	};
	const groups = outGroups(board);
	const wired = groups.filter((group) => liveWires(group).length > 0);
	if (wired.length === 0) return board;
	const sizes = lineCableSizes(doc);

	// Shore power's neutral can't be trusted to be neutral, so breakers on it switch both poles.
	const supplyPort = board.ports.find((port) => port.role === 'in' && port.type === 'L');
	const supplyWire = supplyPort && doc.wires.find((wire) => touches(wire, board.id, supplyPort.id));
	const supply = supplyWire && doc.nodes.find((node) => node.id === otherEnd(supplyWire, board.id));
	const isOnShore = !!supply && isShorePowerInlet(supply);
	const breakerPart = palette.get(isOnShore ? 'ac-mcb-double' : 'ac-mcb');
	if (!breakerPart) throw new Error('The catalogue has no breaker.');

	const breakers = wired.map((group, index): BoardDevice => {
		const wires = liveWires(group);
		const first = doc.nodes.find((node) => node.id === otherEnd(wires[0] as DiagramWire, board.id));
		const breaker: BoardDevice = {
			...templates.mcb,
			id: crypto.randomUUID(),
			label: first?.label ?? `Circuit ${index + 1}`,
			...(isOnShore ? { poles: 'Double' } : {})
		};
		const draws = wires.map((wire) => {
			const load = doc.nodes.find((node) => node.id === otherEnd(wire, board.id));
			const rated = load && isAcLoad(load) ? ratedAmps(load) : null;
			if (rated) return { amps: rated, continuous: false };
			const current = sizeWire(doc, wire.id).currentAmps;
			return current ? { amps: current / sizingBuffers().continuous, continuous: true } : null;
		});
		if (draws.some((draw) => !draw)) return breaker;
		const atMost = (ceilingAmps?: number): number | null =>
			breakerAtMost({
				drawAmps: draws.reduce((total, draw) => total + (draw?.amps ?? 0), 0),
				continuous: draws.some((draw) => draw?.continuous),
				family: 'ac-mcb',
				installationStandard: standardOf(doc),
				...(ceilingAmps !== undefined ? { ceilingAmps } : {})
			});
		// A breaker has to protect its cable, so it steps down until the installed cable is enough.
		let rating = atMost();
		while (rating && !cableSuits(doc, board, group, rating, breakerPart, sizes)) rating = atMost(rating - 1e-6);
		return rating ? { ...breaker, ratedCurrent: `${rating} A` } : breaker;
	});

	// Wired circuits take the first ways, in order, and are marked with what they feed.
	const ordered = [...wired, ...groups.filter((group) => !wired.includes(group))];
	const wayOf = new Map(ordered.flatMap((group, way) => group.map((port) => [port.id, way] as const)));
	const ports = board.ports.map((port) => {
		const way = wayOf.get(port.id);
		if (way === undefined) return port;
		const device = breakers[way];
		return { ...port, ordinal: way + 1, ...(device ? { marking: `${device.label} ${port.type}` } : {}) };
	});
	const rcd: BoardDevice = { ...templates.rcd, id: crypto.randomUUID() };
	return { ...board, ports, data: { ...board.data, consumerUnitDevices: [rcd, ...breakers] } };
}

/** Turns each AC load to face the board way feeding it. */
function faceBoard(nodes: DiagramNode[], board: DiagramNode, wires: DiagramWire[], loads: Set<string>): DiagramNode[] {
	const facing = new Map<string, CatalogPort['side']>();
	for (const port of board.ports) {
		if (port.role !== 'out' || port.type !== 'L') continue;
		const wire = wires.find((candidate) => touches(candidate, board.id, port.id));
		const far = wire && otherEnd(wire, board.id);
		if (far && loads.has(far)) facing.set(far, OPPOSITE_SIDE[port.side]);
	}
	return nodes.map((node) => {
		const side = facing.get(node.id);
		if (!side) return node;
		const turned = { ...node };
		faceSupply(turned, AC_POWER_PORTS, side);
		return turned;
	});
}

export function fitConsumerUnits(
	doc: DiagramDoc,
	plan: DesignPlan,
	ids: Record<string, string>,
	palette: Map<string, PaletteEntry>
): DiagramDoc {
	const roleIds = (role: string) => plan.netlist.instances.filter((instance) => instance.role === role).map((instance) => ids[instance.id] as string);
	const loads = new Set([...plan.loads.filter((load) => load.circuit === 'ac').map((load) => ids[load.instanceId] as string), ...roleIds('socket')]);
	const shore = new Set(roleIds('shoreConsumerUnit'));
	let nodes = doc.nodes;
	for (const boardId of [...roleIds('shoreConsumerUnit'), ...roleIds('acConsumerUnit')]) {
		const board = nodes.find((node) => node.id === boardId);
		if (!board) continue;
		const fitted = fitBoard(doc, board, palette);
		if (fitted === board) continue;
		const minSlots = shore.has(boardId) ? SHORE_BOARD_SLOTS : undefined;
		const empty = { ...fitted, width: blockWidth([], fitted.data, minSlots), data: { ...fitted.data, consumerUnitDevices: [] } };
		const { block } = boardBlock(empty, fitted.data['consumerUnitDevices'] as BlockDevice[], doc.wires);
		nodes = faceBoard(
			nodes.map((node) => (node.id === boardId ? block : node)),
			block,
			doc.wires,
			loads
		);
	}
	return { ...doc, nodes };
}
