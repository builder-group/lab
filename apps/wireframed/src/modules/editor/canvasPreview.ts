import { findPort, type DiagramDoc, type Point } from '@/modules/diagram';
import { portAnchor } from '@/modules/engine';
import type { startLiveBundles } from './liveBundles';

export interface WirePlan {
	id: string;
	group: SVGGElement;
	lines: SVGPolylineElement[];
	labels: SVGTextElement[];
	moves: 'both' | 'source' | 'target';
	source: Point;
	target: Point;
	midpoints: Point[];
	/** In a bundle being reshaped, so it's drawn from its new route even if both its ends move. */
	isReshaped?: boolean;
	before: string | null;
}

/** What a drag has drawn straight onto the DOM, to be handed back to React when it ends. */
export interface MovePreview {
	nodes: Map<string, { element: Element | null; start: Point }>;
	wires: WirePlan[];
	bundles: ReturnType<typeof startLiveBundles>;
	/** Bundles carried whole, which slide with their wires. */
	overlays: Element[];
}

export function startWirePlans(doc: DiagramDoc, ids: Set<string>, svg: SVGSVGElement): WirePlan[] {
	return doc.wires.flatMap((wire) => {
		const sourceMoves = ids.has(wire.sourceNodeId);
		const targetMoves = ids.has(wire.targetNodeId);
		if (!sourceMoves && !targetMoves) return [];
		const source = findPort(doc, wire.sourceNodeId, wire.sourcePortId);
		const target = findPort(doc, wire.targetNodeId, wire.targetPortId);
		const group = svg.querySelector<SVGGElement>(`[data-wire-id="${wire.id}"]`);
		if (!source || !target || !group) return [];
		const lines = [...group.querySelectorAll<SVGPolylineElement>('[data-wire-line]')];
		return [
			{
				id: wire.id,
				group,
				lines,
				labels: [...group.querySelectorAll<SVGTextElement>('[data-wire-label]')],
				moves: sourceMoves && targetMoves ? 'both' : sourceMoves ? 'source' : 'target',
				source: portAnchor(source.node, source.port).point,
				target: portAnchor(target.node, target.port).point,
				midpoints: wire.midpoints,
				before: lines[0]?.getAttribute('points') ?? null
			} satisfies WirePlan
		];
	});
}

export function clearPreview(preview: MovePreview): void {
	for (const { element } of preview.nodes.values()) element?.removeAttribute('transform');
	for (const overlay of preview.overlays) overlay.removeAttribute('transform');
	for (const plan of preview.wires) {
		plan.group.removeAttribute('transform');
		for (const label of plan.labels) label.removeAttribute('visibility');
	}
}

export function restoreLines(plans: WirePlan[]): void {
	for (const plan of plans) {
		if (plan.before === null) continue;
		for (const line of plan.lines) line.setAttribute('points', plan.before);
	}
}
