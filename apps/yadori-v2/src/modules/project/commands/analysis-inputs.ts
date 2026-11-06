import * as z from 'zod';
import { CommandFailure, defineCommand, ok, omit, requireEntry, statedFacts } from './command';
import { SFacts, SId } from './schemas';

export const analysisInputCommands = [
	defineCommand(
		'scenario.setOn',
		'Turn a placed part on or off in the simulation.',
		z.strictObject({ placementId: SId, isOn: z.boolean() }),
		(project, { placementId, isOn }) => {
			requireEntry(project.placements, placementId, 'Placement');
			const others = project.scenario.on.filter((id) => id !== placementId);
			return ok({ ...project, scenario: { ...project.scenario, on: isOn ? [...others, placementId].sort() : others } });
		}
	),
	defineCommand(
		'scenario.setOpen',
		'Open or close a switch or breaker in the simulation.',
		z.strictObject({ placementId: SId, isOpen: z.boolean() }),
		(project, { placementId, isOpen }) => {
			requireEntry(project.placements, placementId, 'Placement');
			const others = (project.scenario.open ?? []).filter((id) => id !== placementId);
			return ok({ ...project, scenario: { ...project.scenario, open: isOpen ? [...others, placementId].sort() : others } });
		}
	),
	defineCommand(
		'project.setConditions',
		"State conditions for the whole project, as facts. A connection's own conditions win over these.",
		z.strictObject({ conditions: SFacts }),
		(project, { conditions }, by) => ok({ ...project, conditions: statedFacts(project.conditions ?? null, conditions, by) })
	),
	defineCommand(
		'finding.dismiss',
		"Dismiss a check by its instance key. It stays visible as dismissed, as an agent's when an agent did it. An agent can't close an error: its dismissal of one is a proposal with its `reason`, and the error stays open until the person accepts or rejects it. An agent always gives a `reason`.",
		z.strictObject({ instanceKey: z.string().min(1), reason: z.string().trim().min(1).optional() }),
		(project, { instanceKey, reason }, by) => {
			const existing = project.dismissed[instanceKey];
			if (by === 'agent' && reason == null) {
				throw new CommandFailure('invalid-input', 'An agent gives a `reason` for dismissing a check, so the person can judge it.', [{ path: 'reason', message: 'Required of an agent' }]);
			}
			// What the person closed stays theirs. Their press on an agent's dismissal makes it theirs, and keeps why.
			if (by === 'agent' && existing?.by === 'person') {
				return ok(project);
			}
			return ok({ ...project, dismissed: { ...project.dismissed, [instanceKey]: { by, reason: reason ?? existing?.reason ?? null } } });
		}
	),
	defineCommand(
		'finding.restore',
		'Undo the dismissal of a check, or reject a proposal to dismiss one.',
		z.strictObject({ instanceKey: z.string().min(1) }),
		(project, { instanceKey }) => {
			return instanceKey in project.dismissed ? ok({ ...project, dismissed: omit(project.dismissed, instanceKey) }) : ok(project);
		}
	)
];
