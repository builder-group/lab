import * as z from 'zod';
import { defineCommand, ok, omit, requireEntry, requireFree } from './command';
import { SId, SName } from './schemas';

export const groupCommands = [
	defineCommand(
		'group.add',
		'Add a group. Placements and frames join with placement.update and frame.update.',
		z.strictObject({ id: SId, name: SName }),
		(project, { id, name }) => {
			requireFree(project.groups, id, 'Group');
			return ok({ ...project, groups: { ...project.groups, [id]: { name } } });
		}
	),
	defineCommand(
		'group.rename',
		'Rename a group.',
		z.strictObject({ id: SId, name: SName }),
		(project, { id, name }) => {
			requireEntry(project.groups, id, 'Group');
			return ok({ ...project, groups: { ...project.groups, [id]: { name } } });
		}
	),
	defineCommand(
		'group.remove',
		'Remove a group. Its members stay, ungrouped.',
		z.strictObject({ id: SId }),
		(project, { id }) => {
			requireEntry(project.groups, id, 'Group');
			const placements = Object.fromEntries(
				Object.entries(project.placements).map(([placementId, placement]) => [placementId, placement.groupId === id ? { ...placement, groupId: null } : placement])
			);
			const frames = Object.fromEntries(
				Object.entries(project.frames).map(([frameId, frame]) => [frameId, frame.groupId === id ? { ...frame, groupId: null } : frame])
			);
			return ok({ ...project, groups: omit(project.groups, id), placements, frames });
		}
	)
];
