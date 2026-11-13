import type { DiagramDoc, DiagramNode, DiagramWire } from '@/modules/diagram/types';
import { capabilitiesOf } from '@/modules/exports/schedules';
import { runWireIds } from '@/modules/schedules/edits';

export * from './progress';

// What each stop points at ---------------------------------------------------------------------

const portTypeOf = (node: DiagramNode, portId: string): string | undefined => node.ports.find((port) => port.id === portId)?.type;

function wiresAt(node: DiagramNode, type: string, wires: DiagramWire[], byId: Map<string, DiagramNode>): { wire: DiagramWire; other: DiagramNode | undefined }[] {
	const found: { wire: DiagramWire; other: DiagramNode | undefined }[] = [];
	for (const wire of wires) {
		if (wire.connectionType === 'direct') continue;
		if (wire.sourceNodeId === node.id && portTypeOf(node, wire.sourcePortId) === type) found.push({ wire, other: byId.get(wire.targetNodeId) });
		else if (wire.targetNodeId === node.id && portTypeOf(node, wire.targetPortId) === type) found.push({ wire, other: byId.get(wire.sourceNodeId) });
	}
	return found;
}

const isFuse = (node: DiagramNode | undefined): boolean => {
	if (!node) return false;
	const capabilities = capabilitiesOf(node);
	return !!capabilities.isDCFuseOrBreaker || !!capabilities.isInlineFuse;
};

const isBattery = (node: DiagramNode): boolean => {
	const capabilities = capabilitiesOf(node) as { isBattery?: boolean; isStarterBattery?: boolean };
	return (!!capabilities.isBattery || node.type === 'battery') && !capabilities.isStarterBattery && node.componentId !== 'start-battery';
};

const isInverter = (node: DiagramNode): boolean => !!capabilitiesOf(node).isInverter || node.type === 'inverter' || node.type === 'inverter-charger';

export interface FuseTarget {
	fuseId: string;
	wireId: string;
}

/** The fuse nearest the battery on its positive, walking through batteries in a bank. */
export function batteryFuseTarget(doc: DiagramDoc): FuseTarget | null {
	const byId = new Map(doc.nodes.map((node) => [node.id, node]));
	for (const battery of doc.nodes) {
		if (!isBattery(battery)) continue;
		const seen = new Set([battery.id]);
		const queue = [battery];
		while (queue.length > 0) {
			const current = queue.shift() as DiagramNode;
			for (const { wire, other } of wiresAt(current, 'DC+', doc.wires, byId)) {
				if (!other || seen.has(other.id)) continue;
				seen.add(other.id);
				if (isFuse(other)) return { fuseId: other.id, wireId: wire.id };
				if (isBattery(other)) queue.push(other);
			}
		}
	}
	return null;
}

export interface CableTarget {
	wireId: string;
	feeds: 'inverter' | 'battery';
}

/** The inverter's feed makes the best example, being the fattest cable. Without one, the battery's. */
export function cableTarget(doc: DiagramDoc): CableTarget | null {
	const byId = new Map(doc.nodes.map((node) => [node.id, node]));
	for (const node of doc.nodes) {
		if (!isInverter(node)) continue;
		const feeds = wiresAt(node, 'DC+', doc.wires, byId);
		const picked = feeds.find((feed) => isFuse(feed.other)) ?? feeds[0];
		if (picked) return { wireId: picked.wire.id, feeds: 'inverter' };
	}
	const fuse = batteryFuseTarget(doc);
	return fuse ? { wireId: fuse.wireId, feeds: 'battery' } : null;
}

const IN_METRES: Record<string, number> = { cm: 0.01, m: 1, inch: 0.0254, feet: 0.3048 };

/** How long a cable's run is, to a tenth of a metre: what's typed for the run, or what its cables add up to. */
export function runMetres(doc: DiagramDoc, wireId: string): number | null {
	const wires = runWireIds(doc, wireId).flatMap((id) => doc.wires.find((wire) => wire.id === id) ?? []);
	const metres = (value: number, unit: string | undefined) => value * (IN_METRES[unit ?? 'm'] ?? 1);
	const typed = wires.find((wire) => typeof wire.circuitRunLength === 'number' && wire.circuitRunLength > 0);
	const total = typed ? metres(typed.circuitRunLength as number, typed.circuitRunLengthUnit) : wires.length > 0 && wires.every((wire) => typeof wire.wireLength === 'number' && wire.wireLength > 0) ? wires.reduce((sum, wire) => sum + metres(wire.wireLength as number, wire.wireLengthUnit), 0) : 0;
	return total ? Math.round(total * 10) / 10 : null;
}
