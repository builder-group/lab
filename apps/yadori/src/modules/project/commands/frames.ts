import * as z from 'zod';
import type { TCore } from '@/environment/core';
import { isInsideFrame } from '../drawn-length';
import { CommandFailure, defineCommand, ok, omit, requireCanvas, requireEntry, requireFree } from './command';
import { SId, SName, SPositive } from './schemas';

function requireParentOnCanvas(project: TCore.Project, id: string, parentId: string | null, canvasId: string): void {
	let ancestorId = parentId;
	while (ancestorId != null) {
		const ancestor = requireEntry(project.frames, ancestorId, 'Frame');
		if (ancestorId === id) {
			throw new CommandFailure('conflict', "A frame can't sit inside itself");
		}
		if (ancestor.canvasId !== canvasId) {
			throw new CommandFailure('conflict', `Frame \`${ancestorId}\` is on another canvas`);
		}
		ancestorId = ancestor.parentId ?? null;
	}
}

/** A frame and every frame nested in it */
function withDescendants(project: TCore.Project, id: string): Set<string> {
	const ids = new Set([id]);
	let isGrowing = true;
	while (isGrowing) {
		isGrowing = false;
		for (const [frameId, frame] of Object.entries(project.frames)) {
			if (frame.parentId != null && ids.has(frame.parentId) && !ids.has(frameId)) {
				ids.add(frameId);
				isGrowing = true;
			}
		}
	}
	return ids;
}

export const frameCommands = [
	defineCommand(
		'frame.add',
		'Add a frame. Marking it real size says the distances drawn inside it mean real distances.',
		z.strictObject({
			id: SId,
			canvasId: SId,
			name: SName,
			x: z.number(),
			y: z.number(),
			width: SPositive,
			height: SPositive,
			isRealSize: z.boolean().default(false),
			groupId: SId.nullable().default(null),
			parentId: SId.nullable().default(null)
		}),
		(project, { id, ...frame }) => {
			requireFree(project.frames, id, 'Frame');
			requireCanvas(project, frame.canvasId);
			if (frame.groupId != null) {
				requireEntry(project.groups, frame.groupId, 'Group');
			}
			requireParentOnCanvas(project, id, frame.parentId, frame.canvasId);
			return ok({ ...project, frames: { ...project.frames, [id]: frame } });
		}
	),
	defineCommand(
		'frame.update',
		'Change a frame without moving what it holds. A field left out stays as it is.',
		z.strictObject({
			id: SId,
			name: SName.optional(),
			x: z.number().optional(),
			y: z.number().optional(),
			width: SPositive.optional(),
			height: SPositive.optional(),
			isRealSize: z.boolean().optional(),
			groupId: SId.nullable().optional(),
			parentId: SId.nullable().optional()
		}),
		(project, { id, name, x, y, width, height, isRealSize, groupId, parentId }) => {
			const frame = requireEntry(project.frames, id, 'Frame');
			if (groupId != null) {
				requireEntry(project.groups, groupId, 'Group');
			}
			const next: TCore.Frame = {
				...frame,
				name: name ?? frame.name,
				x: x ?? frame.x,
				y: y ?? frame.y,
				width: width ?? frame.width,
				height: height ?? frame.height,
				isRealSize: isRealSize ?? frame.isRealSize,
				groupId: groupId === undefined ? frame.groupId : groupId,
				parentId: parentId === undefined ? (frame.parentId ?? null) : parentId
			};
			requireParentOnCanvas(project, id, next.parentId ?? null, frame.canvasId);
			return ok({ ...project, frames: { ...project.frames, [id]: next } });
		}
	),
	defineCommand(
		'frame.move',
		'Move a frame with the frames, placements, notes and route points inside it. Parts keep their connections.',
		z.strictObject({ id: SId, x: z.number(), y: z.number() }),
		(project, { id, x, y }) => {
			const frame = requireEntry(project.frames, id, 'Frame');
			const dx = x - frame.x;
			const dy = y - frame.y;
			const moved = withDescendants(project, id);
			const frames = Object.fromEntries(
				Object.entries(project.frames).map(([frameId, other]) => [frameId, moved.has(frameId) ? { ...other, x: other.x + dx, y: other.y + dy } : other])
			);
			const movedPlacements = new Set<string>();
			const placements = Object.fromEntries(
				Object.entries(project.placements).map(([placementId, placement]) => {
					if (placement.frameId == null || !moved.has(placement.frameId)) {
						return [placementId, placement];
					}
					movedPlacements.add(placementId);
					return [placementId, { ...placement, x: placement.x + dx, y: placement.y + dy }];
				})
			);
			const notes = Object.fromEntries(
				Object.entries(project.notes).map(([noteId, note]) => [
					noteId,
					note.canvasId === frame.canvasId && isInsideFrame(frame, note) ? { ...note, x: note.x + dx, y: note.y + dy } : note
				])
			);
			const runs = Object.fromEntries(
				Object.entries(project.runs).map(([runId, run]) => {
					const isCarried = run.conductors.length > 0 && run.conductors.every((conductor) => movedPlacements.has(conductor.a.placementId) && movedPlacements.has(conductor.b.placementId));
					if (!isCarried) {
						return [runId, run];
					}
					return [runId, { ...run, route: run.route.map((point) => ({ x: point.x + dx, y: point.y + dy })) }];
				})
			);
			return ok({ ...project, frames, placements, notes, runs });
		}
	),
	defineCommand(
		'frame.remove',
		'Remove a frame. What it holds stays where it is.',
		z.strictObject({ id: SId }),
		(project, { id }) => {
			requireEntry(project.frames, id, 'Frame');
			const parentId = requireEntry(project.frames, id, 'Frame').parentId ?? null;
			const placements = Object.fromEntries(
				Object.entries(project.placements).map(([placementId, placement]) => [placementId, placement.frameId === id ? { ...placement, frameId: parentId } : placement])
			);
			const frames = Object.fromEntries(
				Object.entries(omit(project.frames, id)).map(([frameId, frame]) => [frameId, frame.parentId === id ? { ...frame, parentId } : frame])
			);
			return ok({ ...project, frames, placements });
		}
	)
];
