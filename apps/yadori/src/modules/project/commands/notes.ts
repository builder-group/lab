import * as z from 'zod';
import { defineCommand, ok, omit, requireCanvas, requireEntry, requireFree } from './command';
import { SId } from './schemas';

export const noteCommands = [
	defineCommand(
		'note.add',
		'Add text to a canvas.',
		z.strictObject({ id: SId, canvasId: SId, x: z.number(), y: z.number(), text: z.string() }),
		(project, { id, ...note }) => {
			requireFree(project.notes, id, 'Note');
			requireCanvas(project, note.canvasId);
			return ok({ ...project, notes: { ...project.notes, [id]: note } });
		}
	),
	defineCommand(
		'note.update',
		'Change the text or position of a note. A field left out stays as it is.',
		z.strictObject({ id: SId, x: z.number().optional(), y: z.number().optional(), text: z.string().optional() }),
		(project, { id, x, y, text }) => {
			const note = requireEntry(project.notes, id, 'Note');
			return ok({ ...project, notes: { ...project.notes, [id]: { ...note, x: x ?? note.x, y: y ?? note.y, text: text ?? note.text } } });
		}
	),
	defineCommand(
		'note.remove',
		'Remove a note.',
		z.strictObject({ id: SId }),
		(project, { id }) => {
			requireEntry(project.notes, id, 'Note');
			return ok({ ...project, notes: omit(project.notes, id) });
		}
	)
];
