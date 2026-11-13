import type { CatalogModel, CatalogPort, PaletteEntry } from '@/modules/catalog';
import {
	bakeBundles,
	bundleWires,
	formatWireSize,
	membersStillCoverSpine,
	naturalCorridor,
	portAnchor,
	connectWire,
	rerouteAround,
	rerouteAuto,
	settleAndBakeBundle,
	settleFuseOn
} from '@/modules/engine';
import { assignPorts } from './components';
import { closestOnPath } from './geometry';
import { assignCableTags, createNode, snapToGrid } from './operations';
import { canConnectPorts, type WirablePort } from './ports';
import { findPort, parallelKey, wirePath } from './routing';
import type { DiagramDoc, DiagramNode, DiagramWire, Point } from './types';
import rules from './wire-rules.json';

export const MAX_PARALLEL = 8;
const LOOM_REACH = 90;
const LOOM_REQUIRED = ['L', 'N', 'PE'];
const LOOM_OPTIONAL = ['L2', 'L3'];

const sameEnds = (a: DiagramWire, b: DiagramWire): boolean =>
	(a.sourceNodeId === b.sourceNodeId && a.sourcePortId === b.sourcePortId && a.targetNodeId === b.targetNodeId && a.targetPortId === b.targetPortId) ||
	(a.sourceNodeId === b.targetNodeId && a.sourcePortId === b.targetPortId && a.targetNodeId === b.sourceNodeId && a.targetPortId === b.sourcePortId);

const isParallelTo = (wire: DiagramWire) => (candidate: DiagramWire): boolean =>
	sameEnds(candidate, wire) || (wire.parallelGroupId != null && candidate.parallelGroupId === wire.parallelGroupId);

/** The conductors running alongside a wire, itself included, in a stable order. */
export function parallelMembers(doc: DiagramDoc, wireId: string): DiagramWire[] {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	if (!wire) return [];
	const key = parallelKey(wire);
	return doc.wires.filter((candidate) => parallelKey(candidate) === key).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function parallelCountOf(doc: DiagramDoc, wire: DiagramWire): number {
	return Math.max(parallelMembers(doc, wire.id).length, wire.parallelCount ?? 1);
}

/** Adds one more conductor alongside a wire. Automatic sizing shares the run's current between them. */
export function addParallelWire(doc: DiagramDoc, wireId: string): DiagramDoc {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	if (!wire) return doc;
	const parallelGroupId = wire.parallelGroupId ?? crypto.randomUUID();
	const wires = doc.wires.map((candidate) => (candidate.id === wire.id ? withGroup(candidate, parallelGroupId) : candidate));
	const copy = newConductor(wire, parallelGroupId);
	return rerouteAuto({ ...doc, wires: assignCableTags([...wires, copy]) });
}

function withGroup(wire: DiagramWire, parallelGroupId: string): DiagramWire {
	const { parallelCount: _count, ...rest } = wire;
	return { ...rest, parallelGroupId };
}

function newConductor(wire: DiagramWire, parallelGroupId: string): DiagramWire {
	const { parallelCount: _count, labelPosition: _position, cableTag: _tag, isAutoTagged: _tagged, ...rest } = wire;
	return { ...rest, id: crypto.randomUUID(), midpoints: [], routingMode: 'auto', parallelGroupId };
}

/** Sets how many conductors run between a wire's terminals, from 1 to 8. */
export function setParallelCount(doc: DiagramDoc, wireId: string, count: number): DiagramDoc {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	if (!wire) return doc;
	const target = Math.max(1, Math.min(MAX_PARALLEL, Math.floor(count)));
	const belongs = isParallelTo(wire);
	const members = doc.wires.filter(belongs);
	if (members.length === target) return doc;
	let wires = doc.wires;
	if (target > members.length) {
		const parallelGroupId = wire.parallelGroupId ?? crypto.randomUUID();
		wires = wires.map((candidate) => (belongs(candidate) ? withGroup(candidate, parallelGroupId) : candidate));
		for (let index = members.length; index < target; index++) wires = [...wires, newConductor(wire, parallelGroupId)];
		wires = assignCableTags(wires);
	} else {
		const removable = members.filter((member) => member.id !== wireId).sort((a, b) => (a.id < b.id ? 1 : -1));
		const removed = new Set(removable.slice(0, members.length - target).map((member) => member.id));
		wires = wires.filter((candidate) => !removed.has(candidate.id));
		if (target === 1) wires = wires.map((candidate) => (candidate.id === wireId ? withoutGroup(candidate) : candidate));
	}
	return rerouteAuto({ ...doc, wires });
}

function withoutGroup(wire: DiagramWire): DiagramWire {
	const { parallelGroupId: _group, parallelCount: _count, ...rest } = wire;
	return rest;
}

/** After wires are deleted, a conductor left on its own stops being part of a group, and looms close up. */
export function tidyAfterRemoval(doc: DiagramDoc, removed: DiagramWire[]): DiagramDoc {
	if (removed.length === 0) return doc;
	const groups = new Set(removed.flatMap((wire) => (wire.parallelGroupId ? [wire.parallelGroupId] : [])));
	const wires = groups.size === 0 ? doc.wires : doc.wires.map((wire) => {
		if (!wire.parallelGroupId || !groups.has(wire.parallelGroupId)) return wire;
		return doc.wires.filter((candidate) => candidate.parallelGroupId === wire.parallelGroupId).length === 1 ? withoutGroup(wire) : wire;
	});
	return removed.some((wire) => wire.bundleId) ? bakeBundles(withSpecsKept({ ...doc, wires }, removed)) : wires === doc.wires ? doc : { ...doc, wires };
}

// A bundle's description sits on one member. If that member was deleted, it moves to another.
function withSpecsKept(doc: DiagramDoc, removed: DiagramWire[]): DiagramDoc {
	let wires = doc.wires;
	for (const wire of removed) {
		if (!wire.bundleId || !wire.bundleSpec) continue;
		const heir = wires.find((candidate) => candidate.bundleId === wire.bundleId);
		if (heir && !heir.bundleSpec) {
			const { bundleSpec } = wire;
			wires = wires.map((candidate) => (candidate.id === heir.id ? { ...candidate, bundleSpec } : candidate));
		}
	}
	return wires === doc.wires ? doc : { ...doc, wires };
}

/** Gives a wire and the conductors alongside it a new route, reversed for any wired the other way round. */
export function setWireRoute(doc: DiagramDoc, wireId: string, midpoints: Point[], routingMode: DiagramWire['routingMode']): DiagramDoc {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	if (!wire) return doc;
	const key = parallelKey(wire);
	const reversed = [...midpoints].reverse();
	return {
		...doc,
		wires: doc.wires.map((candidate) => {
			if (candidate.id === wireId) return { ...candidate, midpoints, routingMode };
			if (parallelKey(candidate) !== key) return candidate;
			const isBackwards = candidate.sourceNodeId === wire.targetNodeId && candidate.sourcePortId === wire.targetPortId;
			return { ...candidate, midpoints: (isBackwards ? reversed : midpoints).map((point) => ({ ...point })), routingMode };
		})
	};
}

const NEARLY_ALIGNED = 2;
const BEND_DEPTH = 50;
const BEND_WIDTH = 30;

interface TaggedPoint extends Point {
	/** Index in the raw list of port, midpoints, port. */
	raw: number;
}

function withoutCollinear(points: TaggedPoint[]): TaggedPoint[] {
	const kept: TaggedPoint[] = [];
	points.forEach((point, index) => {
		const previous = kept[kept.length - 1];
		const next = points[index + 1];
		const inLineX = previous && next && Math.abs(previous.x - point.x) < NEARLY_ALIGNED && Math.abs(point.x - next.x) < NEARLY_ALIGNED;
		const inLineY = previous && next && Math.abs(previous.y - point.y) < NEARLY_ALIGNED && Math.abs(point.y - next.y) < NEARLY_ALIGNED;
		if (!inLineX && !inLineY) kept.push(point);
	});
	return kept;
}

/** A bend: a step standing 50 out from the wire, 30 wide, at the point nearest `at`. */
export function createWireBend(doc: DiagramDoc, wireId: string, at: Point): DiagramDoc | null {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	if (!wire) return null;
	const source = findPort(doc, wire.sourceNodeId, wire.sourcePortId);
	const target = findPort(doc, wire.targetNodeId, wire.targetPortId);
	if (!source || !target) return null;
	const raw = [portAnchor(source.node, source.port).point, ...wire.midpoints, portAnchor(target.node, target.port).point];
	const straight = withoutCollinear(raw.map((point, index) => ({ x: point.x, y: point.y, raw: index })));
	const cornered: TaggedPoint[] = [];
	for (const point of straight) {
		const previous = cornered[cornered.length - 1];
		if (previous && Math.abs(previous.x - point.x) > NEARLY_ALIGNED && Math.abs(previous.y - point.y) > NEARLY_ALIGNED) {
			cornered.push({ x: point.x, y: previous.y, raw: point.raw });
		}
		cornered.push(point);
	}
	const path = withoutCollinear(cornered);
	if (path.length < 2) return null;
	const best = closestOnPath(path, at);
	if (!best) return null;
	const start = path[best.index] as TaggedPoint;
	const end = path[best.index + 1] as TaggedPoint;
	const isHorizontal = Math.abs(start.y - end.y) < NEARLY_ALIGNED;
	const x = isHorizontal ? snapToGrid(best.point.x) : snapToGrid(start.x);
	const y = isHorizontal ? snapToGrid(start.y) : snapToGrid(best.point.y);
	const half = snapToGrid(BEND_WIDTH / 2);
	const insertAt = Math.max(0, Math.min(end.raw - 1, wire.midpoints.length));
	const added = isHorizontal
		? [{ x: x - half, y: snapToGrid(y + BEND_DEPTH) }, { x: x + half, y: snapToGrid(y + BEND_DEPTH) }]
		: [{ x: snapToGrid(x + BEND_DEPTH), y: y - half }, { x: snapToGrid(x + BEND_DEPTH), y: y + half }];
	const midpoints = [...wire.midpoints];
	midpoints.splice(insertAt, 0, ...added);
	return setWireRoute(doc, wireId, midpoints, 'manual');
}

/** A route's corner the user can drag: its position in the wire's drawn path. */
export function wireCorners(path: Point[]): { index: number; x: number; y: number }[] {
	return path.slice(1, -1).map((point, offset) => ({ index: offset + 1, x: point.x, y: point.y }));
}

/** Drags one corner, keeping the stretches either side of it straight. */
export function moveWireCorner(doc: DiagramDoc, wireId: string, pathIndex: number, position: Point): DiagramDoc {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	const path = wire && wirePath(doc, wire);
	if (!path || pathIndex < 1 || pathIndex > path.length - 2) return doc;
	const start = path[0] as Point;
	const end = path[path.length - 1] as Point;
	const midpoints = path.slice(1, -1).map((point) => ({ ...point }));
	const index = pathIndex - 1;
	const moved = midpoints[index] as Point;
	const before = index === 0 ? start : (midpoints[index - 1] as Point);
	const after = index === midpoints.length - 1 ? end : (midpoints[index + 1] as Point);
	const wasVerticalBefore = Math.abs(before.x - moved.x) < Math.abs(before.y - moved.y);
	const wasVerticalAfter = Math.abs(after.x - moved.x) < Math.abs(after.y - moved.y);
	moved.x = snapToGrid(position.x);
	moved.y = snapToGrid(position.y);
	const inserts: { at: number; point: Point }[] = [];
	const follow = (neighbourIndex: number | null, neighbour: Point, isVertical: boolean, insertAt: number): void => {
		if (isVertical) {
			if (Math.abs(neighbour.x - moved.x) < 1) return;
			if (neighbourIndex !== null) (midpoints[neighbourIndex] as Point).x = moved.x;
			else inserts.push({ at: insertAt, point: { x: moved.x, y: neighbour.y } });
		} else {
			if (Math.abs(neighbour.y - moved.y) < 1) return;
			if (neighbourIndex !== null) (midpoints[neighbourIndex] as Point).y = moved.y;
			else inserts.push({ at: insertAt, point: { x: neighbour.x, y: moved.y } });
		}
	};
	follow(index === 0 ? null : index - 1, before, wasVerticalBefore, 0);
	follow(index === midpoints.length - 1 ? null : index + 1, after, wasVerticalAfter, midpoints.length);
	inserts.sort((a, b) => b.at - a.at).forEach(({ at, point }) => midpoints.splice(at, 0, point));
	return setWireRoute(doc, wireId, midpoints, 'manual');
}

/** Straightens a wire. It keeps whichever routing mode it had. */
export function clearWireBends(doc: DiagramDoc, wireId: string): DiagramDoc {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	if (!wire) return doc;
	const next = setWireRoute(doc, wireId, [], wire.routingMode ?? 'auto');
	return wire.bundleId ? rerouteAround(next, [wire.sourceNodeId, wire.targetNodeId]) : next;
}

/** How many corners a wire has been given, for "Straighten". */
export function bendCount(doc: DiagramDoc, wire: DiagramWire): number {
	if (wire.midpoints.length === 0) return 0;
	const path = wirePath(doc, wire);
	if (!path) return wire.midpoints.length;
	return Math.max(0, path.length - 2);
}

// Connecting L, N and E as a loom ------------------------------------------------

export interface LoomLeg {
	kind: string;
	sourcePortId: string;
	targetPortId: string;
}

function nearestFreePort(doc: DiagramDoc, node: DiagramNode, type: string, fromPortId: string): string | null {
	const from = node.ports.find((port) => port.id === fromPortId);
	if (!from) return null;
	const origin = portAnchor(node, from).point;
	let best: { id: string; distance: number } | null = null;
	for (const port of node.ports) {
		if ((port as WirablePort).custom || normalisedAc(port.type) !== type) continue;
		const isWired = doc.wires.some(
			(wire) => (wire.sourceNodeId === node.id && wire.sourcePortId === port.id) || (wire.targetNodeId === node.id && wire.targetPortId === port.id)
		);
		if (isWired) continue;
		const point = portAnchor(node, port).point;
		const distance = Math.hypot(point.x - origin.x, point.y - origin.y);
		if (distance <= LOOM_REACH && (!best || distance < best.distance)) best = { id: port.id, distance };
	}
	return best?.id ?? null;
}

const normalisedAc = (type: string): string => (type === 'L1' ? 'L' : type);

/** The other AC conductors a just-drawn wire could bring along. Null if there's no complete set. */
export function acLoomLegs(doc: DiagramDoc, wire: DiagramWire): LoomLeg[] | null {
	if (wire.sourceNodeId === wire.targetNodeId || wire.bundleId) return null;
	const source = findPort(doc, wire.sourceNodeId, wire.sourcePortId);
	const target = findPort(doc, wire.targetNodeId, wire.targetPortId);
	if (!source || !target) return null;
	const type = normalisedAc(source.port.type);
	const isExact = normalisedAc(source.port.type) === normalisedAc(target.port.type);
	if (!isExact || (!LOOM_REQUIRED.includes(type) && !LOOM_OPTIONAL.includes(type))) return null;
	const legFor = (kind: string): LoomLeg | null => {
		const sourcePortId = nearestFreePort(doc, source.node, kind, wire.sourcePortId);
		const targetPortId = nearestFreePort(doc, target.node, kind, wire.targetPortId);
		if (!sourcePortId || !targetPortId) return null;
		const left = source.node.ports.find((port) => port.id === sourcePortId) as CatalogPort;
		const right = target.node.ports.find((port) => port.id === targetPortId) as CatalogPort;
		return canConnectPorts(left, right, source.node, target.node) ? { kind, sourcePortId, targetPortId } : null;
	};
	const legs: LoomLeg[] = [];
	for (const kind of LOOM_REQUIRED) {
		if (kind === type) continue;
		const leg = legFor(kind);
		if (!leg) return null;
		legs.push(leg);
	}
	for (const kind of LOOM_OPTIONAL) {
		if (kind === type) continue;
		const leg = legFor(kind);
		if (leg) legs.push(leg);
	}
	return legs.length >= 2 ? legs : null;
}

/** Wires the rest of an AC set alongside a wire and bundles them. `bundled` says whether they'd share a run. */
export function connectAcLoom(doc: DiagramDoc, wireId: string): { doc: DiagramDoc; bundled: boolean } | null {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	const legs = wire && acLoomLegs(doc, wire);
	if (!wire || !legs) return null;
	let next = doc;
	const ids = [wire.id];
	for (const leg of legs) {
		const added: DiagramWire = {
			id: crypto.randomUUID(),
			sourceNodeId: wire.sourceNodeId,
			sourcePortId: leg.sourcePortId,
			targetNodeId: wire.targetNodeId,
			targetPortId: leg.targetPortId,
			midpoints: [],
			routingMode: 'auto'
		};
		ids.push(added.id);
		next = connectWire(next, added);
		next = { ...next, wires: assignCableTags(next.wires) };
	}
	const bundled = bundleWires(next, ids);
	return { doc: bundled ?? next, bundled: !!bundled };
}

// Splicing a part into a wire ---------------------------------------------------

export type SpliceTab = 'fuse' | 'switch' | 'connector';

export interface SpliceOption {
	key: string;
	paletteId: string;
	label: string;
	description?: string;
	brand?: string;
	dataOverrides?: Record<string, unknown>;
}

/** The kind of circuit a wire belongs to, for offering parts that suit it. */
function conductorDomain(type: string | undefined): string {
	if (!type) return 'ANY';
	if (type === 'NMEA2000') return 'NMEA';
	const family = (rules.family as Record<string, string>)[type];
	if (family === 'DC') return type === 'PV+' || type === 'PV-' ? 'PV' : 'DC';
	if (family === 'AC') return 'AC';
	return family === 'EARTH' ? 'GND' : 'ANY';
}

const entryDomains = (entry: PaletteEntry): string[] => {
	const domains = new Set(entry.ports.map((port) => conductorDomain(port.type === 'OPEN' ? undefined : port.type)).filter((domain) => domain !== 'ANY'));
	return domains.size === 0 ? ['ANY'] : [...domains];
};

/** What to offer for a wire on each tab of the "Insert into wire" dialog. */
export function spliceOptions(palette: PaletteEntry[], wireType: string | undefined): Record<SpliceTab, SpliceOption[]> {
	const domain = conductorDomain(wireType);
	const known = new Set(palette.map((entry) => entry.id));
	const suits = (domains: string[]): boolean => domain === 'ANY' || domains.includes(domain) || domains.includes('ANY');
	const ofTypes = (types: string[]): SpliceOption[] =>
		palette
			.filter((entry) => types.includes(entry.type) && suits(entryDomains(entry)))
			.map((entry) => ({ key: entry.id, paletteId: entry.id, label: entry.label, brand: entry.brand }));
	const isPv = domain === 'PV';
	return {
		fuse: ofTypes(rules.splice.fuseTypes),
		switch: ofTypes(rules.splice.switchTypes),
		connector: (rules.splice.connectors as { paletteId: string; label: string; description?: string; dataOverrides?: Record<string, unknown>; domains: string[]; requirePolarity?: string }[])
			.filter((option) => known.has(option.paletteId) && suits(option.domains) && !(option.requirePolarity && wireType && (isPv || option.requirePolarity !== wireType)))
			.map((option) => ({
				key: option.label,
				paletteId: option.paletteId,
				label: option.label,
				...(option.description ? { description: option.description } : {}),
				...(option.dataOverrides ? { dataOverrides: option.dataOverrides } : {})
			}))
	};
}

export type SpliceResult = { ok: true; doc: DiagramDoc; nodeId: string; wireIds: [string, string]; droppedWires: number } | { ok: false; reason: string };

const PLACEHOLDER_SIZE = 40;
const FUSE_TYPES = new Set(['fuse', 'mcb', 'mcb-double', 'rcd']);
const QUARTER_TURNS = [0, 90, 180, 270];
const STUD_CLEARANCE = 45;

const normalQuarter = (degrees: number): number => (Math.round((((degrees % 360) + 360) % 360) / 90) * 90) % 360;

/** The new part's orientation and terminals: the turn and flip that suit the wires best. */
function fitToWires(doc: DiagramDoc, placeholder: DiagramNode, part: DiagramNode, rotation: number) {
	const trial = (turned: number, flipped: boolean): DiagramNode => {
		const { flipHorizontal: _flip, ...data } = part.data;
		return { ...part, data: { ...data, rotation: turned, ...(flipped ? { flipHorizontal: true } : {}) } };
	};
	let best = { node: trial(rotation, false), ...assignPorts(doc, placeholder, trial(rotation, false), false) };
	for (const flipped of [false, true]) {
		for (const turn of QUARTER_TURNS) {
			const node = trial((rotation + turn) % 360, flipped);
			const attempt = assignPorts(doc, placeholder, node, false);
			if (attempt.total > best.total) best = { node, ...attempt };
		}
	}
	return best;
}

/** Terminals with no type of their own take what's wired to them, then what most of the others carry. */
function typedPorts(ports: CatalogPort[], assignments: Map<string, string>, conductor: string): CatalogPort[] {
	const wired = new Set(assignments.values());
	const given = ports.map((port) => (port.type === 'OPEN' && wired.has(port.id) && conductor !== 'OPEN' ? { ...port, type: conductor } : port));
	const counts = new Map<string, number>();
	for (const port of given) if (port.type !== 'OPEN') counts.set(port.type, (counts.get(port.type) ?? 0) + 1);
	const common = [...counts.entries()].reduce<[string, number] | null>((top, entry) => (!top || entry[1] > top[1] ? entry : top), null)?.[0];
	const filled = common ? given.map((port) => (port.type === 'OPEN' ? { ...port, type: common } : port)) : given;
	const types = new Set(filled.map((port) => port.type));
	return conductor !== 'OPEN' && types.size === 1 && !types.has(conductor) ? filled.map((port) => ({ ...port, type: conductor })) : filled;
}

/** A part with all its terminals on one edge sits with them on the wire, standing clear of it if they face sideways. */
function seatOneSidedPart(doc: DiagramDoc, nodeId: string, at: Point, rotation: number): DiagramDoc {
	const node = doc.nodes.find((candidate) => candidate.id === nodeId);
	if (!node || node.ports.length < 2 || new Set(node.ports.map((port) => port.side)).size !== 1) return doc;
	const anchors = node.ports.map((port) => portAnchor(node, port));
	const middle = {
		x: anchors.reduce((sum, anchor) => sum + anchor.point.x, 0) / anchors.length,
		y: anchors.reduce((sum, anchor) => sum + anchor.point.y, 0) / anchors.length
	};
	const facing = (anchors[0] as (typeof anchors)[number]).normal;
	const along = rotation % 180 === 0 ? { x: 1, y: 0 } : { x: 0, y: 1 };
	const clearance = Math.abs(facing.x * along.x + facing.y * along.y) < 0.5 ? STUD_CLEARANCE : 0;
	const dx = at.x - facing.x * clearance - middle.x;
	const dy = at.y - facing.y * clearance - middle.y;
	if (Math.hypot(dx, dy) <= 0.5) return doc;
	const moved = { ...node, x: snapToGrid(node.x + dx), y: snapToGrid(node.y + dy) };
	return rerouteAround({ ...doc, nodes: doc.nodes.map((candidate) => (candidate.id === nodeId ? moved : candidate)) }, [nodeId]);
}

/**
 * Splits a wire around a new part, in two steps: a bare connector
 * goes in where the wire was tapped, turned along it and carrying its conductor, then the part
 * takes that connector's place and its wires, turned and flipped to suit them. A fuse or breaker
 * is sized straight away from what it now protects.
 */
export function spliceIntoWire(doc: DiagramDoc, wireId: string, entry: PaletteEntry, at: Point, overrides?: Record<string, unknown>): SpliceResult {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	const source = wire && findPort(doc, wire.sourceNodeId, wire.sourcePortId);
	const target = wire && findPort(doc, wire.targetNodeId, wire.targetPortId);
	const path = wire && wirePath(doc, wire);
	if (!wire || !source || !target || !path) return { ok: false, reason: 'That wire no longer exists.' };
	const hit = closestOnPath(path, at);
	if (!hit) return { ok: false, reason: 'That point is not on the wire.' };
	const segmentStart = path[hit.index] as Point;
	const segmentEnd = path[hit.index + 1] as Point;
	const rotation = normalQuarter((Math.atan2(segmentEnd.y - segmentStart.y, segmentEnd.x - segmentStart.x) * 180) / Math.PI);
	const conductor = source.port.type;

	const placed = createNode(entry, hit.point);
	const { width, height, ...overrideData } = overrides ?? {};
	const partWidth = typeof width === 'number' ? width : placed.width;
	const partHeight = typeof height === 'number' ? height : placed.height;

	const inId = crypto.randomUUID();
	const outId = crypto.randomUUID();
	const placeholderX = snapToGrid(hit.point.x - PLACEHOLDER_SIZE / 2);
	const placeholderY = snapToGrid(hit.point.y - PLACEHOLDER_SIZE / 2);
	const placeholder: DiagramNode = {
		...placed,
		x: placeholderX,
		y: placeholderY,
		width: PLACEHOLDER_SIZE,
		height: PLACEHOLDER_SIZE,
		ports: [
			{ id: inId, type: conductor, side: 'left', offset: 0.5 } as CatalogPort,
			{ id: outId, type: conductor, side: 'right', offset: 0.5 } as CatalogPort
		],
		data: { rotation }
	};
	const { wireLength: _length, wireLengthUnit: _unit, isSegmentLength: _segment, parallelGroupId: _group, ...kept } = wire;
	const { cableTag: _tag, isAutoTagged: _tagged, ...untagged } = kept;
	const inner = path.slice(1, -1);
	const toPart: DiagramWire = { ...kept, id: crypto.randomUUID(), targetNodeId: placed.id, targetPortId: inId, midpoints: inner.slice(0, hit.index), routingMode: 'auto' };
	const fromPart: DiagramWire = { ...untagged, id: crypto.randomUUID(), sourceNodeId: placed.id, sourcePortId: outId, midpoints: inner.slice(hit.index), routingMode: 'auto' };
	const split: DiagramDoc = {
		...doc,
		nodes: [...doc.nodes, placeholder],
		wires: assignCableTags([...doc.wires.filter((candidate) => candidate.id !== wireId), toPart, fromPart])
	};

	const centre = { x: placeholderX + PLACEHOLDER_SIZE / 2, y: placeholderY + PLACEHOLDER_SIZE / 2 };
	const part: DiagramNode = {
		...placed,
		x: snapToGrid(centre.x - partWidth / 2),
		y: snapToGrid(centre.y - partHeight / 2),
		width: partWidth,
		height: partHeight,
		data: { ...placed.data, ...overrideData }
	};
	const { node: fitted, assignments } = fitToWires(split, placeholder, part, rotation);
	// A part short of terminals still goes in: it's swapped for the placeholder, dropping the wires it has no room for.
	const firstPort = fitted.ports[0]?.id ?? null;
	const inPort = assignments.get(inId) ?? firstPort;
	const assignedOut = assignments.get(outId) ?? firstPort;
	const outPort = assignedOut === inPort ? null : assignedOut;
	const node: DiagramNode = { ...fitted, ports: typedPorts(fitted.ports, new Map([...(inPort ? [[inId, inPort] as const] : []), ...(outPort ? [[outId, outPort] as const] : [])]), conductor) };
	const joined: DiagramDoc = {
		...split,
		nodes: split.nodes.map((candidate) => (candidate.id === node.id ? node : candidate)),
		wires: split.wires.flatMap((candidate) => {
			if (candidate.id === toPart.id) return inPort ? [{ ...candidate, targetPortId: inPort }] : [];
			if (candidate.id === fromPart.id) return outPort ? [{ ...candidate, sourcePortId: outPort }] : [];
			return [candidate];
		})
	};
	const seated = seatOneSidedPart(rerouteAround(joined, [node.id]), node.id, hit.point, rotation);
	return { ok: true, droppedWires: (inPort ? 0 : 1) + (outPort ? 0 : 1), doc: FUSE_TYPES.has(entry.type) ? settleFuseOn(seated, node.id) : seated, nodeId: node.id, wireIds: [toPart.id, fromPart.id] };
}

/** Which stretch of a wire a point falls on, for splicing there. */
export const wireHitAt = (doc: DiagramDoc, wire: DiagramWire, at: Point): Point | null => {
	const path = wirePath(doc, wire);
	return path ? (closestOnPath(path, at)?.point ?? null) : null;
};

// Bundles -----------------------------------------------------------------------

export interface BundleSpec {
	spine: Point[];
	label?: string;
	labelShowsSizes?: boolean;
	labelFontSize?: number;
	/** How far along the spine the loom's chip sits, from 0 to 1. */
	labelPosition?: number;
	tieSpacing?: number;
	bakedKey?: unknown;
}

export interface BundleMember {
	key: string;
	wires: DiagramWire[];
	lead: DiagramWire;
}

export interface Bundle {
	id: string;
	spec: BundleSpec;
	members: BundleMember[];
	wireIds: string[];
	tieSpacing: number;
}

/** Every bundle in a diagram. One with a broken description or fewer than two cables doesn't count. */
export function bundlesOf(doc: DiagramDoc): Map<string, Bundle> {
	const groups = new Map<string, DiagramWire[]>();
	for (const wire of doc.wires) {
		if (wire.bundleId) groups.set(wire.bundleId, [...(groups.get(wire.bundleId) ?? []), wire]);
	}
	const bundles = new Map<string, Bundle>();
	for (const [id, wires] of groups) {
		const spec = wires.find((wire) => wire.bundleSpec)?.bundleSpec as BundleSpec | undefined;
		if (!spec || !Array.isArray(spec.spine) || spec.spine.length < 2) continue;
		const byCable = new Map<string, DiagramWire[]>();
		for (const wire of wires) byCable.set(parallelKey(wire), [...(byCable.get(parallelKey(wire)) ?? []), wire]);
		if (byCable.size < 2) continue;
		const members = [...byCable].map(([key, cables]) => ({ key, wires: cables, lead: cables[0] as DiagramWire }));
		members.sort((a, b) => (a.lead.bundleOrder ?? 0) - (b.lead.bundleOrder ?? 0));
		bundles.set(id, { id, spec, members, wireIds: wires.map((wire) => wire.id), tieSpacing: spec.tieSpacing ?? rules.drawing.defaultTieSpacing });
	}
	return bundles;
}

/** The cable sizes printed on a loom's chip. */
export function bundleSizeText(bundle: Bundle): string {
	const sized = bundle.members.filter((member) => member.lead.wireSize);
	if (sized.length === 0) return '';
	const texts = sized.map((member) => formatWireSize(member.lead.wireSize as number, member.lead.wireSizeUnit ?? 'mm2'));
	if (new Set(texts).size === 1) {
		const count = sized.reduce((sum, member) => sum + member.wires.length, 0);
		return `${count > 1 ? `${count} × ` : ''}${texts[0]}`;
	}
	return sized.map((member, index) => `${member.wires.length > 1 ? `${member.wires.length} × ` : ''}${texts[index] as string}`).join(', ');
}

export interface BundleChipRow {
	/** The cable this row is about, whose colour it shows. Null when one size speaks for all of them. */
	wireId: string | null;
	text: string;
}

/** A loom's chip: its name above, and one row per size with a swatch when they differ. */
export function bundleChipRows(bundle: Bundle): { label?: string; rows: BundleChipRow[] } {
	const label = bundle.spec.label?.trim() || undefined;
	if (label && !bundle.spec.labelShowsSizes) return { label, rows: [] };
	const sized = bundle.members.filter((member) => member.lead.wireSize);
	if (sized.length === 0) return { ...(label ? { label } : {}), rows: [] };
	const texts = sized.map((member) => formatWireSize(member.lead.wireSize as number, member.lead.wireSizeUnit ?? 'mm2'));
	if (new Set(texts).size === 1) {
		const count = sized.reduce((sum, member) => sum + member.wires.length, 0);
		return { ...(label ? { label } : {}), rows: [{ wireId: null, text: `${count > 1 ? `${count} × ` : ''}${texts[0] as string}` }] };
	}
	return { ...(label ? { label } : {}), rows: sized.map((member, index) => ({ wireId: member.lead.id, text: `${member.wires.length > 1 ? `${member.wires.length} × ` : ''}${texts[index] as string}` })) };
}

const CHIP_TEXT_WIDTH = 0.62;

/** How a loom's chip is laid out around its middle. The canvas and the exports both use this. */
export function bundleChipLayout(chip: { label?: string; rows: BundleChipRow[] }, fontSize: number) {
	const rowHeight = fontSize + 5;
	const swatch = { width: 10, height: 3.5, radius: 1.5, gap: 5 };
	const padding = { x: 6, y: 4 };
	const titleSize = fontSize + 1;
	const titleHeight = chip.label ? titleSize + 3 : 0;
	const hasSwatches = chip.rows.some((row) => row.wireId !== null);
	const textWidth = (text: string, size: number) => text.length * size * CHIP_TEXT_WIDTH;
	const rowsWidth = (hasSwatches ? swatch.width + swatch.gap : 0) + (chip.rows.length > 0 ? Math.max(...chip.rows.map((row) => textWidth(row.text, fontSize))) : 0);
	const width = Math.max(rowsWidth, chip.label ? textWidth(chip.label, titleSize) : 0) + padding.x * 2;
	const height = titleHeight + chip.rows.length * rowHeight + padding.y * 2;
	return {
		width,
		height,
		titleSize,
		titleY: -height / 2 + padding.y + titleSize / 2,
		rows: chip.rows.map((row, index) => {
			const textOwn = textWidth(row.text, fontSize);
			const y = -height / 2 + padding.y + titleHeight + rowHeight * index + rowHeight / 2;
			return { ...row, y, swatchX: -width / 2 + padding.x, textX: hasSwatches ? -width / 2 + padding.x + swatch.width + swatch.gap : -textOwn / 2 };
		}),
		swatch
	};
}

/** What a loom's chip says, if anything. */
export function bundleChipText(bundle: Bundle): string {
	const custom = bundle.spec.label?.trim();
	const sizes = bundleSizeText(bundle);
	if (!custom) return sizes;
	return bundle.spec.labelShowsSizes && sizes ? `${custom} · ${sizes}` : custom;
}

const CHIP_PREFERS_HORIZONTAL_FROM = 160;

/** Where a loom's chip sits and whether it turns with a vertical stretch. Unplaced, it takes the middle of the longest stretch, preferring a long horizontal one. */
export function bundleChipSpot(spine: Point[], labelPosition: number | undefined): (Point & { vertical: boolean }) | null {
	const isVertical = (from: Point, to: Point): boolean => Math.abs(to.y - from.y) > Math.abs(to.x - from.x);
	if (labelPosition != null && Number.isFinite(labelPosition) && lengthOf(spine) > 0) {
		let left = Math.max(0, Math.min(1, labelPosition)) * lengthOf(spine);
		for (let index = 0; index + 1 < spine.length; index++) {
			const from = spine[index] as Point;
			const to = spine[index + 1] as Point;
			const length = Math.hypot(to.x - from.x, to.y - from.y);
			if (length <= 0) continue;
			if (left <= length || index === spine.length - 2) {
				const share = Math.max(0, Math.min(1, left / length));
				return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, vertical: isVertical(from, to) };
			}
			left -= length;
		}
	}
	const stretches = spine.slice(0, -1).map((from, index) => {
		const to = spine[index + 1] as Point;
		return { from, to, length: Math.hypot(to.x - from.x, to.y - from.y) };
	});
	const longestOf = (list: typeof stretches) => list.reduce<(typeof stretches)[number] | undefined>((best, stretch) => (!best || stretch.length > best.length ? stretch : best), undefined);
	const flat = longestOf(stretches.filter((stretch) => Math.abs(stretch.to.y - stretch.from.y) < 0.5));
	const chosen = flat && flat.length >= CHIP_PREFERS_HORIZONTAL_FROM ? flat : longestOf(stretches);
	if (!chosen || chosen.length <= 0) return null;
	return { x: (chosen.from.x + chosen.to.x) / 2, y: (chosen.from.y + chosen.to.y) / 2, vertical: isVertical(chosen.from, chosen.to) };
}

const SEGMENT_HANDLE_MIN = 24;
const SEGMENT_HANDLE_CLEARANCE = 14;

/** Where a stretch's handle goes: its middle, or the longer side of the chip if the chip is on it. None if there isn't the room. */
export function bundleSegmentHandle(from: Point, to: Point, chip: { x: number; y: number; length: number } | null): Point | null {
	const isHorizontal = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);
	const low = isHorizontal ? Math.min(from.x, to.x) : Math.min(from.y, to.y);
	const high = isHorizontal ? Math.max(from.x, to.x) : Math.max(from.y, to.y);
	if (high - low <= SEGMENT_HANDLE_MIN) return null;
	let along = (low + high) / 2;
	if (chip) {
		const chipAlong = isHorizontal ? chip.x : chip.y;
		const chipAcross = isHorizontal ? chip.y : chip.x;
		const reach = chip.length / 2 + SEGMENT_HANDLE_CLEARANCE;
		if (Math.abs(chipAcross - (isHorizontal ? from.y : from.x)) < 2 && chipAlong + reach > low && chipAlong - reach < high) {
			const before = chipAlong - reach - low;
			const after = high - (chipAlong + reach);
			if (Math.max(before, after) < SEGMENT_HANDLE_MIN) return null;
			along = before >= after ? low + before / 2 : high - after / 2;
		}
	}
	return isHorizontal ? { x: along, y: from.y } : { x: from.x, y: along };
}

/** A bundled cable's size goes on the loom's chip, not its own label, unless its label has been placed by hand. */
export function isLabelledByBundle(wire: DiagramWire, bundles: Map<string, Bundle>): boolean {
	if (!wire.bundleId || wire.labelPosition != null) return false;
	const bundle = bundles.get(wire.bundleId);
	return !!bundle && bundleChipText(bundle) !== '';
}

/** A loom's half-width on the page, from how many cables it carries. */
export const bundleHalfWidth = (bundle: Bundle): number => 5 + bundle.members.length * 2;

/** Ties spaced along a bundle's spine, across the width of its cables. */
export function bundleTies(spine: Point[], spacing: number, halfWidth: number): [Point, Point][] {
	const ties: [Point, Point][] = [];
	let travelled = spacing / 2;
	for (let index = 0; index + 1 < spine.length; index++) {
		const start = spine[index] as Point;
		const end = spine[index + 1] as Point;
		const length = Math.hypot(end.x - start.x, end.y - start.y);
		if (length < 1e-6) continue;
		const across = { x: -(end.y - start.y) / length, y: (end.x - start.x) / length };
		while (travelled <= length) {
			const x = start.x + ((end.x - start.x) / length) * travelled;
			const y = start.y + ((end.y - start.y) / length) * travelled;
			ties.push([
				{ x: x - across.x * halfWidth, y: y - across.y * halfWidth },
				{ x: x + across.x * halfWidth, y: y + across.y * halfWidth }
			]);
			travelled += spacing;
		}
		travelled -= length;
	}
	return ties;
}

const lengthOf = (points: Point[]): number => {
	let total = 0;
	for (let index = 0; index + 1 < points.length; index++) {
		const start = points[index] as Point;
		const end = points[index + 1] as Point;
		total += Math.hypot(end.x - start.x, end.y - start.y);
	}
	return total;
};

function arcAtPoint(path: Point[], at: Point): number {
	let best = 0;
	let bestDistance = Infinity;
	let travelled = 0;
	for (let index = 0; index + 1 < path.length; index++) {
		const start = path[index] as Point;
		const end = path[index + 1] as Point;
		const dx = end.x - start.x;
		const dy = end.y - start.y;
		const squared = dx * dx + dy * dy;
		const length = Math.sqrt(squared);
		const along = squared < 1e-6 ? 0 : Math.max(0, Math.min(1, ((at.x - start.x) * dx + (at.y - start.y) * dy) / squared));
		const distance = Math.hypot(start.x + dx * along - at.x, start.y + dy * along - at.y);
		if (distance < bestDistance) {
			bestDistance = distance;
			best = travelled + length * along;
		}
		travelled += length;
	}
	return best;
}

function pointAtArc(path: Point[], arc: number): Point {
	let travelled = 0;
	for (let index = 0; index + 1 < path.length; index++) {
		const start = path[index] as Point;
		const end = path[index + 1] as Point;
		const length = Math.hypot(end.x - start.x, end.y - start.y);
		if (travelled + length >= arc || index === path.length - 2) {
			const along = length < 1e-6 ? 0 : Math.max(0, Math.min(1, (arc - travelled) / length));
			return { x: start.x + (end.x - start.x) * along, y: start.y + (end.y - start.y) * along };
		}
		travelled += length;
	}
	return path[path.length - 1] as Point;
}

function subPath(path: Point[], from: number, to: number): Point[] {
	const low = Math.max(0, Math.min(from, to));
	const high = Math.min(lengthOf(path), Math.max(from, to));
	const points = [pointAtArc(path, low)];
	let travelled = 0;
	for (let index = 0; index + 1 < path.length; index++) {
		const start = path[index] as Point;
		const end = path[index + 1] as Point;
		const reached = travelled + Math.hypot(end.x - start.x, end.y - start.y);
		if (reached > low && reached < high) points.push({ ...end });
		travelled = reached;
	}
	points.push(pointAtArc(path, high));
	return points;
}

function bends(path: Point[]): number {
	let count = 0;
	for (let index = 1; index + 1 < path.length; index++) {
		const a = path[index - 1] as Point;
		const b = path[index] as Point;
		const c = path[index + 1] as Point;
		const isStraight = (Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5) || (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5);
		if (!isStraight) count++;
	}
	return count;
}

const MIN_SPAN = 20;
const SPAN_DETOUR = 20;

function withSpine(doc: DiagramDoc, bundleId: string, spine: Point[]): DiagramDoc {
	const wires = doc.wires.map((wire) => {
		if (wire.bundleId !== bundleId || !wire.bundleSpec) return wire;
		const { bakedKey: _baked, ...spec } = wire.bundleSpec as BundleSpec;
		return { ...wire, bundleSpec: { ...spec, spine } };
	});
	return settleAndBakeBundle({ ...doc, wires }, bundleId, { placed: true });
}

// A change to a bundle has to leave its cables following it, no longer or more bent than before.
function isValidBundle(before: DiagramDoc, next: DiagramDoc, bundleId: string, detour?: number): boolean {
	if (!bundlesOf(next).has(bundleId) || !membersStillCoverSpine(next, bundleId)) return false;
	for (const wire of next.wires) {
		if (wire.bundleId !== bundleId) continue;
		const earlier = before.wires.find((candidate) => candidate.id === wire.id);
		const after = wirePath(next, wire);
		const was = earlier && wirePath(before, earlier);
		if (!after || !was) continue;
		if (bends(after) > bends(was)) return false;
		if (detour !== undefined && lengthOf(after) > lengthOf(was) + detour) return false;
	}
	return true;
}

/** Slides one stretch of a bundle sideways, stopping short at the nearest place its cables still follow. */
export function moveBundleSegment(doc: DiagramDoc, bundleId: string, segmentIndex: number, position: number): DiagramDoc {
	const bundle = bundlesOf(doc).get(bundleId);
	if (!bundle) return doc;
	const { spine } = bundle.spec;
	if (segmentIndex < 0 || segmentIndex >= spine.length - 1) return doc;
	const start = spine[segmentIndex] as Point;
	const end = spine[segmentIndex + 1] as Point;
	const isHorizontal = Math.abs(end.x - start.x) >= Math.abs(end.y - start.y);
	const was = isHorizontal ? start.y : start.x;
	const spacing = 5;
	const gap = Math.abs(position - was);
	const back = Math.sign(was - position);
	const tries = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20].map((step) => step * spacing);
	for (const fraction of [0.5, 0.75]) tries.push(Math.round((gap * fraction) / spacing) * spacing);
	for (const step of [...new Set(tries)].filter((value) => value < gap).sort((a, b) => a - b)) {
		const value = position + back * step;
		const moved = spine.map((point, index) =>
			index !== segmentIndex && index !== segmentIndex + 1 ? { ...point } : isHorizontal ? { x: point.x, y: value } : { x: value, y: point.y }
		);
		const next = withSpine(doc, bundleId, moved);
		if (isValidBundle(doc, next, bundleId)) return next;
	}
	return doc;
}

/** The stretch a bundle's ends can slide along, worked out once as a drag starts. */
export function bundleCorridor(doc: DiagramDoc, bundleId: string): Point[] | null {
	const bundle = bundlesOf(doc).get(bundleId);
	if (!bundle || bundle.spec.spine.length < 2) return null;
	const corridor = naturalCorridor(doc, bundleId, bundle.spec.spine, bundle.members.map((member) => member.lead.id));
	return corridor && corridor.length >= 2 ? corridor : null;
}

/** What a bundle's spine looks like mid-drag: the end follows the corridor, never closer to the other end than a bundle can be. */
export function bundleSpanPreview(corridor: Point[], spine: Point[], end: 'start' | 'end', to: Point): Point[] | null {
	const fixed = arcAtPoint(corridor, end === 'start' ? (spine[spine.length - 1] as Point) : (spine[0] as Point));
	const wanted = arcAtPoint(corridor, to);
	const piece =
		end === 'start'
			? subPath(corridor, Math.max(0, Math.min(wanted, fixed - MIN_SPAN)), fixed)
			: subPath(corridor, fixed, Math.min(lengthOf(corridor), Math.max(wanted, fixed + MIN_SPAN)));
	return piece.length >= 2 ? piece : null;
}

/** Drags one end of a bundle along the stretch its cables travel together. */
export function moveBundleSpan(doc: DiagramDoc, bundleId: string, end: 'start' | 'end', to: Point): DiagramDoc {
	const bundle = bundlesOf(doc).get(bundleId);
	if (!bundle) return doc;
	const { spine } = bundle.spec;
	if (spine.length < 2) return doc;
	const corridor = naturalCorridor(doc, bundleId, spine, bundle.members.map((member) => member.lead.id));
	if (!corridor || corridor.length < 2) return doc;
	const total = lengthOf(corridor);
	const fixed = arcAtPoint(corridor, end === 'start' ? (spine[spine.length - 1] as Point) : (spine[0] as Point));
	const wanted = arcAtPoint(corridor, to);
	const goal = end === 'start' ? Math.max(0, Math.min(wanted, fixed - MIN_SPAN)) : Math.min(total, Math.max(wanted, fixed + MIN_SPAN));
	const heading = (points: Point[]): Point => ({
		x: (points[points.length - 1] as Point).x - (points[0] as Point).x,
		y: (points[points.length - 1] as Point).y - (points[0] as Point).y
	});
	const direction = heading(spine);
	const attempt = (arc: number): DiagramDoc | null => {
		const piece = end === 'start' ? subPath(corridor, arc, fixed) : subPath(corridor, fixed, arc);
		if (piece.length < 2 || lengthOf(piece) < MIN_SPAN - 0.5) return null;
		const way = heading(piece);
		const ordered = direction.x * way.x + direction.y * way.y < 0 ? [...piece].reverse() : piece;
		const next = withSpine(doc, bundleId, ordered);
		return isValidBundle(doc, next, bundleId, SPAN_DETOUR) ? next : null;
	};
	const current = arcAtPoint(corridor, end === 'start' ? (spine[0] as Point) : (spine[spine.length - 1] as Point));
	const back = Math.sign(current - goal);
	const distance = Math.abs(current - goal);
	const tries = [0, 5, 10, 15, 20, 30, 40, 60, 80].filter((step) => step < distance);
	for (const fraction of [0.25, 0.5, 0.75]) if (distance * fraction > 80) tries.push(distance * fraction);
	for (const step of tries) {
		const next = attempt(goal + back * step);
		if (next) return next;
	}
	return doc;
}

export function updateBundleSpec(doc: DiagramDoc, bundleId: string, patch: { [Key in keyof BundleSpec]?: BundleSpec[Key] | undefined }): DiagramDoc {
	return {
		...doc,
		wires: doc.wires.map((wire) => {
			if (wire.bundleId !== bundleId || !wire.bundleSpec) return wire;
			const merged = { ...(wire.bundleSpec as BundleSpec), ...patch };
			return { ...wire, bundleSpec: Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined)) };
		})
	};
}

export const setBundleTieSpacing = (doc: DiagramDoc, bundleId: string, tieSpacing: number): DiagramDoc => updateBundleSpec(doc, bundleId, { tieSpacing });

/** Takes a cable (with any conductors alongside it) out of its bundle. If one cable is left, the bundle goes. */
export function removeFromBundle(doc: DiagramDoc, wireId: string): DiagramDoc {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	if (!wire?.bundleId) return doc;
	const bundleId = wire.bundleId;
	const key = parallelKey(wire);
	const leaving = doc.wires.filter((candidate) => parallelKey(candidate) === key);
	const leavingIds = new Set(leaving.map((candidate) => candidate.id));
	const heirSpec = doc.wires.find((candidate) => candidate.bundleId === bundleId && candidate.bundleSpec)?.bundleSpec;
	let wires = doc.wires.map((candidate) => {
		if (!leavingIds.has(candidate.id)) return candidate;
		const { bundleId: _bundle, bundleOrder: _order, bundleSpec: _spec, ...rest } = candidate;
		return { ...rest, midpoints: [], routingMode: 'auto' as const };
	});
	const remaining = wires.filter((candidate) => candidate.bundleId === bundleId);
	const cables = new Set(remaining.map(parallelKey));
	if (cables.size < 2) {
		wires = wires.map((candidate) => {
			if (candidate.bundleId !== bundleId) return candidate;
			const { bundleId: _bundle, bundleOrder: _order, bundleSpec: _spec, ...rest } = candidate;
			return { ...rest, midpoints: [], routingMode: 'auto' as const };
		});
	} else if (heirSpec && !remaining.some((candidate) => candidate.bundleSpec)) {
		const heirId = remaining[0]?.id;
		wires = wires.map((candidate) => (candidate.id === heirId ? { ...candidate, bundleSpec: heirSpec } : candidate));
	}
	return bakeBundles(rerouteAuto({ ...doc, wires }));
}

/** Where a fraction along a path falls, for a label kept at a chosen spot. */
export function pointAlong(path: Point[], fraction: number): Point {
	return pointAtArc(path, lengthOf(path) * Math.max(0, Math.min(1, fraction)));
}

/** The fraction along a path nearest a point. */
export function fractionAlong(path: Point[], at: Point): number {
	const total = lengthOf(path);
	return Math.max(0.05, Math.min(0.95, total > 0 ? arcAtPoint(path, at) / total : 0.5));
}

const CORRIDOR_TOLERANCE = 50;

function runsOf(points: Point[]) {
	return points.slice(0, -1).flatMap((from, index) => {
		const to = points[index + 1] as Point;
		const dx = Math.abs(to.x - from.x);
		const dy = Math.abs(to.y - from.y);
		if (dx < 0.5 && dy < 0.5) return [];
		const isHorizontal = dx >= dy;
		const ends = isHorizontal ? [from.x, to.x] : [from.y, to.y];
		return [{ isHorizontal, track: isHorizontal ? from.y : from.x, lo: Math.min(...ends), hi: Math.max(...ends) }];
	});
}

/** Why these wires can't be bundled, when they can't: the message for each. */
export function bundleRefusal(doc: DiagramDoc, wireIds: string[]): string {
	const picked = new Set(wireIds.flatMap((id) => parallelMembers(doc, id).map((wire) => wire.id)));
	const cables = new Map<string, DiagramWire>();
	for (const wire of doc.wires) {
		if (!picked.has(wire.id) || wire.bundleId) continue;
		const key = wire.parallelGroupId ?? wire.id;
		if (!cables.has(key)) cables.set(key, wire);
	}
	if (cables.size < 2) return 'Pick at least two separate cables. Parallel wires of one connection count as a single cable.';
	const paths = [...cables.values()].map((wire) => wirePath(doc, wire));
	const runs = paths.map((path) => (path && path.length >= 2 ? runsOf(path) : null));
	const [first, ...rest] = runs;
	const sharesSomewhere =
		!!first && rest.every(Boolean) && first.some((run) => rest.every((other) => other?.some((candidate) => candidate.isHorizontal === run.isHorizontal && Math.abs(candidate.track - run.track) <= CORRIDOR_TOLERANCE && Math.min(candidate.hi, run.hi) - Math.max(candidate.lo, run.lo) > 0.5)));
	return sharesSomewhere ? 'Too short to bundle. These cables run together, but not far enough for a loom. Move the components further apart.' : "These wires don't share a run to bundle. Pick cables that travel together for part of their length.";
}

export interface ParallelHintOffer {
	nodeId: string;
	name: string;
	count: number;
	quote: string | undefined;
	topology: string | undefined;
	/** Conductors already on this run, counting the new wire. */
	existing: number;
}

type HintModel = { name: string; parallelHint?: CatalogModel['parallelHint'] };

/** A maker's call for more conductors on a DC connection, the first time a wire lands on that part. */
export function parallelHintOffer(doc: DiagramDoc, wireId: string, modelOf: (componentId: string, modelId: string | undefined) => HintModel | undefined, alreadyOffered: ReadonlySet<string>): ParallelHintOffer | null {
	const wire = doc.wires.find((candidate) => candidate.id === wireId);
	if (!wire) return null;
	for (const [nodeId, portId] of [[wire.sourceNodeId, wire.sourcePortId], [wire.targetNodeId, wire.targetPortId]] as const) {
		if (alreadyOffered.has(nodeId)) continue;
		const node = doc.nodes.find((candidate) => candidate.id === nodeId);
		const port = node?.ports.find((candidate) => candidate.id === portId);
		if (!node || !port || port.custom || (port.type !== 'DC+' && port.type !== 'DC-')) continue;
		const model = modelOf(node.componentId, node.modelId);
		const hint = model?.parallelHint;
		if (!hint) continue;
		const existing = doc.wires.filter(
			(other) =>
				(other.sourceNodeId === wire.sourceNodeId && other.sourcePortId === wire.sourcePortId && other.targetNodeId === wire.targetNodeId && other.targetPortId === wire.targetPortId) ||
				(other.sourceNodeId === wire.targetNodeId && other.sourcePortId === wire.targetPortId && other.targetNodeId === wire.sourceNodeId && other.targetPortId === wire.sourcePortId)
		).length;
		const count = hint.recommendedStrands ?? 1;
		if (count <= 1 || count <= existing) continue;
		return { nodeId, name: model.name, count, quote: hint.quote, topology: hint.preferredFuseTopology, existing };
	}
	return null;
}

/** Adds the conductors the maker calls for and, if they say how, sets how the run is fused. */
export function applyParallelHint(doc: DiagramDoc, wireId: string, offer: Pick<ParallelHintOffer, 'count' | 'existing' | 'topology'>): DiagramDoc {
	let next = doc;
	for (let added = offer.existing; added < offer.count; added += 1) next = addParallelWire(next, wireId);
	return offer.topology ? { ...next, wires: next.wires.map((wire) => (wire.id === wireId ? { ...wire, parallelFuseTopology: offer.topology as string } : wire)) } : next;
}
