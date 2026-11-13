import type { CatalogPort } from '@/modules/catalog';
import { edgeNormal, portAnchor } from '@/modules/engine';
import { nodeBounds } from './geometry';
import data from './joint-faces.json';
import { jointRole, movesTogether, type JointFamily, type JointRole } from './joints';
import { snapToGrid } from './operations';
import type { DiagramDoc, DiagramNode, DiagramWire, Point, Rect } from './types';

/**
 * Where joints seat: each part has faces, a face has the ports that
 * mate, and the mover lands on its partner less a per-family overlap, so housings sit as they do on a
 * real board. Bus modules overlap by the tabs of both, a fuse sinks onto a post, and plugs by their insets.
 */

export type Side = 'left' | 'right' | 'top' | 'bottom';

export const SIDES: Side[] = ['left', 'right', 'top', 'bottom'];
const OPPOSITE: Record<Side, Side> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
export const oppositeSide = (side: Side): Side => OPPOSITE[side];
const isSideways = (side: Side): boolean => side === 'left' || side === 'right';

interface PartFaces {
	native: { width: number; height: number };
	dockInsets?: Partial<Record<Side, number>>;
	bus?: { left: number; right: number; tab: number; posBar: number };
	foot?: number;
	footPort?: { type: string; side: Side; offset: number; role: string };
	busbar?: boolean;
	stud?: { side: Side; offset?: number };
}

const PARTS = data.parts as unknown as Record<string, PartFaces>;
const [MIN_SIZE, MAX_SIZE] = data.sizeLimits as [number, number];
const POST_SINK = 0.6;
const PLUG_SIDE: Partial<Record<JointRole, Side>> = { 'plug-male': 'left', 'plug-female': 'right' };

const partOf = (node: DiagramNode): PartFaces | undefined => PARTS[node.componentId];

export interface JointFace {
	family: JointFamily;
	role: JointRole;
	side: Side;
	ports: CatalogPort[];
	pos: CatalogPort;
	neg?: CatalogPort;
}

const FAMILY: Partial<Record<JointRole, JointFamily>> = { bus: 'bus', mount: 'terminal-post', post: 'terminal-post', 'plug-male': 'plug', 'plug-female': 'plug' };
const PARTNER: Partial<Record<JointRole, JointRole>> = { bus: 'bus', mount: 'post', post: 'mount', 'plug-male': 'plug-female', 'plug-female': 'plug-male' };

const sidePorts = (node: DiagramNode, side: Side): CatalogPort[] => node.ports.filter((port) => port.side === side && !port.local);

function busFacePorts(node: DiagramNode, side: Side): CatalogPort[] | null {
	if (!isSideways(side)) return null;
	const ports = sidePorts(node, side);
	const hasBusRole = node.ports.some((port) => port.role === 'bus');
	const onBus = (port: CatalogPort) => !hasBusRole || port.role === 'bus';
	const pos = ports.find((port) => port.type === 'DC+' && onBus(port));
	const neg = ports.find((port) => port.type === 'DC-' && onBus(port));
	return pos && neg ? [pos, neg] : null;
}

function mountFacePorts(node: DiagramNode, side: Side): CatalogPort[] | null {
	if (side !== 'bottom') return null;
	const foot = partOf(node)?.foot;
	const port = sidePorts(node, side).find((candidate) => candidate.type === 'DC+' && candidate.role === 'in');
	return port && foot !== undefined && typeof port.offset === 'number' && Math.abs(port.offset - foot) < 0.02 ? [port] : null;
}

function postFacePorts(node: DiagramNode, side: Side): CatalogPort[] | null {
	if (partOf(node)?.busbar) {
		if (side !== 'top') return null;
		const studs = sidePorts(node, side).filter((port) => port.type === 'DC+');
		return studs.length > 0 ? studs : null;
	}
	const positive = node.ports.filter((port) => port.type === 'DC+');
	return positive.length === 1 && positive[0]?.side === side ? (positive as CatalogPort[]) : null;
}

function facePorts(node: DiagramNode, role: JointRole, side: Side): CatalogPort[] | null {
	if (role === 'bus') return busFacePorts(node, side);
	if (role === 'mount') return mountFacePorts(node, side);
	if (role === 'post') return postFacePorts(node, side);
	if (role === 'plug-male' || role === 'plug-female') {
		if (side !== PLUG_SIDE[role]) return null;
		const ports = sidePorts(node, side);
		return ports.length > 0 ? [...ports].sort((a, b) => (a.ordinal ?? 0) - (b.ordinal ?? 0)) : null;
	}
	return null;
}

/** A part's face on a side, or the stud a port belongs to on a part with several. */
export function faceOf(node: DiagramNode | undefined, side: Side, portId?: string): JointFace | null {
	if (!node) return null;
	const role = jointRole(node);
	const family = role ? FAMILY[role] : undefined;
	if (!role || !family) return null;
	const ports = facePorts(node, role, side);
	if (!ports) return null;
	if (role === 'mount' || role === 'post') {
		const port = portId === undefined ? ports[0] : ports.find((candidate) => candidate.id === portId);
		return port ? { family, role, side, ports: [port], pos: port } : null;
	}
	return { family, role, side, ports, pos: ports[0] as CatalogPort, ...(ports[1] ? { neg: ports[1] } : {}) };
}

export function faceOfPort(node: DiagramNode | undefined, portId: string): JointFace | null {
	for (const side of SIDES) {
		const face = faceOf(node, side, portId);
		if (face?.ports.some((port) => port.id === portId)) return face;
	}
	return null;
}

function declaredSide(node: DiagramNode, role: JointRole): Side | undefined {
	if (role === 'mount') return partOf(node)?.foot === undefined ? undefined : 'bottom';
	if (role === 'post') return partOf(node)?.busbar ? 'top' : partOf(node)?.stud?.side;
	return undefined;
}

function isFaceSide(node: DiagramNode, role: JointRole, side: Side): boolean {
	const fixed = PLUG_SIDE[role];
	if (role === 'bus' || fixed) return fixed ? side === fixed : isSideways(side);
	return declaredSide(node, role) === side;
}

const rotationOf = (node: DiagramNode): number => ((Number(node.data['rotation'] ?? 0) % 360) + 360) % 360;

function sameOrientation(a: DiagramNode, b: DiagramNode, ignoreHorizontalFlip: boolean): boolean {
	return rotationOf(a) === rotationOf(b) && (ignoreHorizontalFlip || !!a.data['flipHorizontal'] === !!b.data['flipHorizontal']) && !!a.data['flipVertical'] === !!b.data['flipVertical'];
}

const flipIgnored = (a: JointRole, b: JointRole): boolean => a === 'mount' || b === 'mount';

/** A fuse turns to sit square on its post before seating. */
export function turnedToPartner(node: DiagramNode, partner: DiagramNode): DiagramNode {
	const role = jointRole(node);
	const other = jointRole(partner);
	if (role !== 'mount' || other !== 'post' || sameOrientation(node, partner, true)) return node;
	return { ...node, data: { ...node.data, rotation: partner.data['rotation'] ?? 0, flipVertical: !!partner.data['flipVertical'] } };
}

/** A fuse that's lost the foot it seats by gets it back, and a post whose stud someone moved has it put back. */
export function restored(node: DiagramNode): DiagramNode {
	if (jointRole(node) === 'mount') {
		const footPort = partOf(node)?.footPort;
		const positive = node.ports.filter((port) => port.type === 'DC+');
		if (!footPort || positive.length === 0 || positive.some((port) => port.role !== 'out' || (port.side === 'bottom' && !port.local))) return node;
		return { ...node, ports: [...node.ports, { ...footPort, id: `${node.id}-foot` }] };
	}
	if (jointRole(node) !== 'post') return node;
	const stud = partOf(node)?.stud;
	const positive = node.ports.filter((port) => port.type === 'DC+');
	const port = positive[0];
	if (!stud || positive.length !== 1 || !port || (port.side === stud.side && port.offset === stud.offset)) return node;
	return { ...node, ports: node.ports.map((other) => (other.id === port.id ? { ...other, side: stud.side, ...(stud.offset === undefined ? {} : { offset: stud.offset }) } : other)) };
}

/** A bus module whose free bus terminals are elsewhere brings them to the face being joined. */
export function presented(node: DiagramNode, side: Side, wires: DiagramWire[]): DiagramNode | null {
	if (jointRole(node) !== 'bus') return node;
	if (!isSideways(side)) return null;
	if (busFacePorts(node, side)) return node;
	const used = new Set(wires.filter((wire) => wire.connectionType === 'direct').flatMap((wire) => [...(wire.sourceNodeId === node.id ? [wire.sourcePortId] : []), ...(wire.targetNodeId === node.id ? [wire.targetPortId] : [])]));
	const free = (type: string) => {
		const ports = node.ports.filter((port) => port.type === type && port.role === 'bus' && !used.has(port.id));
		return ports.find((port) => port.side === side) ?? ports[0];
	};
	const pos = free('DC+');
	const neg = free('DC-');
	if (!pos || !neg || pos.id === neg.id) return null;
	const moved = [pos, neg].map((port) => ({ ...port, side }));
	return { ...node, ports: [...moved, ...node.ports.filter((port) => port.id !== pos.id && port.id !== neg.id)] };
}

const edgeMiddle = (node: DiagramNode, side: Side): Point => {
	const normal = edgeNormal(node, side);
	const half = isSideways(side) ? node.width / 2 : node.height / 2;
	return { x: snapToGrid(node.x) + node.width / 2 + normal.x * half, y: snapToGrid(node.y) + node.height / 2 + normal.y * half };
};

function busEdgePoint(node: DiagramNode, side: Side): Point | null {
	const bus = partOf(node)?.bus;
	if (!bus || !isSideways(side)) return null;
	const tab: CatalogPort = { id: 'bus-tab', type: 'DC+', side, offset: bus.posBar };
	const local = gridAnchor({ ...node, x: 0, y: 0, ports: [tab] }, tab);
	const middle = edgeMiddle(node, side);
	const normal = edgeNormal(node, side);
	const along = { x: -normal.y, y: normal.x };
	const distance = (snapToGrid(node.x) + local.x - middle.x) * along.x + (snapToGrid(node.y) + local.y - middle.y) * along.y;
	return { x: middle.x + along.x * distance, y: middle.y + along.y * distance };
}

/** Where a port sits, on the grid seating reads it on. */
const gridAnchor = (node: DiagramNode, port: CatalogPort): Point => {
	const { point } = portAnchor({ ...node, x: snapToGrid(node.x), y: snapToGrid(node.y) }, port);
	return { x: snapToGrid(point.x), y: snapToGrid(point.y) };
};

const dockInset = (node: DiagramNode, side: Side): number => (partOf(node)?.dockInsets?.[side] ?? 0) * (isSideways(side) ? node.width : node.height);

function seatAnchor(node: DiagramNode, role: JointRole, side: Side, portId?: string): Point | null {
	if (role === 'bus') return busEdgePoint(node, side) ?? edgeMiddle(node, side);
	if (role === 'plug-male' || role === 'plug-female') return edgeMiddle(node, side);
	const face = faceOf(node, side, portId);
	return face ? gridAnchor(node, face.pos) : null;
}

function busOverlap(a: DiagramNode, b: DiagramNode): number {
	const faceA = partOf(a)?.bus;
	const faceB = partOf(b)?.bus;
	if (!faceA || !faceB) return 0;
	return faceA.left * a.width + faceB.right * b.width - (faceA.tab * a.width + faceB.tab * b.width) / 2;
}

function seatOverlap(mover: DiagramNode, role: JointRole, moverSide: Side, target: DiagramNode, targetSide: Side): number {
	if (role === 'bus') return moverSide === 'left' ? busOverlap(mover, target) : busOverlap(target, mover);
	if (role === 'plug-male' || role === 'plug-female') return dockInset(mover, moverSide) + dockInset(target, targetSide);
	if (role === 'mount' || role === 'post') {
		const isPost = role === 'post';
		return dockInset(isPost ? mover : target, isPost ? moverSide : targetSide) * POST_SINK;
	}
	return 0;
}

/** Where the mover ends up, seated on its partner. */
export function seatPosition(mover: DiagramNode, moverSide: Side, target: DiagramNode, targetSide: Side, ports: { mover?: string; target?: string } = {}): Point | null {
	const moverRole = jointRole(mover);
	const targetRole = jointRole(target);
	if (!moverRole || !targetRole) return null;
	const own = seatAnchor(mover, moverRole, moverSide, ports.mover);
	const other = own && seatAnchor(target, targetRole, targetSide, ports.target);
	if (!own || !other) return null;
	const normal = edgeNormal(mover, moverSide);
	const overlap = seatOverlap(mover, moverRole, moverSide, target, targetSide);
	return { x: snapToGrid(mover.x + (other.x - own.x) + normal.x * overlap), y: snapToGrid(mover.y + (other.y - own.y) + normal.y * overlap) };
}

const directWires = (wires: DiagramWire[], nodeId: string): DiagramWire[] => wires.filter((wire) => wire.connectionType === 'direct' && (wire.sourceNodeId === nodeId || wire.targetNodeId === nodeId));

/** Whether something is already bolted to this face. A post with several studs takes one fuse each. */
export function faceIsTaken(node: DiagramNode, side: Side, wires: DiagramWire[], portId?: string): boolean {
	const role = jointRole(node);
	if (!role) return false;
	const allPorts = portId === undefined && (role === 'mount' || role === 'post') ? (facePorts(node, role, side) ?? []) : (faceOf(node, side, portId)?.ports ?? []);
	if (allPorts.length === 0) return false;
	const ids = new Set(allPorts.map((port) => port.id));
	return directWires(wires, node.id).some((wire) => (wire.sourceNodeId === node.id && ids.has(wire.sourcePortId)) || (wire.targetNodeId === node.id && ids.has(wire.targetPortId)));
}

const cabledTogether = (a: DiagramNode, b: DiagramNode, wires: DiagramWire[]): boolean => {
	const isDc = (node: DiagramNode, portId: string) => {
		const type = node.ports.find((port) => port.id === portId)?.type;
		return type === 'DC+' || type === 'DC-';
	};
	return wires.some((wire) => {
		if (wire.connectionType === 'direct') return false;
		if (wire.sourceNodeId === a.id && wire.targetNodeId === b.id) return isDc(a, wire.sourcePortId) && isDc(b, wire.targetPortId);
		if (wire.sourceNodeId === b.id && wire.targetNodeId === a.id) return isDc(b, wire.sourcePortId) && isDc(a, wire.targetPortId);
		return false;
	});
};

const sameFaces = (a: DiagramNode, aFace: JointFace, b: DiagramNode, bFace: JointFace): boolean =>
	a.componentId === b.componentId && (!a.data['model'] || !b.data['model'] || a.data['model'] === b.data['model']) && aFace.ports.every((port, index) => port.type === bFace.ports[index]?.type);

/** How far apart the two faces are, or null where they don't face each other at all. */
function faceDistance(mover: DiagramNode, moverSide: Side, target: DiagramNode, targetSide: Side, ports: { mover?: string; target?: string }): number | null {
	const moverRole = jointRole(mover);
	const targetRole = jointRole(target);
	if (!moverRole || !targetRole || PARTNER[moverRole] !== targetRole) return null;
	if (!isFaceSide(mover, moverRole, moverSide) || !isFaceSide(target, targetRole, targetSide)) return null;
	if (targetSide !== OPPOSITE[moverSide] || !sameOrientation(mover, target, flipIgnored(moverRole, targetRole))) return null;
	const own = seatAnchor(mover, moverRole, moverSide, ports.mover);
	const other = own && seatAnchor(target, targetRole, targetSide, ports.target);
	return own && other ? Math.hypot(other.x - own.x, other.y - own.y) : null;
}

const SEATED_SLACK = 6;
const isEdgeRole = (role: JointRole): boolean => role === 'bus' || !!PLUG_SIDE[role];

function boxesOverlap(a: DiagramNode, b: DiagramNode): boolean {
	const isTurned = (node: DiagramNode): boolean => rotationOf(node) % 180 !== 0;
	const box = (node: DiagramNode): Rect => (isTurned(a) || isTurned(b) ? nodeBounds(node) : { x: snapToGrid(node.x), y: snapToGrid(node.y), width: node.width, height: node.height });
	const [one, two] = [box(a), box(b)];
	return one.x < two.x + two.width && two.x < one.x + one.width && one.y < two.y + two.height && two.y < one.y + one.height;
}

/** Whether a joint's parts are still together: touching for a bus or plug, within the overlap for a post. */
export function jointIsSeated(mover: DiagramNode, moverSide: Side, target: DiagramNode, targetSide: Side, ports: { mover?: string; target?: string } = {}): boolean {
	const distance = faceDistance(mover, moverSide, target, targetSide, ports);
	const role = jointRole(mover);
	if (distance === null || !role) return false;
	return isEdgeRole(role) ? boxesOverlap(mover, target) : distance <= seatOverlap(mover, role, moverSide, target, targetSide) + SEATED_SLACK;
}

const JUDGED_FAMILIES = new Set<JointFamily>(['bus', 'terminal-post', 'plug']);

/**
 * Judges each joint of an opened file again: one whose parts have come apart becomes a cable, and
 * a bus wire nobody marked becomes a joint where the parts touch. Comb and DIN joints have no faces, so those stand.
 */
export function rejudgeJoints<W extends { connectionType?: string | undefined; sourceNodeId?: string | undefined; sourcePortId?: string | undefined; targetNodeId?: string | undefined; targetPortId?: string | undefined }>(nodes: DiagramNode[], wires: W[]): W[] {
	const nodeOf = (id: string | undefined) => nodes.find((node) => node.id === id);
	const familyOf = (node: DiagramNode | undefined) => (node ? FAMILY[jointRole(node) as JointRole] : undefined);
	const hasNoFaces = (node: DiagramNode | undefined) => !!node && !!jointRole(node) && !JUDGED_FAMILIES.has(familyOf(node) as JointFamily);
	let isChanged = false;
	const judged = wires.map((wire) => {
		const source = nodeOf(wire.sourceNodeId);
		const target = nodeOf(wire.targetNodeId);
		if (hasNoFaces(source) || hasNoFaces(target)) return wire;
		const sourceFace = faceOfPort(source, wire.sourcePortId ?? '');
		const targetFace = faceOfPort(target, wire.targetPortId ?? '');
		if (!source || !target || !sourceFace || !targetFace || source.id === target.id) {
			if (wire.connectionType !== 'direct') return wire;
			isChanged = true;
			return { ...wire, connectionType: 'cable' };
		}
		if (wire.connectionType === 'cable' || (wire.connectionType !== 'direct' && !(sourceFace.role === 'bus' && targetFace.role === 'bus'))) return wire;
		const connectionType = jointIsSeated(source, sourceFace.side, target, targetFace.side, { mover: sourceFace.pos.id, target: targetFace.pos.id }) ? 'direct' : 'cable';
		if (wire.connectionType === connectionType) return wire;
		isChanged = true;
		return { ...wire, connectionType };
	});
	return isChanged ? judged : wires;
}

export interface MatedFaces {
	mover: DiagramNode;
	target: DiagramNode;
	moverSide: Side;
	targetSide: Side;
	distance: number;
	targetPortId?: string;
	moverPortId?: string;
}

/** Whether two faces can join now: they mate, face each other, and neither is taken. */
export function mateFaces(a: DiagramNode, aSide: Side, b: DiagramNode, bSide: Side, wires: DiagramWire[], ports: { mover?: string; target?: string } = {}): MatedFaces | null {
	if (a.id === b.id || !jointRole(a) || !jointRole(b) || cabledTogether(a, b, wires)) return null;
	const mover = turnedToPartner(restored(a), restored(b));
	const target = turnedToPartner(restored(b), mover);
	const moverRole = jointRole(mover) as JointRole;
	const targetRole = jointRole(target) as JointRole;
	const isTargetEdge = targetRole === 'bus' || !!PLUG_SIDE[targetRole];
	const moverSide = isTargetEdge ? OPPOSITE[bSide] : aSide;
	const distance = faceDistance(mover, moverSide, target, bSide, ports);
	if (distance === null) return null;
	const shownTarget = presented(target, bSide, wires);
	const shownMover = shownTarget && presented(mover, moverSide, wires);
	if (!shownTarget || !shownMover) return null;
	const moverFace = faceOf(shownMover, moverSide, ports.mover);
	const targetFace = faceOf(shownTarget, bSide, ports.target);
	if (!moverFace || !targetFace || moverFace.ports.length !== targetFace.ports.length) return null;
	if (PLUG_SIDE[moverRole] && !sameFaces(shownMover, moverFace, shownTarget, targetFace)) return null;
	if (faceIsTaken(shownMover, moverSide, wires, ports.mover) || faceIsTaken(shownTarget, bSide, wires, ports.target)) return null;
	if (moverRole === 'mount' && directWires(wires, shownMover.id).length > 0) return null;
	return {
		mover: shownMover,
		target: shownTarget,
		moverSide,
		targetSide: bSide,
		distance,
		...(ports.mover ? { moverPortId: ports.mover } : {}),
		...(ports.target ? { targetPortId: ports.target } : {})
	};
}

/** The closest way two parts near each other could join, trying every stud on a part with several. */
export function bestMate(a: DiagramNode, b: DiagramNode, wires: DiagramWire[]): MatedFaces | null {
	const role = jointRole(a);
	const targetRole = jointRole(b);
	if (!role || !targetRole) return null;
	const moverSides = PLUG_SIDE[role] ? [PLUG_SIDE[role] as Side] : role === 'bus' ? (['left'] as Side[]) : SIDES;
	let best: MatedFaces | null = null;
	for (const moverSide of moverSides) {
		for (const targetSide of SIDES) {
			const studs = targetRole === 'post' ? (facePorts(b, targetRole, targetSide) ?? []) : [];
			for (const stud of studs.length > 1 ? studs.map((port) => port.id) : [undefined]) {
				const found = mateFaces(a, moverSide, b, targetSide, wires, stud === undefined ? {} : { target: stud });
				if (found && (!best || found.distance < best.distance)) best = found;
			}
		}
	}
	return best;
}

/** The size a part takes joining another: bus modules match its scale, a fuse the post's, unless resized by hand. */
export function joinedSize(node: DiagramNode, partner: DiagramNode, family: JointFamily): { width: number; height: number } | null {
	const native = partOf(node)?.native;
	const partnerNative = partOf(partner)?.native;
	if (!native || !partnerNative) return null;
	const clamp = (value: number) => Math.max(MIN_SIZE, Math.min(MAX_SIZE, value));
	if (family === 'bus') {
		const scale = partnerNative.height > 0 ? partner.height / partnerNative.height : 1;
		return { width: clamp(native.width * scale), height: clamp(native.height * scale) };
	}
	if (Math.abs(node.width - native.width) > 0.5 || Math.abs(node.height - native.height) > 0.5) return { width: node.width, height: node.height };
	const scale = partnerNative.width > 0 ? partner.width / partnerNative.width : 1;
	return { width: clamp(native.width * scale), height: clamp(native.height * scale) };
}

/** A bolted-over edge has no room for other terminals, so they move to the top or bottom. */
export function clearBuriedEdge(node: DiagramNode, side: Side): DiagramNode {
	const face = faceOf(node, side);
	if (!face || face.role !== 'bus' || !face.neg) return node;
	const buried = new Set(sidePorts(node, side).filter((port) => port.id !== face.pos.id && port.id !== face.neg?.id).map((port) => port.id));
	if (buried.size === 0) return node;
	const fits = (edge: Side) => {
		const length = edge === 'top' || edge === 'bottom' ? node.width : node.height;
		return sidePorts(node, edge).length + buried.size <= Math.max(1, Math.floor((length - 30) / 25) + 1);
	};
	const edge: Side = !fits('top') && fits('bottom') ? 'bottom' : 'top';
	return { ...node, ports: node.ports.map((port) => (buried.has(port.id) ? { ...port, side: edge } : port)) };
}

/** Lines a bus module's bars up with its neighbour's, where their positions differ. */
export function alignBars(node: DiagramNode, side: Side, partner: DiagramNode, partnerSide: Side): DiagramNode {
	const own = busFacePorts(node, side);
	const other = busFacePorts(partner, partnerSide);
	if (!own?.[1] || !other?.[1]) return node;
	const normal = edgeNormal(node, side);
	const along = (point: Point) => point.x * -normal.y + point.y * normal.x;
	const align = (current: DiagramNode, portId: string, otherPort: CatalogPort): DiagramNode => {
		const port = current.ports.find((candidate) => candidate.id === portId) as CatalogPort;
		const wanted = along(portAnchor(partner, otherPort).point);
		if (Math.abs(wanted - along(portAnchor(current, port).point)) < 0.5) return current;
		const at = (offset: number) => {
			const placed = { ...port, offset };
			return along(portAnchor({ ...current, ports: current.ports.map((candidate) => (candidate.id === portId ? placed : candidate)) }, placed).point);
		};
		const start = at(0);
		const span = at(1) - start;
		if (Math.abs(span) < 1e-6) return current;
		const offset = Math.max(0, Math.min(1, (wanted - start) / span));
		return { ...current, ports: current.ports.map((candidate) => (candidate.id === portId ? { ...candidate, offset } : candidate)) };
	};
	return align(align(node, (own[0] as CatalogPort).id, other[0] as CatalogPort), own[1].id, other[1]);
}

/** Puts every part of a bolted chain back at its seat after a size changed. */
export function reseatChain(doc: DiagramDoc, nodeId: string): Map<string, Point> {
	const moves = new Map<string, Point>();
	const nodeOf = (id: string) => doc.nodes.find((node) => node.id === id);
	const start = nodeOf(nodeId);
	const role = jointRole(start);
	if (!start || !role) return moves;
	const neighbour = (node: DiagramNode, side: Side): DiagramNode | null => {
		const ids = new Set((faceOf(node, side)?.ports ?? []).map((port) => port.id));
		for (const wire of directWires(doc.wires, node.id)) {
			if (wire.sourceNodeId === node.id && ids.has(wire.sourcePortId)) return nodeOf(wire.targetNodeId) ?? null;
			if (wire.targetNodeId === node.id && ids.has(wire.targetPortId)) return nodeOf(wire.sourceNodeId) ?? null;
		}
		return null;
	};
	if (role === 'bus' || PLUG_SIDE[role]) {
		let first = start;
		const seen = new Set([first.id]);
		for (;;) {
			const next = neighbour(first, 'left');
			if (!next || seen.has(next.id)) break;
			seen.add(next.id);
			first = next;
		}
		let previous = first;
		const placed = new Set([previous.id]);
		for (;;) {
			const next = neighbour(previous, 'right');
			if (!next || placed.has(next.id)) break;
			const seat = seatPosition(next, 'left', previous, 'right');
			if (!seat) break;
			if (seat.x !== snapToGrid(next.x) || seat.y !== snapToGrid(next.y)) moves.set(next.id, seat);
			placed.add(next.id);
			previous = { ...next, x: seat.x, y: seat.y };
		}
		return moves;
	}
	const mounts = role === 'mount' ? [start] : directWires(doc.wires, start.id).flatMap((wire) => nodeOf(wire.sourceNodeId === start.id ? wire.targetNodeId : wire.sourceNodeId) ?? []).filter((node) => jointRole(node) === 'mount');
	for (const mount of mounts) {
		const wire = directWires(doc.wires, mount.id)[0];
		if (!wire) continue;
		const isSource = wire.sourceNodeId === mount.id;
		const post = nodeOf(isSource ? wire.targetNodeId : wire.sourceNodeId);
		const ports = { mover: isSource ? wire.sourcePortId : wire.targetPortId, target: isSource ? wire.targetPortId : wire.sourcePortId };
		const mountFace = faceOfPort(mount, ports.mover);
		const postFace = faceOfPort(post, ports.target);
		if (!post || !mountFace || !postFace) continue;
		const seat = seatPosition(mount, mountFace.side, post, postFace.side, ports);
		if (seat && (seat.x !== snapToGrid(mount.x) || seat.y !== snapToGrid(mount.y))) moves.set(mount.id, seat);
	}
	return moves;
}

const WORDS: Record<'bus' | 'terminal-post' | 'plug', { title: string; body: (self: string, other: string) => string; self: string; other: string; alreadyTitle: string; alreadyBody: string; takenTitle: string; takenBody: string }> = {
	bus: {
		title: 'Bolt these modules together?',
		body: (self, other) => `${self} and ${other} can bolt onto one shared busbar: no cable to size, nothing to buy. Bolting moves ${self} against ${other} to seat the joint, bringing anything already bolted to it along. If they sit apart in the real build, run a cable between the studs instead.`,
		self: 'This module',
		other: 'the other module',
		alreadyTitle: 'Already on the same rail',
		alreadyBody: 'These modules are bolted to the same busbar already.',
		takenTitle: 'That face is already bolted',
		takenBody: 'Each bus face takes one neighbour. Unbolt it first.'
	},
	'terminal-post': {
		title: 'Bolt this onto the terminal post?',
		body: (self, other) => `${self} can bolt straight onto ${other}'s terminal post: no cable to size, nothing to buy. Bolting moves ${self} onto the post to seat it. If it sits away from ${other} in the real build, run a cable to the stud instead.`,
		self: 'This fuse',
		other: 'the post',
		alreadyTitle: 'Already bolted together',
		alreadyBody: 'These two are already bolted to each other.',
		takenTitle: 'That post is already taken',
		takenBody: 'One fuse per post. Unbolt the one already on it first.'
	},
	plug: {
		title: 'Plug these two halves together?',
		body: (self, other) => `${self} and ${other} mate pole for pole: no cable to size, nothing to buy. Plugging them in moves ${self} onto ${other}. If the two halves sit apart in the real build, run a cable instead.`,
		self: 'This half',
		other: 'the other half',
		alreadyTitle: 'Already plugged together',
		alreadyBody: 'These two halves are plugged into each other already.',
		takenTitle: 'That half is already plugged in',
		takenBody: 'Each half takes one partner. Unplug it first.'
	}
};

export type JointPlan =
	/** Nothing to ask: the ports aren't faces that join. */
	| { kind: 'none' }
	/** They can't bolt, so this stays a cable and is marked as one. */
	| { kind: 'cable' }
	| { kind: 'refused'; title: string; description: string }
	| { kind: 'prompt'; family: JointFamily; title: string; body: string; moverId: string; targetId: string; moverSide: Side; targetSide: Side; moverPortId: string; targetPortId: string };

/** What a wire drawn between two ports should ask first, before anything is added. */
export function planWireJoint(doc: DiagramDoc, from: { nodeId: string; portId: string }, to: { nodeId: string; portId: string }): JointPlan {
	const source = doc.nodes.find((node) => node.id === from.nodeId);
	const target = doc.nodes.find((node) => node.id === to.nodeId);
	const sourceFace = faceOfPort(source && restored(source), from.portId);
	const targetFace = faceOfPort(target && restored(target), to.portId);
	if (!source || !target || !sourceFace || !targetFace || source.id === target.id || PARTNER[sourceFace.role] !== targetFace.role) return { kind: 'none' };
	const family = sourceFace.family as keyof typeof WORDS;
	const words = WORDS[family];
	if (movesTogether(doc, [source.id]).includes(target.id)) return { kind: 'refused', title: words.alreadyTitle, description: words.alreadyBody };
	if (faceIsTaken(source, sourceFace.side, doc.wires, from.portId) || faceIsTaken(target, targetFace.side, doc.wires, to.portId)) return { kind: 'refused', title: words.takenTitle, description: words.takenBody };
	if (!mateFaces(source, sourceFace.side, target, targetFace.side, doc.wires, { mover: from.portId, target: to.portId })) return { kind: 'cable' };
	const sourceMoves = family !== 'terminal-post' || sourceFace.role === 'mount';
	const [mover, moverFace, anchor, anchorFace, moverPortId, targetPortId] = sourceMoves ? ([source, sourceFace, target, targetFace, from.portId, to.portId] as const) : ([target, targetFace, source, sourceFace, to.portId, from.portId] as const);
	const moverSide = family === 'terminal-post' ? moverFace.side : OPPOSITE[anchorFace.side];
	const mated = mateFaces(mover, moverSide, anchor, anchorFace.side, doc.wires, { mover: moverPortId, target: targetPortId });
	if (!mated || !seatPosition(mated.mover, moverSide, mated.target, anchorFace.side, { mover: moverPortId, target: targetPortId })) return { kind: 'cable' };
	return {
		kind: 'prompt',
		family: sourceFace.family,
		title: words.title,
		body: words.body(mover.label || words.self, anchor.label || words.other),
		moverId: mover.id,
		targetId: anchor.id,
		moverSide,
		targetSide: anchorFace.side,
		moverPortId,
		targetPortId
	};
}
