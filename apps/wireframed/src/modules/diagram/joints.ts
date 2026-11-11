import type { CatalogPort } from '@/modules/catalog';
import { componentCapabilities, rerouteAround } from '@/modules/engine';
import { alignBars, bestMate, clearBuriedEdge, faceOf, joinedSize, presented, reseatChain, restored, seatPosition, turnedToPartner, type MatedFaces, type Side } from './joint-faces';
import { assignCableTags, snapToGrid } from './operations';
import { railsOf, SLOT_PITCH } from './panel';
import type { DiagramDoc, DiagramNode, DiagramWire, Point, Rect } from './types';

/**
 * Parts that join without a cable. A joint is a `direct` wire per
 * pole, plus `attachedToId` for what rides on something else. Costs and schedules skip direct wires.
 */

export type JointRole = 'bus' | 'mount' | 'post' | 'din-rail' | 'din-device' | 'plug-male' | 'plug-female' | 'comb';
export type JointFamily = 'bus' | 'terminal-post' | 'din-rail' | 'plug' | 'comb';

export const JOINT_WORDS: Record<JointFamily, { attach: string; detach: string; attached: string; joint: string; lead: (moved: string, target: string) => string }> = {
	bus: { attach: 'Bolt', detach: 'Unbolt', attached: 'Bolted', joint: 'bolted busbar joint', lead: (moved, target) => `${moved} bolted to ${target}. No cable needed.` },
	'terminal-post': { attach: 'Bolt', detach: 'Unbolt', attached: 'Bolted', joint: 'bolted terminal joint', lead: (moved, target) => `${moved} bolted onto ${target}'s terminal post. No cable needed.` },
	'din-rail': { attach: 'Mount', detach: 'Unmount', attached: 'Mounted', joint: 'DIN rail mount', lead: (moved, target) => `${moved} mounted on ${target}. Mechanical only, nothing is wired by it.` },
	plug: { attach: 'Plug in', detach: 'Unplug', attached: 'Plugged in', joint: 'plug-in joint', lead: (moved, target) => `${moved} plugged into ${target}. No cable needed.` },
	comb: { attach: 'Bolt', detach: 'Unbolt', attached: 'Bolted', joint: 'comb busbar', lead: (moved, target) => `${moved} bolted to ${target}. Its supply terminals are on the comb now.` }
};

const PARTNERS: Partial<Record<JointRole, JointRole>> = {
	bus: 'bus',
	mount: 'post',
	post: 'mount',
	'din-rail': 'din-device',
	'din-device': 'din-rail',
	'plug-male': 'plug-female',
	'plug-female': 'plug-male'
};
const ROLE_FAMILY: Record<JointRole, JointFamily> = {
	bus: 'bus',
	mount: 'terminal-post',
	post: 'terminal-post',
	'din-rail': 'din-rail',
	'din-device': 'din-rail',
	'plug-male': 'plug',
	'plug-female': 'plug',
	comb: 'comb'
};
/** Parts that ride on their host, as opposed to travelling as one block. */
const RIDES_ON_HOST: JointRole[] = ['din-device', 'comb'];

// Capabilities are per component and never change, and this runs on every drag.
const roleCache = new Map<string, JointRole | null>();

export function jointRole(node: DiagramNode | undefined): JointRole | null {
	if (!node) return null;
	const half = node.data['plugHalf'];
	const key = `${node.componentId}|${String(half)}`;
	const cached = roleCache.get(key);
	if (cached !== undefined) return cached;
	const capabilities = componentCapabilities(node.componentId);
	let role: JointRole | null = null;
	if (capabilities.isCombBusbar) role = 'comb';
	else if (capabilities.isDirectConnectBus) role = 'bus';
	else if (capabilities.isDirectConnectTerminalMount) role = 'mount';
	else if (capabilities.hasDirectConnectTerminalPost) role = 'post';
	else if (capabilities.isDinRail) role = 'din-rail';
	else if (capabilities.isDinRailMount) role = 'din-device';
	else if (capabilities.isPlug) role = half === 'female' ? 'plug-female' : 'plug-male';
	roleCache.set(key, role);
	return role;
}

export const jointFamily = (node: DiagramNode | undefined): JointFamily | null => {
	const role = jointRole(node);
	return role ? ROLE_FAMILY[role] : null;
};

export const canJoin = (a: DiagramNode | undefined, b: DiagramNode | undefined): boolean => {
	const roleA = jointRole(a);
	return !!roleA && PARTNERS[roleA] === jointRole(b);
};

const isDirect = (wire: DiagramWire): boolean => wire.connectionType === 'direct';
export const directWiresOf = (doc: Pick<DiagramDoc, 'wires'>, nodeId: string): DiagramWire[] =>
	doc.wires.filter((wire) => isDirect(wire) && (wire.sourceNodeId === nodeId || wire.targetNodeId === nodeId));

/** The parts this one is joined to, for listing and detaching. */
export function jointNeighbours(doc: DiagramDoc, nodeId: string): DiagramNode[] {
	const ids = new Set<string>();
	const node = doc.nodes.find((candidate) => candidate.id === nodeId);
	const host = node?.data['attachedToId'];
	if (typeof host === 'string') ids.add(host);
	for (const other of doc.nodes) if (other.data['attachedToId'] === nodeId) ids.add(other.id);
	for (const wire of directWiresOf(doc, nodeId)) ids.add(wire.sourceNodeId === nodeId ? wire.targetNodeId : wire.sourceNodeId);
	return doc.nodes.filter((candidate) => ids.has(candidate.id));
}

/**
 * What has to move with these parts: bolted and plugged parts travel as one block in
 * either direction; a rail carries what's mounted on it, and a mounted part can leave on its own.
 */
export function movesTogether(doc: DiagramDoc, ids: string[]): string[] {
	const nodes = new Map(doc.nodes.map((node) => [node.id, node]));
	const result = new Set(ids);
	const queue = [...ids];
	const add = (id: string) => {
		if (!result.has(id)) {
			result.add(id);
			queue.push(id);
		}
	};
	while (queue.length > 0) {
		const id = queue.pop() as string;
		const node = nodes.get(id);
		const role = jointRole(node);
		for (const other of doc.nodes) if (other.data['attachedToId'] === id) add(other.id);
		if (!role || RIDES_ON_HOST.includes(role)) continue;
		for (const wire of directWiresOf(doc, id)) add(wire.sourceNodeId === id ? wire.targetNodeId : wire.sourceNodeId);
	}
	return [...result];
}

const center = (box: Rect) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
/** How close a dropped part's face has to come to its partner's to join it. */
const CATCH_DISTANCE = 60;

function touches(a: Rect, b: Rect, slack: number): boolean {
	return a.x <= b.x + b.width + slack && a.x + a.width + slack >= b.x && a.y <= b.y + b.height + slack && a.y + a.height + slack >= b.y;
}

const sideFacing = (from: Rect, to: Rect): 'left' | 'right' => (center(to).x >= center(from).x ? 'right' : 'left');

export interface JointCandidate {
	moved: DiagramNode;
	target: DiagramNode;
	family: JointFamily;
	/** Why it can't join right now, in words for a message. */
	refused?: string;
	/** The faces it joins by. Found from where the parts sit if not given. */
	mate?: MatedFaces;
}

const alreadyJoined = (doc: DiagramDoc, a: string, b: string): boolean =>
	doc.wires.some((wire) => isDirect(wire) && ((wire.sourceNodeId === a && wire.targetNodeId === b) || (wire.sourceNodeId === b && wire.targetNodeId === a)));

function faceTaken(doc: DiagramDoc, node: DiagramNode, side: 'left' | 'right'): boolean {
	return directWiresOf(doc, node.id).some((wire) => {
		const portId = wire.sourceNodeId === node.id ? wire.sourcePortId : wire.targetPortId;
		return node.ports.find((port) => port.id === portId)?.side === side;
	});
}

/** The first thing a part dropped here could join, if any. */
export function findJointCandidate(doc: DiagramDoc, movedId: string): JointCandidate | null {
	const moved = doc.nodes.find((node) => node.id === movedId);
	const role = jointRole(moved);
	if (!moved || !role) return null;
	const partner = PARTNERS[role];
	if (!partner || moved.data.locked === true) return null;
	const family = ROLE_FAMILY[role];
	const distanceTo = (node: DiagramNode): number => Math.hypot(center(node).x - center(moved).x, center(node).y - center(moved).y);
	const reachable = (node: DiagramNode): boolean => {
		if (family === 'din-rail' || touches(moved, node, 0)) return touches(moved, node, 0);
		// A face that's already taken has no distance. It's still near enough to say why it won't join.
		const distance = bestMate(moved, node, doc.wires)?.distance;
		return distance !== undefined ? distance <= CATCH_DISTANCE : touches(moved, node, CATCH_DISTANCE);
	};
	const near = doc.nodes.filter((node) => node.id !== movedId && jointRole(node) === partner && reachable(node)).sort((a, b) => distanceTo(a) - distanceTo(b));
	const target = near[0];
	if (!target) return null;
	// A module moved along its own rail clips into the nearest free slot again.
	if (family === 'din-rail' && moved.data['attachedToId'] === target.id) return { moved, target, family };
	if (moved.data['attachedToId'] === target.id || target.data['attachedToId'] === moved.id || alreadyJoined(doc, moved.id, target.id)) return null;
	if (family === 'bus' || family === 'plug') {
		const side = sideFacing(moved, target);
		if (faceTaken(doc, moved, side) || faceTaken(doc, target, side === 'right' ? 'left' : 'right')) {
			return { moved, target, family, refused: family === 'bus' ? 'That face is already bolted. Unbolt it first.' : 'That half is already plugged in. Unplug it first.' };
		}
	}
	if (family === 'din-rail') return { moved, target, family };
	const mate = bestMate(moved, target, doc.wires);
	return mate ? { moved, target, family, mate } : null;
}

function directWire(from: DiagramNode, fromPort: CatalogPort, to: DiagramNode, toPort: CatalogPort): DiagramWire {
	return {
		id: crypto.randomUUID(),
		sourceNodeId: from.id,
		sourcePortId: fromPort.id,
		targetNodeId: to.id,
		targetPortId: toPort.id,
		midpoints: [],
		routingMode: 'auto',
		connectionType: 'direct'
	};
}

export interface JointResult {
	doc: DiagramDoc;
	message: string;
}


/** A free stretch of rail for a device, as near as can be to where it was dropped. */
/** The nearest free slot on a host's rails, for a module's centre to sit on. */
function railSeat(doc: DiagramDoc, host: DiagramNode, device: DiagramNode): Point | null {
	const rails = railsOf(host);
	const first = rails[0];
	if (!first) return null;
	const slots = Math.max(1, Math.floor(first.width / SLOT_PITCH));
	const need = Math.max(1, Math.ceil(device.width / SLOT_PITCH));
	if (need > slots) return null;
	const taken = rails.map(() => new Array<boolean>(slots).fill(false));
	for (const other of doc.nodes) {
		if (other.id === device.id || other.data['attachedToId'] !== host.id) continue;
		const centre = { x: snapToGrid(other.x) + other.width / 2, y: snapToGrid(other.y) + other.height / 2 };
		let row = 0;
		rails.forEach((rail, index) => {
			if (Math.abs(rail.centreY - centre.y) < Math.abs((rails[row] as { centreY: number }).centreY - centre.y)) row = index;
		});
		const span = Math.max(1, Math.ceil(other.width / SLOT_PITCH));
		const start = Math.min(Math.max(Math.round((centre.x - first.x) / SLOT_PITCH - span / 2), 0), Math.max(0, slots - span));
		for (let slot = start; slot < start + span && slot < slots; slot++) (taken[row] as boolean[])[slot] = true;
	}
	const own = { x: snapToGrid(device.x) + device.width / 2, y: snapToGrid(device.y) + device.height / 2 };
	let best: Point | null = null;
	let bestDistance = Number.POSITIVE_INFINITY;
	rails.forEach((rail, row) => {
		for (let slot = 0; slot + need <= slots; slot++) {
			let isFree = true;
			for (let at = slot; at < slot + need; at++) if ((taken[row] as boolean[])[at]) isFree = false;
			if (!isFree) continue;
			const x = rail.x + (slot + need / 2) * SLOT_PITCH;
			const distance = Math.hypot(x - own.x, rail.centreY - own.y);
			if (distance < bestDistance) {
				bestDistance = distance;
				best = { x, y: rail.centreY };
			}
		}
	});
	return best;
}

function moveBlock(doc: DiagramDoc, ids: string[], dx: number, dy: number): DiagramDoc {
	const moving = new Set(ids);
	return { ...doc, nodes: doc.nodes.map((node) => (moving.has(node.id) ? { ...node, x: node.x + dx, y: node.y + dy } : node)) };
}

/** Makes the joint: seats the moved part against its partner, and adds what the family needs. */
export function attachNodes(doc: DiagramDoc, candidate: JointCandidate): JointResult | null {
	const { moved, target, family } = candidate;
	const words = JOINT_WORDS[family];
	if (family === 'din-rail') {
		const rail = jointRole(target) === 'din-rail' ? target : moved;
		const device = rail === target ? moved : target;
		const seat = railSeat(doc, rail, device);
		if (!seat) return null;
		const x = snapToGrid(device.x + seat.x - (snapToGrid(device.x) + device.width / 2));
		const y = snapToGrid(device.y + seat.y - (snapToGrid(device.y) + device.height / 2));
		const wasMounted = device.data['attachedToId'] === rail.id;
		const placed = moveBlock(doc, movesTogether(doc, [device.id]), x - device.x, y - device.y);
		const nodes = placed.nodes.map((node) => (node.id === device.id ? { ...node, data: { ...node.data, attachedToId: rail.id } } : node));
		return { doc: rerouteAround({ ...placed, nodes }, [device.id]), message: wasMounted ? '' : words.lead(device.label, rail.label) };
	}
	const mate = candidate.mate ?? bestMate(moved, target, doc.wires);
	if (!mate) return null;
	const { moverSide, targetSide, moverPortId, targetPortId } = mate;
	const seat = seatPosition(mate.mover, moverSide, mate.target, targetSide, { ...(moverPortId ? { mover: moverPortId } : {}), ...(targetPortId ? { target: targetPortId } : {}) });
	if (!seat) return null;
	const carried = movesTogether(doc, [moved.id]);
	const shifted = moveBlock(doc, carried, seat.x - moved.x, seat.y - moved.y);
	const isCarried = new Set(carried);
	const joinedNodes = shifted.nodes.map((node) => {
		const side: Side | null = node.id === moved.id ? moverSide : node.id === target.id ? targetSide : null;
		const adopts = family === 'bus' ? isCarried.has(node.id) : node.id === moved.id && family === 'terminal-post';
		const size = adopts ? joinedSize(node, target, family) : null;
		const sized = size ? { ...node, ...size } : node;
		if (!side) return sized;
		const partner = node.id === moved.id ? target : moved;
		const settled = restored(turnedToPartner(sized, partner));
		return clearBuriedEdge(presented(settled, side, doc.wires) ?? settled, side);
	});
	const movedNode = joinedNodes.find((node) => node.id === moved.id) as DiagramNode;
	const targetNode = joinedNodes.find((node) => node.id === target.id) as DiagramNode;
	const aligned = alignBars(movedNode, moverSide, targetNode, targetSide);
	const nodes = joinedNodes.map((node) => (node.id === moved.id ? aligned : node));
	const ownFace = faceOf(aligned, moverSide, moverPortId);
	const otherFace = faceOf(targetNode, targetSide, targetPortId);
	if (!ownFace || !otherFace) return null;
	const pairs = ownFace.ports.slice(0, otherFace.ports.length).map((port, index) => [port, otherFace.ports[index] as CatalogPort] as const);
	const ownIds = new Set(ownFace.ports.map((port) => port.id));
	const otherIds = new Set(otherFace.ports.map((port) => port.id));
	// A cable between the two faces is what the joint replaces.
	const isReplaced = (wire: DiagramWire) =>
		!isDirect(wire) &&
		((wire.sourceNodeId === moved.id && wire.targetNodeId === target.id && ownIds.has(wire.sourcePortId) && otherIds.has(wire.targetPortId)) ||
			(wire.sourceNodeId === target.id && wire.targetNodeId === moved.id && otherIds.has(wire.sourcePortId) && ownIds.has(wire.targetPortId)));
	const replaced = shifted.wires.filter(isReplaced).length;
	// A cable already on the post moves to the fuse's far side, so what leaves is protected.
	const foot = ownFace.pos;
	const output = jointRole(aligned) === 'mount' ? aligned.ports.find((port) => port.type === foot.type && port.id !== foot.id) : undefined;
	const stud = otherFace.pos;
	let cablesMoved = 0;
	const wires = shifted.wires
		.filter((wire) => !isReplaced(wire))
		.map((wire) => {
			if (!output || wire.sourceNodeId === moved.id || wire.targetNodeId === moved.id) return wire;
			if (wire.sourceNodeId === target.id && wire.sourcePortId === stud.id) {
				cablesMoved += 1;
				return { ...wire, sourceNodeId: moved.id, sourcePortId: output.id, midpoints: [], routingMode: 'auto' as const };
			}
			if (wire.targetNodeId === target.id && wire.targetPortId === stud.id) {
				cablesMoved += 1;
				return { ...wire, targetNodeId: moved.id, targetPortId: output.id, midpoints: [], routingMode: 'auto' as const };
			}
			return wire;
		});
	const joints = pairs.map(([own, other]) => directWire(aligned, own, targetNode, other));
	const joined: DiagramDoc = { ...shifted, nodes, wires: [...wires, ...joints] };
	const reseated = reseatChain(joined, moved.id);
	const next = reseated.size === 0 ? joined : { ...joined, nodes: joined.nodes.map((node) => ({ ...node, ...reseated.get(node.id) })) };
	const lead = words.lead(moved.label, target.label);
	const notes = [
		replaced > 0 ? ' The cable between them was removed.' : '',
		cablesMoved === 1 ? ' The cable on that terminal moved to the fuse output, so what leaves is protected.' : cablesMoved > 1 ? ` All ${cablesMoved} cables on that terminal moved to the fuse output, so what leaves is protected.` : ''
	].join('');
	return { doc: rerouteAround(next, [...carried, target.id, ...reseated.keys()]), message: `${lead}${notes}` };
}

/** Undoes every joint a part has: its direct wires and any place it rides on something. */
export function detachNode(doc: DiagramDoc, nodeId: string, otherId?: string): JointResult | null {
	const node = doc.nodes.find((candidate) => candidate.id === nodeId);
	if (!node) return null;
	const family = jointFamily(node);
	const isOurs = (wire: DiagramWire) =>
		isDirect(wire) &&
		((wire.sourceNodeId === nodeId && (!otherId || wire.targetNodeId === otherId)) || (wire.targetNodeId === nodeId && (!otherId || wire.sourceNodeId === otherId)));
	const lost = doc.wires.filter(isOurs);
	const hosted = doc.nodes.some((candidate) => candidate.data['attachedToId'] === nodeId && (!otherId || candidate.id === otherId));
	const isAttached = typeof node.data['attachedToId'] === 'string' && (!otherId || node.data['attachedToId'] === otherId);
	if (lost.length === 0 && !hosted && !isAttached) return null;
	const nodes = doc.nodes.map((candidate) => {
		const rides = candidate.id === nodeId ? isAttached : candidate.data['attachedToId'] === nodeId && (!otherId || candidate.id === otherId);
		if (!rides) return candidate;
		const { attachedToId: _attachedToId, ...data } = candidate.data;
		return { ...candidate, data };
	});
	const note: Record<JointFamily, string> = {
		bus: 'The bolted joint was removed.',
		'terminal-post': 'The bolted joint was removed.',
		'din-rail': 'It came off the rail and stayed where it was.',
		plug: 'The two halves were pulled apart.',
		comb: 'Its terminals are free again.'
	};
	return {
		doc: { ...doc, nodes, wires: assignCableTags(doc.wires.filter((wire) => !isOurs(wire))) },
		message: `${JOINT_WORDS[family ?? 'bus'].detach === 'Unmount' ? 'Unmounted' : JOINT_WORDS[family ?? 'bus'].detach === 'Unplug' ? 'Unplugged' : 'Unbolted'}. ${note[family ?? 'bus']}`
	};
}

/** Joins two ports with no cable, from the "Bolt together" prompt. Null means they don't mate. */
export function boltPorts(doc: DiagramDoc, from: { nodeId: string; portId: string }, to: { nodeId: string; portId: string }): JointResult | null {
	const moved = doc.nodes.find((node) => node.id === from.nodeId);
	const target = doc.nodes.find((node) => node.id === to.nodeId);
	if (!moved || !target || !canJoin(moved, target)) return null;
	const family = jointFamily(moved) as JointFamily;
	return attachNodes(doc, { moved, target, family });
}
