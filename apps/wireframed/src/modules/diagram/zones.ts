import type { DiagramDoc, DiagramNode } from './types';

/** Zones are coloured areas behind everything. Moving one carries what's fully inside it. */

export const ZONE_COLOURS = [
	{ name: 'Blue', fill: '#dbeafe', stroke: '#3b82f6' },
	{ name: 'Green', fill: '#dcfce7', stroke: '#22c55e' },
	{ name: 'Amber', fill: '#fef3c7', stroke: '#f59e0b' },
	{ name: 'Red', fill: '#fee2e2', stroke: '#ef4444' },
	{ name: 'Purple', fill: '#ede9fe', stroke: '#8b5cf6' },
	{ name: 'Grey', fill: '#f1f5f9', stroke: '#64748b' }
];

const isInside = (inner: DiagramNode, outer: DiagramNode): boolean =>
	inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

/**
 * What a zone holds: anything fully inside. A group only counts when all of it is,
 * so a zone never pulls half a group along.
 */
export function zoneContents(nodes: DiagramNode[], zoneId: string): string[] {
	const zone = nodes.find((node) => node.id === zoneId);
	if (!zone || zone.type !== 'area') return [];
	const inside = new Set(nodes.filter((node) => node.id !== zoneId && isInside(node, zone)).map((node) => node.id));
	const groups = new Set<string>();
	for (const node of nodes) {
		const { groupId } = node.data;
		if (!groupId || groups.has(groupId) || !inside.has(node.id)) continue;
		groups.add(groupId);
		const members = nodes.filter((candidate) => candidate.data.groupId === groupId).map((candidate) => candidate.id);
		if (members.length >= 2 && !members.every((id) => inside.has(id))) for (const id of members) inside.delete(id);
	}
	return [...inside];
}

/** The ids a drag should move: a zone brings its contents, unless it's dragged alone with Alt. */
export function withZoneContents(doc: Pick<DiagramDoc, 'nodes'>, ids: string[]): string[] {
	const result = new Set(ids);
	for (const id of ids) for (const inner of zoneContents(doc.nodes, id)) result.add(inner);
	return [...result];
}
