import * as z from 'zod';
import type { TCore } from '@/environment/core';
import { isInsideFrame, refreshDrawnLengths } from '../drawn-length';
import { defineCommand, ok, omit, requireCanvas, requireEntry, requireFree } from './command';
import { SId, SName, SPositive } from './schemas';

export const frameCommands = [
	defineCommand(
		'frame.add',
		'Add a frame. A real-size frame makes distances drawn inside it real.',
		z.strictObject({
			id: SId,
			canvasId: SId,
			name: SName,
			x: z.number(),
			y: z.number(),
			width: SPositive,
			height: SPositive,
			isRealSize: z.boolean().default(false),
			groupId: SId.nullable().default(null)
		}),
		(project, { id, ...frame }) => {
			requireFree(project.frames, id, 'Frame');
			requireCanvas(project, frame.canvasId);
			if (frame.groupId != null) {
				requireEntry(project.groups, frame.groupId, 'Group');
			}
			return ok(refreshDrawnLengths({ ...project, frames: { ...project.frames, [id]: frame } }));
		}
	),
	defineCommand(
		'frame.update',
		'Change a frame without moving what it holds. A field left out stays as it is.',
		z.strictObject({
			id: SId,
			name: SName.optional(),
			width: SPositive.optional(),
			height: SPositive.optional(),
			isRealSize: z.boolean().optional(),
			groupId: SId.nullable().optional()
		}),
		(project, { id, name, width, height, isRealSize, groupId }) => {
			const frame = requireEntry(project.frames, id, 'Frame');
			if (groupId != null) {
				requireEntry(project.groups, groupId, 'Group');
			}
			const next: TCore.Frame = {
				...frame,
				name: name ?? frame.name,
				width: width ?? frame.width,
				height: height ?? frame.height,
				isRealSize: isRealSize ?? frame.isRealSize,
				groupId: groupId === undefined ? frame.groupId : groupId
			};
			return ok(refreshDrawnLengths({ ...project, frames: { ...project.frames, [id]: next } }));
		}
	),
	defineCommand(
		'frame.move',
		'Move a frame with the placements and route points inside it.',
		z.strictObject({ id: SId, x: z.number(), y: z.number() }),
		(project, { id, x, y }) => {
			const frame = requireEntry(project.frames, id, 'Frame');
			const dx = x - frame.x;
			const dy = y - frame.y;
			const placements = Object.fromEntries(
				Object.entries(project.placements).map(([placementId, placement]) => [
					placementId,
					placement.frameId === id ? { ...placement, x: placement.x + dx, y: placement.y + dy } : placement
				])
			);
			const runs = Object.fromEntries(
				Object.entries(project.runs).map(([runId, run]) => [
					runId,
					run.canvasId === frame.canvasId
						? { ...run, route: run.route.map((point) => (isInsideFrame(frame, point) ? { x: point.x + dx, y: point.y + dy } : point)) }
						: run
				])
			);
			return ok(refreshDrawnLengths({ ...project, frames: { ...project.frames, [id]: { ...frame, x, y } }, placements, runs }));
		}
	),
	defineCommand(
		'frame.remove',
		'Remove a frame. What it holds stays where it is.',
		z.strictObject({ id: SId }),
		(project, { id }) => {
			requireEntry(project.frames, id, 'Frame');
			const placements = Object.fromEntries(
				Object.entries(project.placements).map(([placementId, placement]) => [placementId, placement.frameId === id ? { ...placement, frameId: null } : placement])
			);
			return ok(refreshDrawnLengths({ ...project, frames: omit(project.frames, id), placements }));
		}
	)
];
