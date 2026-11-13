import { zoneContents } from '@/modules/diagram/zones';
import type { DiagramNode } from '@/modules/diagram/types';
import railInsets from '@/modules/diagram/rail-insets.json';

const APPLIANCE_ZONES = new Set(['dc-loads', 'ac']);
const LOCKED_SHAPES = new Set(['rect', 'circle', 'triangle']);

/** Parts that hold others: zones, boards with terminals on their face, locked shapes. */
export function isHost(node: DiagramNode): boolean {
	if ((node.data.zIndex ?? 0) < 0 || node.type === 'area') return true;
	if (node.ports.some((port) => port.local && port.local.x > 0 && port.local.x < node.width && port.local.y > 0 && port.local.y < node.height)) return true;
	if (node.componentId in railInsets) return true;
	return !!node.data.locked && LOCKED_SHAPES.has(node.type);
}

const signature = (node: DiagramNode) => `${node.componentId || node.type}|${node.modelId ?? ''}`;

/** What's new in the loads and AC zones after a rebuild. */
export function changedAppliances(before: DiagramNode[], after: DiagramNode[]): string[] {
	const counts = new Map<string, number>();
	for (const node of before) {
		if (isHost(node)) continue;
		const key = signature(node);
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	const inZones = new Set(after.filter((node) => node.type === 'area' && APPLIANCE_ZONES.has(String(node.data['autoZone'] ?? ''))).flatMap((zone) => zoneContents(after, zone.id)));
	const changed: string[] = [];
	for (const node of after) {
		if (isHost(node)) continue;
		const key = signature(node);
		const left = counts.get(key) ?? 0;
		if (left > 0) counts.set(key, left - 1);
		else if (inZones.has(node.id)) changed.push(node.id);
	}
	return changed;
}
