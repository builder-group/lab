import type { TCore } from '@/environment/core';

/** What a placement is called: its own label, or its part's name */
export function placementName(project: TCore.Project, placementId: string): string {
	const placement = project.placements[placementId];
	if (placement == null) {
		return placementId;
	}
	return placement.label ?? project.parts[placement.partId]?.definition.name ?? placement.partId;
}

export function portName(project: TCore.Project, port: TCore.PortRef): string {
	const placement = project.placements[port.placementId];
	const part = placement != null ? project.parts[placement.partId] : null;
	return part?.definition.ports?.find((candidate) => candidate.id === port.portId)?.name ?? port.portId;
}

/** Where a connection runs, as `Fuses to Pump` */
export function connectionName(project: TCore.Project, runId: string): string {
	const conductor = project.runs[runId]?.conductors[0];
	return conductor != null ? `${placementName(project, conductor.a.placementId)} to ${placementName(project, conductor.b.placementId)}` : runId;
}

export function jointName(project: TCore.Project, jointId: string): string {
	const joint = project.joints[jointId];
	return joint != null ? `${placementName(project, joint.a.placementId)} to ${placementName(project, joint.b.placementId)}` : jointId;
}
