import type { TCore } from '@/environment/core';

/** The port kinds a material says it carries, or null when it doesn't say, and then it isn't held to any */
export function materialCarries(definition: TCore.PartDefinition): string[] | null {
	const value = definition.material?.facts?.['carries']?.value;
	return Array.isArray(value) ? value.filter((kind): kind is string => typeof kind === 'string') : null;
}

/** The kinds of the ports at a connection's ends, each once */
export function kindsAtEnds(project: TCore.Project, conductors: TCore.Conductor[]): string[] {
	const kinds = new Set<string>();
	for (const end of conductors.flatMap((conductor) => [conductor.a, conductor.b])) {
		const placement = project.placements[end.placementId];
		const kind = placement != null ? project.parts[placement.partId]?.definition.ports?.find((port) => port.id === end.portId)?.kind : null;
		if (kind != null) {
			kinds.add(kind);
		}
	}
	return [...kinds];
}

/** What's at a connection's ends that this material doesn't carry */
export function kindsNotCarried(project: TCore.Project, conductors: TCore.Conductor[], definition: TCore.PartDefinition): string[] {
	const carries = materialCarries(definition);
	return carries != null ? kindsAtEnds(project, conductors).filter((kind) => !carries.includes(kind)) : [];
}
