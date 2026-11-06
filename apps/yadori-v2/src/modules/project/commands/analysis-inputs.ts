import * as z from 'zod';
import { defineCommand, ok, requireEntry } from './command';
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
		(project, { conditions }) => ok({ ...project, conditions })
	),
	defineCommand(
		'finding.dismiss',
		'Dismiss a check by its instance key. It stays visible as dismissed.',
		z.strictObject({ instanceKey: z.string().min(1) }),
		(project, { instanceKey }) => {
			return project.dismissed.includes(instanceKey) ? ok(project) : ok({ ...project, dismissed: [...project.dismissed, instanceKey].sort() });
		}
	),
	defineCommand(
		'finding.restore',
		'Undo the dismissal of a check.',
		z.strictObject({ instanceKey: z.string().min(1) }),
		(project, { instanceKey }) => {
			return ok({ ...project, dismissed: project.dismissed.filter((key) => key !== instanceKey) });
		}
	)
];
