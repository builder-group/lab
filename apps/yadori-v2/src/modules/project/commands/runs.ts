import * as z from 'zod';
import type { TCore } from '@/environment/core';
import { drawnMetres } from '../drawn-length';
import { CommandFailure, defineCommand, ok, omit, requireCanvas, requireEntry, requireFree, requirePortPair } from './command';
import { SConductor, SFacts, SId, SNonNegative, SPoint } from './schemas';

function requireMaterial(project: TCore.Project, materialId: string | null): void {
	if (materialId != null && requireEntry(project.parts, materialId, 'Part').definition.material == null) {
		throw new CommandFailure('conflict', `Part \`${materialId}\` has no material section`);
	}
}

function withRun(project: TCore.Project, id: string, run: TCore.Run): TCore.Project {
	return { ...project, runs: { ...project.runs, [id]: run } };
}

export const runCommands = [
	defineCommand(
		'run.add',
		'Add a connection between ports. With materialId left out, it starts undecided.',
		z.strictObject({
			id: SId,
			canvasId: SId,
			materialId: SId.nullable().default(null),
			route: z.array(SPoint).default([]),
			extraMetres: SNonNegative.default(0),
			conductors: z.array(SConductor),
			conditions: SFacts.nullable().default(null)
		}),
		(project, { id, ...run }) => {
			requireFree(project.runs, id, 'Run');
			requireCanvas(project, run.canvasId);
			requireMaterial(project, run.materialId);
			for (const conductor of run.conductors) {
				requirePortPair(project, conductor.a, conductor.b, run.canvasId);
			}
			const length: TCore.RunLength = { metres: drawnMetres(project, run.canvasId, run.route), status: 'drawn' };
			return ok(withRun(project, id, { ...run, length }));
		}
	),
	defineCommand(
		'run.setRoute',
		'Change the route. A drawn length follows it; a confirmed length stays.',
		z.strictObject({ id: SId, route: z.array(SPoint) }),
		(project, { id, route }) => {
			const run = requireEntry(project.runs, id, 'Run');
			const length: TCore.RunLength = run.length.status === 'drawn' ? { metres: drawnMetres(project, run.canvasId, route), status: 'drawn' } : run.length;
			return ok(withRun(project, id, { ...run, route, length }));
		}
	),
	defineCommand(
		'run.setConductors',
		'Change which ports a connection joins.',
		z.strictObject({ id: SId, conductors: z.array(SConductor) }),
		(project, { id, conductors }) => {
			const run = requireEntry(project.runs, id, 'Run');
			for (const conductor of conductors) {
				requirePortPair(project, conductor.a, conductor.b, run.canvasId);
			}
			return ok(withRun(project, id, { ...run, conductors }));
		}
	),
	defineCommand(
		'run.setMaterial',
		'Choose the material of a connection, or null for undecided.',
		z.strictObject({ id: SId, materialId: SId.nullable() }),
		(project, { id, materialId }) => {
			const run = requireEntry(project.runs, id, 'Run');
			requireMaterial(project, materialId);
			return ok(withRun(project, id, { ...run, materialId }));
		}
	),
	defineCommand(
		'run.confirmLength',
		'Confirm the real length of a connection, in metres. Length-based checks use only this.',
		z.strictObject({ id: SId, metres: SNonNegative }),
		(project, { id, metres }) => {
			const run = requireEntry(project.runs, id, 'Run');
			return ok(withRun(project, id, { ...run, length: { metres, status: 'confirmed' } }));
		}
	),
	defineCommand(
		'run.unconfirmLength',
		'Go back to the length drawn on the canvas.',
		z.strictObject({ id: SId }),
		(project, { id }) => {
			const run = requireEntry(project.runs, id, 'Run');
			return ok(withRun(project, id, { ...run, length: { metres: drawnMetres(project, run.canvasId, run.route), status: 'drawn' } }));
		}
	),
	defineCommand(
		'run.setExtraMetres',
		'Set the spare metres this connection takes from its roll.',
		z.strictObject({ id: SId, extraMetres: SNonNegative }),
		(project, { id, extraMetres }) => {
			const run = requireEntry(project.runs, id, 'Run');
			return ok(withRun(project, id, { ...run, extraMetres }));
		}
	),
	defineCommand(
		'run.setConditions',
		'Set the installation conditions of a connection, as facts, or null.',
		z.strictObject({ id: SId, conditions: SFacts.nullable() }),
		(project, { id, conditions }) => {
			const run = requireEntry(project.runs, id, 'Run');
			return ok(withRun(project, id, { ...run, conditions }));
		}
	),
	defineCommand(
		'run.remove',
		'Remove a connection.',
		z.strictObject({ id: SId }),
		(project, { id }) => {
			requireEntry(project.runs, id, 'Run');
			return ok({ ...project, runs: omit(project.runs, id) });
		}
	)
];
