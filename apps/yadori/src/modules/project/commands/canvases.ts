import * as z from 'zod';
import { defineCommand, ok, requireCanvas, CommandFailure } from './command';
import { SCanvasKind, SId, SName } from './schemas';

export const canvasCommands = [
	defineCommand(
		'canvas.add',
		'Add a canvas. The parts list spans all canvases.',
		z.strictObject({ id: SId, name: SName, kind: SCanvasKind.default('connections') }),
		(project, { id, name, kind }) => {
			if (project.canvases.some((canvas) => canvas.id === id)) {
				throw new CommandFailure('conflict', `Canvas \`${id}\` already exists`);
			}
			return ok({ ...project, canvases: [...project.canvases, { id, name, kind }] });
		}
	),
	defineCommand(
		'canvas.rename',
		'Rename a canvas.',
		z.strictObject({ id: SId, name: SName }),
		(project, { id, name }) => {
			requireCanvas(project, id);
			return ok({ ...project, canvases: project.canvases.map((canvas) => (canvas.id === id ? { ...canvas, name } : canvas)) });
		}
	),
	defineCommand(
		'canvas.remove',
		'Remove an empty canvas. A project keeps at least one.',
		z.strictObject({ id: SId }),
		(project, { id }) => {
			requireCanvas(project, id);
			if (project.canvases.length === 1) {
				throw new CommandFailure('conflict', 'A project keeps at least one canvas');
			}
			const holdsSomething = [project.placements, project.frames, project.runs, project.notes].some((items) =>
				Object.values(items).some((item) => item.canvasId === id)
			);
			if (holdsSomething) {
				throw new CommandFailure('conflict', `Canvas \`${id}\` still holds things`);
			}
			return ok({ ...project, canvases: project.canvases.filter((canvas) => canvas.id !== id) });
		}
	)
];
