import { bundlesOf, type Bundle } from '@/modules/diagram/wire-ops';
import type { DiagramDoc, Point } from '@/modules/diagram/types';
import { bakeBundle, routeNewWire, sharedCorridorSpan } from '@/modules/engine';

/** How often a dragged bundle is worked out again: never faster than this, or than a third of the time it takes. */
const SHORTEST_GAP_MS = 90;
const GAP_PER_COST = 3;

export interface LiveBundle {
	spine: Point[];
	midpoints: Map<string, Point[]>;
}

/** Where a bundle goes with its parts moved: each lead routed afresh, the stretch they share, the bundle baked around it. */
export function reshapeBundle(doc: DiagramDoc, bundle: Bundle): LiveBundle {
	const { spine } = bundle.spec;
	const leads = bundle.members.map((member) => ({ ...member.lead, midpoints: routeNewWire(doc, member.lead) }));
	const span = sharedCorridorSpan(doc, leads, spine[Math.floor(spine.length / 2)]);
	const shaped = span ? { ...doc, wires: doc.wires.map((wire) => (wire.bundleId === bundle.id && wire.bundleSpec ? { ...wire, bundleSpec: { ...(wire.bundleSpec as object), spine: span, bakedKey: undefined } } : wire)) } : doc;
	const baked = bakeBundle(shaped, bundle.id);
	return { spine: span ?? spine, midpoints: new Map(baked.wires.filter((wire) => wire.bundleId === bundle.id).map((wire) => [wire.id, wire.midpoints])) };
}

/** Between those, its wires are drawn around the stretch it last worked out. */
export function rebakeBundle(doc: DiagramDoc, bundle: Bundle, spine: Point[] | undefined): LiveBundle {
	const shaped = spine ? { ...doc, wires: doc.wires.map((wire) => (wire.bundleId === bundle.id && wire.bundleSpec ? { ...wire, bundleSpec: { ...(wire.bundleSpec as object), spine, bakedKey: undefined } } : wire)) as DiagramDoc['wires'] } : doc;
	const baked = bakeBundle(shaped, bundle.id);
	return { spine: spine ?? bundle.spec.spine, midpoints: new Map(baked.wires.filter((wire) => wire.bundleId === bundle.id).map((wire) => [wire.id, wire.midpoints])) };
}

/**
 * Follows a drag: each bundle finds its new stretch at its own pace so the drag stays smooth, and its
 * wires are redrawn around that every step. Bundles that move whole are left to slide with their wires.
 */
export function startLiveBundles(doc: DiagramDoc, moving: Set<string>, now: () => number = () => performance.now()) {
	const bundles = [...bundlesOf(doc).values()].filter((bundle) => bundle.members.some((member) => member.wires.some((wire) => moving.has(wire.sourceNodeId) || moving.has(wire.targetNodeId))));
	const whole = bundles.filter((bundle) => bundle.members.every((member) => member.wires.every((wire) => moving.has(wire.sourceNodeId) && moving.has(wire.targetNodeId))));
	const reshaped = bundles.filter((bundle) => !whole.includes(bundle));
	const nextAt = new Map<string, number>();
	const latest = new Map<string, LiveBundle>();
	let spinesMoved = false;

	return {
		whole,
		/** Whether the last step found a bundle a new stretch, not just redrew its wires. */
		get spinesMoved(): boolean {
			return spinesMoved;
		},
		/** The bundles' shapes when any of them changed. */
		step(positions: Map<string, Point>): Map<string, LiveBundle> | null {
			spinesMoved = false;
			if (reshaped.length === 0) return null;
			const moved: DiagramDoc = { ...doc, nodes: doc.nodes.map((node) => ({ ...node, ...positions.get(node.id) })) };
			let changed = false;
			for (const bundle of reshaped) {
				const started = now();
				if (started < (nextAt.get(bundle.id) ?? 0)) {
					try {
						latest.set(bundle.id, rebakeBundle(moved, bundle, latest.get(bundle.id)?.spine));
						changed = true;
					} catch {
						// It keeps its last shape until the next stretch is worked out.
					}
					continue;
				}
				try {
					latest.set(bundle.id, reshapeBundle(moved, bundle));
					changed = true;
					spinesMoved = true;
				} catch {
					// The bundle keeps its last shape, and is settled properly when the drag ends.
				}
				const finished = now();
				nextAt.set(bundle.id, finished + Math.max(SHORTEST_GAP_MS, (finished - started) * GAP_PER_COST));
			}
			return changed ? new Map(latest) : null;
		}
	};
}
