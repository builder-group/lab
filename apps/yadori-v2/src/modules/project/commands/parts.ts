import * as z from 'zod';
import { validatePart, type TCore } from '@/environment/core';
import { CommandFailure, defineCommand, ok, omit, requireEntry, requireFree, statedFacts } from './command';
import { SBody, SFactValue, SId, SLink, SMoney, SName, SNonNegative, SPartDefinition, SPartOrigin, SPrice, SPriceObservation, SPurchaseStatus } from './schemas';

function requireWholeForPieces(part: TCore.PartDefinition, extraQuantity: number): void {
	if (part.unit === 'piece' && !Number.isInteger(extraQuantity)) {
		throw new CommandFailure('conflict', 'A part counted in pieces needs a whole number');
	}
}

export const partCommands = [
	defineCommand(
		'part.add',
		'Add a part to the parts list without placing it. Use placement.add to place it.',
		z.strictObject({ id: SId, definition: SPartDefinition, origin: SPartOrigin.nullable().default(null), extraQuantity: SNonNegative.default(0) }),
		(project, { id, definition, origin, extraQuantity }) => {
			requireFree(project.parts, id, 'Part');
			requireWholeForPieces(definition, extraQuantity);
			const [isDefinitionOk, definitionErr] = validatePart(definition);
			if (!isDefinitionOk) {
				throw new CommandFailure('invalid-input', 'The part definition is invalid', definitionErr);
			}
			const purchase: TCore.Purchase = { status: 'needed', pricePaid: null };
			return ok({ ...project, parts: { ...project.parts, [id]: { definition, origin, extraQuantity, purchase } } });
		}
	),
	defineCommand(
		'part.remove',
		'Remove a part from the parts list. It must not be placed or used as a material.',
		z.strictObject({ id: SId }),
		(project, { id }) => {
			requireEntry(project.parts, id, 'Part');
			const isPlaced = Object.values(project.placements).some((placement) => placement.partId === id);
			const isUsed = Object.values(project.runs).some((run) => run.materialId === id);
			if (isPlaced || isUsed) {
				throw new CommandFailure('conflict', `Part \`${id}\` is still in use`);
			}
			return ok({ ...project, parts: omit(project.parts, id) });
		}
	),
	defineCommand(
		'part.edit',
		'Change what is known about a part on the parts list. A field left out stays as it is. Its pinned definition changes, so this project keeps it.',
		z.strictObject({
			id: SId,
			name: SName.optional(),
			brand: z.string().nullable().optional(),
			category: z.string().nullable().optional(),
			price: SPrice.nullable().optional(),
			body: SBody.nullable().optional(),
			links: z.array(SLink).optional()
		}),
		(project, { id, ...fields }) => {
			const part = requireEntry(project.parts, id, 'Part');
			const known = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
			const definition = { ...part.definition, ...known } as TCore.PartDefinition;
			const [isDefinitionOk, definitionErr] = validatePart(definition);
			if (!isDefinitionOk) {
				throw new CommandFailure('invalid-input', 'The part definition is invalid', definitionErr);
			}
			return ok({ ...project, parts: { ...project.parts, [id]: { ...part, definition } } });
		}
	),
	defineCommand(
		'part.startFrom',
		"Give a part of a person's own what it connects with: the ports, behaviours and drawing of a part to start from. Its name, brand, price and links stay.",
		z.strictObject({ id: SId, definition: SPartDefinition, origin: SPartOrigin.nullable().default(null) }),
		(project, { id, definition, origin }) => {
			const part = requireEntry(project.parts, id, 'Part');
			const next: TCore.PartDefinition = { ...part.definition, category: part.definition.category ?? definition.category, ports: definition.ports, behaviours: definition.behaviours, art: definition.art, artSvg: definition.artSvg, sources: { ...part.definition.sources, ...definition.sources } };
			const [isDefinitionOk, definitionErr] = validatePart(next);
			if (!isDefinitionOk) {
				throw new CommandFailure('invalid-input', 'The part definition is invalid', definitionErr);
			}
			return ok({ ...project, parts: { ...project.parts, [id]: { ...part, definition: next, origin: origin ?? part.origin } } });
		}
	),
	defineCommand(
		'part.setFact',
		'State what is known about a part in this project, such as the rating of the fuse actually fitted. A null value makes it unknown again. It changes this part on the list everywhere it is placed. What an agent states shows as stated by it, and never as the part\'s own sourced fact.',
		z.strictObject({ id: SId, behaviour: SId, name: SId, value: SFactValue.nullable(), unit: z.string().nullable().default(null) }),
		(project, { id, behaviour, name, value, unit }, by) => {
			const part = requireEntry(project.parts, id, 'Part');
			const behaviours = part.definition.behaviours ?? [];
			if (!behaviours.some((candidate) => candidate.type === behaviour)) {
				throw new CommandFailure('not-found', `The part has no behaviour ${behaviour}`);
			}
			let isSet = false;
			const next = behaviours.map((candidate) => {
				if (candidate.type !== behaviour || isSet) {
					return candidate;
				}
				isSet = true;
				const before = candidate.facts?.[name] ?? null;
				const stated = statedFacts({ [name]: before }, { [name]: value != null ? { value, unit, source: null } : null }, by);
				return { ...candidate, facts: { ...candidate.facts, ...stated } };
			});
			return ok({ ...project, parts: { ...project.parts, [id]: { ...part, definition: { ...part.definition, behaviours: next } } } });
		}
	),
	defineCommand(
		'part.addPriceObservation',
		'Record a dated price seen for a part. Observations keep what was recorded and never overwrite each other.',
		z.strictObject({ id: SId, observation: SPriceObservation }),
		(project, { id, observation }) => {
			const part = requireEntry(project.parts, id, 'Part');
			const priceHistory = [...(part.definition.priceHistory ?? []), observation];
			return ok({ ...project, parts: { ...project.parts, [id]: { ...part, definition: { ...part.definition, priceHistory } } } });
		}
	),
	defineCommand(
		'part.setExtraQuantity',
		'Set how much of a part is needed on top of placements and runs, in its unit.',
		z.strictObject({ id: SId, extraQuantity: SNonNegative }),
		(project, { id, extraQuantity }) => {
			const part = requireEntry(project.parts, id, 'Part');
			requireWholeForPieces(part.definition, extraQuantity);
			return ok({ ...project, parts: { ...project.parts, [id]: { ...part, extraQuantity } } });
		}
	),
	defineCommand(
		'part.setPurchaseStatus',
		'Mark a part as needed, ordered or bought.',
		z.strictObject({ id: SId, status: SPurchaseStatus }),
		(project, { id, status }) => {
			const part = requireEntry(project.parts, id, 'Part');
			return ok({ ...project, parts: { ...project.parts, [id]: { ...part, purchase: { ...part.purchase, status } } } });
		}
	),
	defineCommand(
		'part.setPricePaid',
		'Record what was paid in all for a part, or null when unknown.',
		z.strictObject({ id: SId, pricePaid: SMoney.nullable() }),
		(project, { id, pricePaid }) => {
			const part = requireEntry(project.parts, id, 'Part');
			return ok({ ...project, parts: { ...project.parts, [id]: { ...part, purchase: { ...part.purchase, pricePaid } } } });
		}
	)
];
