import * as z from 'zod';
import type { TCore } from '@/environment/core';
import { CommandFailure, defineCommand, ok, omit, requireCanvas, requireEntry, requireFree } from './command';
import { SId, SRotation } from './schemas';

function requireFrameOnCanvas(project: TCore.Project, frameId: string | null, canvasId: string): void {
	if (frameId != null && requireEntry(project.frames, frameId, 'Frame').canvasId !== canvasId) {
		throw new CommandFailure('conflict', `Frame \`${frameId}\` is on another canvas`);
	}
}

function touches(port: TCore.PortRef, placementId: string): boolean {
	return port.placementId === placementId;
}

/** Joints and conductors go with the placement, and so does a run left with no conductors */
function removeConnectionsOf(project: TCore.Project, placementId: string): TCore.Project {
	const joints = Object.fromEntries(Object.entries(project.joints).filter(([, joint]) => !touches(joint.a, placementId) && !touches(joint.b, placementId)));
	const runs: Record<string, TCore.Run> = {};
	for (const [id, run] of Object.entries(project.runs)) {
		const conductors = run.conductors.filter((conductor) => !touches(conductor.a, placementId) && !touches(conductor.b, placementId));
		if (conductors.length === run.conductors.length) {
			runs[id] = run;
		} else if (conductors.length > 0) {
			runs[id] = { ...run, conductors };
		}
	}
	return { ...project, joints, runs };
}

/** Places a part that's on the list. It takes one from what the list still wants, and lands on top of what's there. */
export function addPlacement(project: TCore.Project, id: string, placement: Omit<TCore.Placement, 'order'>): TCore.Project {
	const part = requireEntry(project.parts, placement.partId, 'Part');
	const parts = part.extraQuantity >= 1 ? { ...project.parts, [placement.partId]: { ...part, extraQuantity: part.extraQuantity - 1 } } : project.parts;
	const order = Math.max(0, ...Object.values(project.placements).map((other) => (other.canvasId === placement.canvasId ? (other.order ?? 0) + 1 : 0)));
	return { ...project, parts, placements: { ...project.placements, [id]: { ...placement, order } } };
}

export const placementCommands = [
	defineCommand(
		'placement.add',
		'Place a part that is already on the parts list onto a canvas. It takes one from what the list still wants, if any.',
		z.strictObject({
			id: SId,
			canvasId: SId,
			partId: SId,
			x: z.number(),
			y: z.number(),
			rotation: SRotation.default(0),
			frameId: SId.nullable().default(null),
			groupId: SId.nullable().default(null),
			label: z.string().nullable().default(null)
		}),
		(project, { id, ...placement }) => {
			requireFree(project.placements, id, 'Placement');
			requireCanvas(project, placement.canvasId);
			requireEntry(project.parts, placement.partId, 'Part');
			requireFrameOnCanvas(project, placement.frameId, placement.canvasId);
			if (placement.groupId != null) {
				requireEntry(project.groups, placement.groupId, 'Group');
			}
			return ok(addPlacement(project, id, placement));
		}
	),
	defineCommand(
		'placement.move',
		'Move a placement. Coalesce the moves of a drag with a gesture.',
		z.strictObject({ id: SId, x: z.number(), y: z.number() }),
		(project, { id, x, y }) => {
			const placement = requireEntry(project.placements, id, 'Placement');
			return ok({ ...project, placements: { ...project.placements, [id]: { ...placement, x, y } } });
		}
	),
	defineCommand(
		'placement.setOrder',
		'Set the drawing order of placements on a canvas, back to front.',
		z.strictObject({ ids: z.array(SId) }),
		(project, { ids }) => {
			const placements = { ...project.placements };
			ids.forEach((id, order) => {
				placements[id] = { ...requireEntry(project.placements, id, 'Placement'), order };
			});
			return ok({ ...project, placements });
		}
	),
	defineCommand(
		'placement.rotate',
		'Set a placement to a number of quarter turns, 0 to 3.',
		z.strictObject({ id: SId, rotation: SRotation }),
		(project, { id, rotation }) => {
			const placement = requireEntry(project.placements, id, 'Placement');
			return ok({ ...project, placements: { ...project.placements, [id]: { ...placement, rotation } } });
		}
	),
	defineCommand(
		'placement.setPart',
		'Swap what a placement is for another part on the parts list, with the same ports where anything is connected. A part left with no placement, nothing else wanted and nothing bought goes from the list.',
		z.strictObject({ id: SId, partId: SId }),
		(project, { id, partId }) => {
			const placement = requireEntry(project.placements, id, 'Placement');
			const { definition } = requireEntry(project.parts, partId, 'Part');
			const ends = [...Object.values(project.runs).flatMap((run) => run.conductors.flatMap((conductor) => [conductor.a, conductor.b])), ...Object.values(project.joints).flatMap((joint) => [joint.a, joint.b])];
			for (const end of ends.filter((one) => touches(one, id))) {
				if (!(definition.ports ?? []).some((port) => port.id === end.portId)) {
					throw new CommandFailure('conflict', `Part \`${partId}\` has no port \`${end.portId}\`, and something is connected there`);
				}
			}
			const old = project.parts[placement.partId];
			const isStillUsed = placement.partId === partId || Object.values(project.placements).some((other) => other !== placement && other.partId === placement.partId);
			const parts = old != null && !isStillUsed && old.extraQuantity === 0 && old.purchase.status === 'needed' ? omit(project.parts, placement.partId) : project.parts;
			return ok({ ...project, parts, placements: { ...project.placements, [id]: { ...placement, partId } } });
		}
	),
	defineCommand(
		'placement.update',
		'Change the label, frame or group of a placement. A field left out stays as it is.',
		z.strictObject({ id: SId, label: z.string().nullable().optional(), frameId: SId.nullable().optional(), groupId: SId.nullable().optional() }),
		(project, { id, label, frameId, groupId }) => {
			const placement = requireEntry(project.placements, id, 'Placement');
			if (frameId !== undefined) {
				requireFrameOnCanvas(project, frameId, placement.canvasId);
			}
			if (groupId != null) {
				requireEntry(project.groups, groupId, 'Group');
			}
			const next: TCore.Placement = { ...placement, label: label === undefined ? placement.label : label, frameId: frameId === undefined ? placement.frameId : frameId, groupId: groupId === undefined ? placement.groupId : groupId };
			return ok({ ...project, placements: { ...project.placements, [id]: next } });
		}
	),
	defineCommand(
		'placement.remove',
		'Remove a placement. The part stays on the parts list. Its connections go with it.',
		z.strictObject({ id: SId }),
		(project, { id }) => {
			requireEntry(project.placements, id, 'Placement');
			const open = project.scenario.open?.filter((placementId) => placementId !== id);
			const scenario = { ...project.scenario, on: project.scenario.on.filter((placementId) => placementId !== id), ...(open != null ? { open } : {}) };
			return ok({ ...removeConnectionsOf(project, id), placements: omit(project.placements, id), scenario });
		}
	)
];
