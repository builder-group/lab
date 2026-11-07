import * as z from 'zod';
import { defineCommand, ok, omit, requireEntry, requireFree, requirePort, requirePortPair } from './command';
import { SId, SPortRef } from './schemas';

export const jointCommands = [
	defineCommand(
		'joint.add',
		'Join two ports with no cable, such as a fuse bolted to a battery.',
		z.strictObject({ id: SId, a: SPortRef, b: SPortRef }),
		(project, { id, a, b }) => {
			requireFree(project.joints, id, 'Joint');
			requirePortPair(project, a, b, requirePort(project, a).canvasId);
			return ok({ ...project, joints: { ...project.joints, [id]: { a, b } } });
		}
	),
	defineCommand(
		'joint.remove',
		'Remove a joint.',
		z.strictObject({ id: SId }),
		(project, { id }) => {
			requireEntry(project.joints, id, 'Joint');
			return ok({ ...project, joints: omit(project.joints, id) });
		}
	)
];
