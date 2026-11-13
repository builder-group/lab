import type { CatalogPort } from '@/modules/catalog';
import { seatPosition } from './joint-faces';
import table from './plug-halves.json';
import type { DiagramDoc, DiagramNode, DiagramWire } from './types';

// A connector lands as its two halves plugged together, and the second half has its own drawing
// and ports.

interface Half {
	shape: string | null;
	width: number;
	height: number;
	ports: CatalogPort[];
	data: Record<string, unknown>;
	dx: number;
	dy: number;
}
interface PlugModel {
	male: Half;
	female: Half;
	joins: [number, number][];
}
interface PlugPart {
	defaultModelId: string;
	models: Record<string, PlugModel>;
}

const PLUGS = table as unknown as Record<string, PlugPart>;

/** The model a connector comes with until another is chosen. */
export const defaultPlugModelId = (componentId: string): string | undefined => PLUGS[componentId]?.defaultModelId;

const modelOf = (node: DiagramNode, modelId = node.modelId): PlugModel | undefined => {
	const part = PLUGS[node.componentId];
	return part ? (part.models[modelId ?? part.defaultModelId] ?? part.models[part.defaultModelId]) : undefined;
};

function asHalf(node: DiagramNode, half: Half): DiagramNode {
	return {
		...node,
		...(half.shape ? { shape: half.shape } : {}),
		width: half.width,
		height: half.height,
		ports: half.ports.map((port, index) => ({ ...port, id: node.ports[index]?.id ?? port.id })),
		data: { ...node.data, ...half.data }
	};
}

function joinsOf(model: PlugModel, male: DiagramNode, female: DiagramNode): DiagramWire[] {
	return model.joins.flatMap(([malePort, femalePort]) => {
		const source = male.ports[malePort];
		const target = female.ports[femalePort];
		if (!source || !target) return [];
		return [{ id: crypto.randomUUID(), sourceNodeId: male.id, sourcePortId: source.id, targetNodeId: female.id, targetPortId: target.id, midpoints: [], routingMode: 'auto', connectionType: 'direct' } satisfies DiagramWire];
	});
}

/** Adds a part just placed on the canvas: a connector comes as both halves, plugged together. */
export function addPlacedPart(doc: DiagramDoc, node: DiagramNode): DiagramDoc {
	const model = modelOf(node);
	if (!model) return { ...doc, nodes: [...doc.nodes, node] };
	const male = { ...asHalf(node, model.male), x: node.x + model.male.dx, y: node.y + model.male.dy };
	const { ports: _ports, ...rest } = node;
	const female = { ...asHalf({ ...rest, ports: [] }, model.female), id: crypto.randomUUID(), x: node.x + model.female.dx, y: node.y + model.female.dy };
	return { ...doc, nodes: [...doc.nodes, female, male], wires: [...doc.wires, ...joinsOf(model, male, female)] };
}

const isDirectBetween = (wire: DiagramWire, ids: string[]): boolean => wire.connectionType === 'direct' && ids.includes(wire.sourceNodeId) && ids.includes(wire.targetNodeId);

/** The other half a connector is plugged into, if it's still plugged in. */
function partnerOf(doc: DiagramDoc, node: DiagramNode): DiagramNode | undefined {
	for (const wire of doc.wires) {
		if (wire.connectionType !== 'direct') continue;
		const otherId = wire.sourceNodeId === node.id ? wire.targetNodeId : wire.targetNodeId === node.id ? wire.sourceNodeId : null;
		const other = otherId ? doc.nodes.find((candidate) => candidate.id === otherId) : undefined;
		if (other?.componentId === node.componentId && other.data['plugHalf'] !== node.data['plugHalf']) return other;
	}
	return undefined;
}

/** A model changes both halves of a connector, each with its own drawing, and seats them again. */
export function modelOnPlug(doc: DiagramDoc, node: DiagramNode, fit: (half: DiagramNode) => DiagramNode, modelId: string): { doc: DiagramDoc; changedIds: string[] } | null {
	const model = modelOf(node, modelId);
	if (!model) return null;
	const applyTo = (half: DiagramNode) => asHalf(fit(half), half.data['plugHalf'] === 'female' ? model.female : model.male);
	const partner = partnerOf(doc, node);
	const changed = new Map<string, DiagramNode>([[node.id, applyTo(node)]]);
	if (partner) changed.set(partner.id, applyTo(partner));
	const nodes = [...changed.values()];
	const male = nodes.find((half) => half.data['plugHalf'] !== 'female');
	const female = nodes.find((half) => half.data['plugHalf'] === 'female');
	const isTurned = !!(node.data['rotation'] || node.data['flipHorizontal'] || node.data['flipVertical']);
	if (partner && male && female) {
		const seat = isTurned ? seatPosition(male, 'left', female, 'right') : { x: female.x + model.male.dx - model.female.dx, y: female.y + model.male.dy - model.female.dy };
		if (seat) changed.set(male.id, { ...male, ...seat });
	}
	const ids = [...changed.keys()];
	const kept = doc.wires.filter((wire) => {
		if (isDirectBetween(wire, ids)) return false;
		const hasPort = (nodeId: string, portId: string) => {
			const half = changed.get(nodeId);
			return !half || half.ports.some((port) => port.id === portId);
		};
		return hasPort(wire.sourceNodeId, wire.sourcePortId) && hasPort(wire.targetNodeId, wire.targetPortId);
	});
	const seatedMale = male && changed.get(male.id);
	const joins = partner && seatedMale && female ? joinsOf(model, seatedMale, female) : [];
	return { doc: { ...doc, nodes: doc.nodes.map((candidate) => changed.get(candidate.id) ?? candidate), wires: [...kept, ...joins] }, changedIds: ids };
}
