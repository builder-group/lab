import type { DiagramDoc, DiagramNode, DiagramWire, LengthUnit } from '@/modules/diagram/types';
import { getDiagramDefaults, sizingBuffers } from '@/modules/settings/store';
import {
	bakeBundles,
	breakerCatalogueFor,
	getSystemVoltage,
	sizeWire,
	standardOf,
	traceCircuits,
	sessionFor,
	withFuses,
	type CircuitRun,
	type SettleAnswer
} from './diagram';
import { getEngine } from './runtime';

// How cable and fuse sizes stay current after an edit. Sizes set by hand (`isAutoSized === false`) are left alone.

const METRES_PER_UNIT: Record<LengthUnit, number> = { cm: 0.01, m: 1, inch: 0.0254, feet: 0.3048 };

/** A length in metres, which is also what a missing unit means. */
export function lengthInMetres(value: number | undefined, unit: LengthUnit | undefined): number | null {
	if (typeof value !== 'number' || !Number.isFinite(value)) return null;
	return value * METRES_PER_UNIT[unit ?? 'm'];
}

export function convertLength(metres: number, unit: LengthUnit): number {
	const places = 10 ** (unit === 'cm' || unit === 'inch' ? 1 : 3);
	return Math.round((metres / METRES_PER_UNIT[unit]) * places) / places;
}

/** Whether a wire's length only repeats its run's, rather than saying how long this cable is. */
export function isMirroredLength(wire: DiagramWire): boolean {
	if (wire.isSegmentLength && wire.wireLength !== undefined) return false;
	if (wire.wireLength === undefined || wire.circuitRunLength === undefined) return true;
	return wire.wireLength === wire.circuitRunLength && (wire.wireLengthUnit ?? 'm') === (wire.circuitRunLengthUnit ?? 'm');
}

export const hasOwnLength = (wire: DiagramWire): boolean => wire.wireLength !== undefined && wire.wireLength > 0 && !isMirroredLength(wire);

export function shouldAutoSizeWire(doc: DiagramDoc, wireId: string): boolean {
	return getEngine().should_auto_size_wire(sessionFor(doc), wireId);
}

// What starts a re-size: a part changing, or wires coming and going. Moving things doesn't, and
// an edit to one wire re-sizes its own run where it's made (updateWireInRun), so a unit or
// size picked on a wire stays until something else asks for a re-size.
const NODE_LAYOUT_KEYS = new Set(['width', 'height', 'rotation', 'zIndex', 'labelOffset', 'imageData', 'customImage']);

const nodeSignatures = new WeakMap<DiagramNode, string>();
const wireSignatures = new WeakMap<DiagramWire, string>();

function nodeSignature(node: DiagramNode): string {
	let signature = nodeSignatures.get(node);
	if (signature === undefined) {
		const { x: _x, y: _y, width: _width, height: _height, data, ...rest } = node;
		const kept = Object.fromEntries(Object.entries(data).filter(([key]) => !NODE_LAYOUT_KEYS.has(key)));
		signature = JSON.stringify({ ...rest, data: kept });
		nodeSignatures.set(node, signature);
	}
	return signature;
}

function wireSignature(wire: DiagramWire): string {
	let signature = wireSignatures.get(wire);
	if (signature === undefined) {
		signature = [wire.id, wire.sourceNodeId, wire.sourcePortId, wire.targetNodeId, wire.targetPortId, wire.connectionType ?? '', wire.parallelGroupId ?? ''].join(',');
		wireSignatures.set(wire, signature);
	}
	return signature;
}

export function electricalSignature(doc: DiagramDoc): string {
	return `${doc.nodes.map(nodeSignature).join(' ')}|${doc.wires.map(wireSignature).join(' ')}|${standardOf(doc)}`;
}

/** The settings a size is worked out from. A change to any of them re-sizes. */
export function sizingSettingsSignature(): string {
	const { allowedVoltageDrop, temperatureRating, preferredUnit, defaultAmbientTempC, defaultGroupedCircuits, defaultInstallationMethod, installationStandard, continuousBuffer, nonContinuousBuffer } =
		getDiagramDefaults();
	return JSON.stringify([allowedVoltageDrop, temperatureRating, preferredUnit, defaultAmbientTempC, defaultGroupedCircuits, defaultInstallationMethod, installationStandard, continuousBuffer, nonContinuousBuffer]);
}

/**
 * Re-sizes every wire the engine can size and nobody has set by hand. A wire it can no longer
 * size loses its old size rather than keeping a wrong one. Returns the same document if nothing changed.
 */
export function autoSizeWires(doc: DiagramDoc): DiagramDoc {
	const candidates = doc.wires.filter((wire) => wire.isAutoSized !== false);
	if (candidates.length === 0) return doc;
	const sized = new Map<string, Partial<DiagramWire>>();
	const clear = new Set<string>();
	for (const wire of candidates) {
		if (!shouldAutoSizeWire(doc, wire.id)) continue;
		const sizing = sizeWire(doc, wire.id);
		if (sizing.suggestedSize === null) {
			if (wire.wireSize !== undefined && wire.wireSize !== null) clear.add(wire.id);
			continue;
		}
		if (wire.wireSize !== sizing.suggestedSize || wire.wireSizeUnit !== sizing.suggestedUnit) {
			sized.set(wire.id, { wireSize: sizing.suggestedSize, wireSizeUnit: sizing.suggestedUnit, isAutoSized: true });
		} else if (wire.isAutoSized !== true && wire.wireSize !== undefined) {
			sized.set(wire.id, { isAutoSized: true });
		}
	}
	if (sized.size === 0 && clear.size === 0) return doc;
	const wires = doc.wires.map((wire) => {
		if (clear.has(wire.id)) {
			const { wireSize: _size, wireSizeUnit: _unit, ...rest } = wire;
			return { ...rest, isAutoSized: true };
		}
		const fields = sized.get(wire.id);
		return fields ? { ...wire, ...fields } : wire;
	});
	return bakeBundles({ ...doc, wires });
}

/**
 * Resizes cables only, from the fuses fitted now.
 * It must not take sizes from `settle`, which first re-rates any fuse it counts as automatic: those
 * cables would suit fuses this leaves unchanged, and the checks read the fitted ones.
 * With `includeCustom`, sizes set by hand go back to automatic first.
 */
export function recalculateWires(doc: DiagramDoc, includeCustom = false): DiagramDoc {
	return autoSizeWires(includeCustom ? { ...doc, wires: doc.wires.map((wire) => ({ ...wire, isAutoSized: true })) } : doc);
}

const FUSE_SETTLE_DEFAULTS = { systemVoltage: 12, temperatureRating: 90, allowedVoltageDrop: 3, preferredUnit: 'mm2' };

/**
 * Sizes the fuses around these wires, the way a new connection does. Ratings set by hand
 * stay. Returns the same document if no rating changed.
 */
export function settleFusesAround(doc: DiagramDoc, wireIds: string[]): DiagramDoc {
	if (doc.nodes.length === 0) return doc;
	return settleFuses(doc, { scope: { kind: 'around', wireIds }, force: false, connectionVoltage: getSystemVoltage(doc) }, wireIds.length > 0 ? partsJoinedTo(doc, wireIds) : null);
}

/** Every part a current could reach from these wires. */
function partsJoinedTo(doc: DiagramDoc, wireIds: string[]): Set<string> {
	const chosen = new Set(wireIds);
	const parts = new Set(doc.wires.filter((wire) => chosen.has(wire.id)).flatMap((wire) => [wire.sourceNodeId, wire.targetNodeId]));
	for (let grew = true; grew; ) {
		grew = false;
		for (const wire of doc.wires) {
			if (parts.has(wire.sourceNodeId) === parts.has(wire.targetNodeId)) continue;
			parts.add(wire.sourceNodeId);
			parts.add(wire.targetNodeId);
			grew = true;
		}
	}
	return parts;
}

/** Sizes one part's fuse from what's connected to it now, even over a rating set by hand. */
export function settleFuseOn(doc: DiagramDoc, nodeId: string): DiagramDoc {
	return settleFuses(doc, { scope: { kind: 'nodes', nodeIds: [nodeId] }, force: true });
}

function settleFuses(doc: DiagramDoc, request: { scope: unknown; force: boolean; connectionVoltage?: number }, only: Set<string> | null = null): DiagramDoc {
	const options = {
		...FUSE_SETTLE_DEFAULTS,
		installationStandard: standardOf(doc),
		buffers: sizingBuffers(getDiagramDefaults()),
		onlyAutoSized: false,
		cables: false,
		catalogue: breakerCatalogueFor(doc),
		...request
	};
	const settled = JSON.parse(getEngine().settle(sessionFor(doc), JSON.stringify(options))) as SettleAnswer;
	// The engine also rates any fuse with no working yet, anywhere. A new wire shouldn't reach a circuit it isn't part of.
	const answer = only ? { ...settled, fuses: settled.fuses.filter((fuse) => only.has(fuse.fuseNodeId)), slots: settled.slots.filter((slot) => only.has(slot.nodeId)) } : settled;
	if (answer.fuses.length === 0 && answer.slots.length === 0) return doc;
	const updated = withFuses(doc, answer);
	const isSame = updated.every((node, index) => {
		const before = doc.nodes[index] as DiagramNode;
		return node === before || nodeSignature(node) === nodeSignature(before);
	});
	return isSame ? doc : { ...doc, nodes: updated };
}

export function runContaining(doc: DiagramDoc, wireId: string, runs = traceCircuits(doc)): CircuitRun | null {
	return runs.find((run) => run.wireIds.includes(wireId)) ?? null;
}

export const acPeerRuns = (doc: DiagramDoc, run: CircuitRun, runs: CircuitRun[]): CircuitRun[] => {
	const ids = new Set(JSON.parse(getEngine().find_ac_peer_runs(sessionFor(doc), run.id)) as string[]);
	return runs.filter((candidate) => ids.has(candidate.id));
};

export const pvPeerRuns = (doc: DiagramDoc, run: CircuitRun, runs: CircuitRun[]): CircuitRun[] => {
	const ids = new Set(JSON.parse(getEngine().find_pv_peer_runs(sessionFor(doc), run.id)) as string[]);
	return runs.filter((candidate) => ids.has(candidate.id));
};

export const pairedDcRun = (doc: DiagramDoc, run: CircuitRun, runs: CircuitRun[]): CircuitRun | null => {
	const id = JSON.parse(getEngine().find_paired_dc_run(sessionFor(doc), run.id)) as string | null;
	return id ? (runs.find((candidate) => candidate.id === id) ?? null) : null;
};

/** The other cables a run-wide setting belongs on, and how to describe them when asking. */
export function runSiblings(doc: DiagramDoc, wireId: string): { siblingIds: string[]; descriptions: string[]; kind: string | null } {
	if (doc.wires.length === 0) return { siblingIds: [], descriptions: [], kind: null };
	const runs = traceCircuits(doc);
	const run = runContaining(doc, wireId, runs);
	if (!run) return { siblingIds: [], descriptions: [], kind: null };
	const suffix = (kind: string): string => (kind === 'PV' ? ' (PV+)' : ['DC+', 'DC-', 'AC', 'GND'].includes(kind) ? ` (${kind})` : '');
	const siblings: string[] = run.wireIds.filter((id) => id !== wireId);
	const descriptions = [`${run.description}${suffix(run.circuitKind)}`];
	const peers = run.circuitKind === 'DC+' || run.circuitKind === 'DC-' ? [pairedDcRun(doc, run, runs)] : run.circuitKind === 'PV' ? pvPeerRuns(doc, run, runs) : [];
	for (const peer of peers) {
		if (!peer) continue;
		descriptions.push(`${peer.description}${run.circuitKind === 'PV' ? (peer.circuitKind === 'DC-' ? ' (PV-)' : ' (PV+)') : suffix(peer.circuitKind)}`);
		siblings.push(...peer.wireIds.filter((id) => id !== wireId));
	}
	return { siblingIds: siblings, descriptions, kind: run.circuitKind };
}

const SAME_LENGTH_M = 0.001;

interface RunLengths {
	run: number | null;
	segments: number | null;
}

function runLengths(doc: DiagramDoc, wireId: string): RunLengths {
	const run = runContaining(doc, wireId);
	const wires = (run ? run.wireIds : [wireId]).flatMap((id) => doc.wires.filter((wire) => wire.id === id));
	const hasMany = wires.length > 1;
	const measured = wires.find((wire) => typeof wire.circuitRunLength === 'number' && wire.circuitRunLength > 0);
	let segments: number | null = wires.length > 0 ? 0 : null;
	for (const wire of wires) {
		const metres = lengthInMetres(wire.wireLength, wire.wireLengthUnit);
		if (metres === null || (hasMany && isMirroredLength(wire))) {
			segments = null;
			break;
		}
		segments = (segments as number) + metres;
	}
	return { run: measured ? lengthInMetres(measured.circuitRunLength, measured.circuitRunLengthUnit) : null, segments };
}

/**
 * Types a cable's own length. Once every cable of a run has one, the run's length becomes their
 * sum, unless someone gave the run a length that already disagreed with them.
 */
export function setSegmentLength(doc: DiagramDoc, wireId: string, length: number, unit: LengthUnit): DiagramDoc {
	const before = runLengths(doc, wireId);
	const next = updateWireInRun(doc, wireId, { wireLength: length, wireLengthUnit: unit, isSegmentLength: true });
	const after = runLengths(next, wireId);
	const wasFollowing = before.run === null || (before.segments !== null && Math.abs(before.run - before.segments) < SAME_LENGTH_M);
	const isAlreadySum = after.run !== null && after.segments !== null && Math.abs(after.run - after.segments) < SAME_LENGTH_M;
	if (after.segments === null || !wasFollowing || isAlreadySum) return next;
	return updateWireInRun(next, wireId, { circuitRunLength: convertLength(Math.round(after.segments * 1000) / 1000, unit), circuitRunLengthUnit: unit, wireLength: length, wireLengthUnit: unit });
}

/** An edit to a wire, where undefined clears a field. */
export type WirePatch = { [Key in keyof DiagramWire]?: DiagramWire[Key] | undefined };

function withoutUndefined(wire: DiagramWire): DiagramWire {
	return Object.fromEntries(Object.entries(wire).filter(([, value]) => value !== undefined)) as unknown as DiagramWire;
}

const OVERRIDE_KEYS = ['voltageDropOverride', 'tempRatingOverride', 'ambientTempOverride', 'groupedCircuitsOverride', 'installationMethodOverride'] as const;

function applySized(doc: DiagramDoc, wireId: string): { wireSize: number; wireSizeUnit: string } | null {
	if (!shouldAutoSizeWire(doc, wireId)) return null;
	const sizing = sizeWire(doc, wireId);
	return sizing.suggestedSize === null ? null : { wireSize: sizing.suggestedSize, wireSizeUnit: sizing.suggestedUnit };
}

/**
 * Edits one wire and carries the change across its run:
 * a run length goes on every cable in the run, a new length or override re-sizes straight away,
 * and a hand-picked size is shared with the run's auto-sized cables.
 */
export function updateWireInRun(doc: DiagramDoc, wireId: string, patch: WirePatch): DiagramDoc {
	const before = doc.wires.find((wire) => wire.id === wireId);
	if (!before) return doc;
	const { autoSizingEnabled } = getDiagramDefaults();
	const edited = (wires: DiagramWire[]): DiagramDoc => ({ ...doc, wires });
	let wires = doc.wires.map((wire) => (wire.id === wireId ? ({ ...wire, ...patch } as DiagramWire) : wire));

	if ('type' in patch && before.parallelGroupId != null) {
		const groupId = before.parallelGroupId;
		wires = wires.map((wire) => (wire.id !== wireId && wire.parallelGroupId === groupId ? ({ ...wire, type: patch.type } as DiagramWire) : wire));
	}

	if ('circuitRunLength' in patch || 'circuitRunLengthUnit' in patch) {
		const shared: WirePatch = {};
		if ('circuitRunLength' in patch) shared.circuitRunLength = patch.circuitRunLength;
		if ('circuitRunLengthUnit' in patch) shared.circuitRunLengthUnit = patch.circuitRunLengthUnit;
		const current = edited(wires);
		const runs = traceCircuits(current);
		const run = runContaining(current, wireId, runs);
		const members = new Set(run ? run.wireIds : [wireId]);
		if (run?.circuitKind === 'AC') {
			for (const peer of acPeerRuns(current, run, runs)) for (const id of peer.wireIds) members.add(id);
		}
		const longest = new Map<string, number>();
		for (const candidate of runs) for (const id of candidate.wireIds) longest.set(id, Math.max(longest.get(id) ?? 0, candidate.wireIds.length));
		const keepsOwnLength = patch.wireLength !== undefined || patch.wireLengthUnit !== undefined;
		const earlier = new Map(doc.wires.map((wire) => [wire.id, wire]));
		wires = wires.map((wire) => {
			if (!members.has(wire.id)) return wire;
			const next = { ...wire, ...shared } as DiagramWire;
			if (wire.id === wireId && keepsOwnLength) return next;
			if (!isMirroredLength(earlier.get(wire.id) ?? wire)) return next;
			if ((longest.get(wire.id) ?? 1) <= 1) {
				// A one-cable run: its length is the run's length.
				const mirrored: WirePatch = {};
				if ('circuitRunLength' in shared) mirrored.wireLength = shared.circuitRunLength;
				if ('circuitRunLengthUnit' in shared) mirrored.wireLengthUnit = shared.circuitRunLengthUnit;
				return { ...next, ...mirrored } as DiagramWire;
			}
			const { wireLength: _length, wireLengthUnit: _unit, ...rest } = next;
			return rest;
		});
	}

	if ((patch.wireLength !== undefined || patch.circuitRunLength !== undefined) && before.isAutoSized !== false && autoSizingEnabled) {
		const current = edited(wires);
		const run = runContaining(current, wireId);
		const members = new Set(run ? run.wireIds : [wireId]);
		wires = wires.map((wire) => {
			if (!members.has(wire.id) || wire.isAutoSized === false) return wire;
			const size = applySized(current, wire.id);
			return size ? { ...wire, ...size } : wire;
		});
	}

	const changedOverride = OVERRIDE_KEYS.some((key) => key in patch);
	const backToAuto = patch.isAutoSized === true && before.isAutoSized === false;
	if ((changedOverride || backToAuto) && (backToAuto || before.isAutoSized !== false) && autoSizingEnabled) {
		const size = applySized(edited(wires), wireId);
		if (size) wires = wires.map((wire) => (wire.id === wireId ? { ...wire, ...size, isAutoSized: true } : wire));
	}

	if (patch.wireSize !== undefined || patch.wireSizeUnit !== undefined || patch.isAutoSized !== undefined) {
		const shared: WirePatch = {};
		if (patch.wireSize !== undefined) shared.wireSize = patch.wireSize;
		if (patch.wireSizeUnit !== undefined) shared.wireSizeUnit = patch.wireSizeUnit;
		if (patch.isAutoSized !== undefined) shared.isAutoSized = patch.isAutoSized;
		const current = edited(wires);
		const runs = traceCircuits(current);
		const run = runContaining(current, wireId, runs);
		if (run?.circuitKind === 'AC') {
			const peers = new Set(acPeerRuns(current, run, runs).flatMap((peer) => peer.wireIds));
			peers.delete(wireId);
			wires = wires.map((wire) => (peers.has(wire.id) ? ({ ...wire, ...shared } as DiagramWire) : wire));
		}
		if (autoSizingEnabled && run && run.circuitKind !== 'AC') {
			const members = new Set(run.wireIds.filter((id) => id !== wireId));
			wires = wires.map((wire) => (!members.has(wire.id) || wire.isAutoSized === false ? wire : ({ ...wire, ...shared } as DiagramWire)));
		}
	}

	return bakeBundles(edited(wires.map(withoutUndefined)));
}

