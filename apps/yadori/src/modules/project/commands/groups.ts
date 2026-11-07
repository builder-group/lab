import * as z from 'zod';
import { CommandFailure, defineCommand, ok, omit, requireEntry, requireFree } from './command';
import { SId, SName } from './schemas';

export const groupCommands = [
	defineCommand(
		'group.add',
		'Add a group. Placements and frames join with placement.update and frame.update.',
		z.strictObject({ id: SId, name: SName, parentId: SId.nullable().default(null) }),
		(project, { id, name, parentId }) => {
			requireFree(project.groups, id, 'Group');
			if (parentId != null) {
				requireEntry(project.groups, parentId, 'Group');
			}
			return ok({ ...project, groups: { ...project.groups, [id]: { name, parentId } } });
		}
	),
	defineCommand(
		'group.rename',
		'Rename a group.',
		z.strictObject({ id: SId, name: SName }),
		(project, { id, name }) => {
			const group = requireEntry(project.groups, id, 'Group');
			return ok({ ...project, groups: { ...project.groups, [id]: { ...group, name } } });
		}
	),
	defineCommand(
		'group.setParent',
		'Put a group inside another group, or take it out with null.',
		z.strictObject({ id: SId, parentId: SId.nullable() }),
		(project, { id, parentId }) => {
			const group = requireEntry(project.groups, id, 'Group');
			let ancestorId = parentId;
			while (ancestorId != null) {
				if (ancestorId === id) {
					throw new CommandFailure('conflict', "A group can't sit inside itself");
				}
				ancestorId = requireEntry(project.groups, ancestorId, 'Group').parentId ?? null;
			}
			return ok({ ...project, groups: { ...project.groups, [id]: { ...group, parentId } } });
		}
	),
	defineCommand(
		'group.remove',
		'Remove a group. Its members stay, in the group that held it, if any.',
		z.strictObject({ id: SId }),
		(project, { id }) => {
			const parentId = requireEntry(project.groups, id, 'Group').parentId ?? null;
			const placements = Object.fromEntries(
				Object.entries(project.placements).map(([placementId, placement]) => [placementId, placement.groupId === id ? { ...placement, groupId: parentId } : placement])
			);
			const frames = Object.fromEntries(
				Object.entries(project.frames).map(([frameId, frame]) => [frameId, frame.groupId === id ? { ...frame, groupId: parentId } : frame])
			);
			const groups = Object.fromEntries(
				Object.entries(omit(project.groups, id)).map(([groupId, group]) => [groupId, group.parentId === id ? { ...group, parentId } : group])
			);
			return ok({ ...project, groups, placements, frames });
		}
	)
];
