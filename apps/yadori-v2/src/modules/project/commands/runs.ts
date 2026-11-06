import * as z from 'zod';
import type { TCore } from '@/environment/core';
import { partShape, placementPoint } from '@/modules/canvas/geometry';
import { simplifyRoute, splitRoute, stretchEnd, stretchStart } from '@/modules/canvas/routes';
import { drawnMetres } from '../drawn-length';
import { kindsNotCarried, materialCarries } from '../material-carries';
import { CommandFailure, defineCommand, ok, omit, requireCanvas, requireEntry, requireFree, requirePortPair, statedFacts } from './command';
import { addPlacement } from './placements';
import { SConductor, SFacts, SId, SNonNegative, SPoint } from './schemas';

function requireMaterial(project: TCore.Project, materialId: string | null, conductors: TCore.Conductor[]): void {
	if (materialId == null) {
		return;
	}
	const { definition } = requireEntry(project.parts, materialId, 'Part');
	if (definition.material == null) {
		throw new CommandFailure('conflict', `Part \`${materialId}\` has no material section`);
	}
	// The same guard as drawing with a roll, so nothing that edits a project can turn a cable into a hose
	const refused = kindsNotCarried(project, conductors, definition);
	if (refused.length > 0) {
		throw new CommandFailure('conflict', `${definition.name} doesn't carry ${refused.join(' or ')}. It carries ${materialCarries(definition)?.join(', ') ?? 'something else'}.`);
	}
}

function withRun(project: TCore.Project, id: string, run: TCore.Run): TCore.Project {
	return { ...project, runs: { ...project.runs, [id]: run } };
}

/** An ID nothing has yet, close to the one asked for */
function freeId(record: Record<string, unknown>, wanted: string): string {
	let id = wanted;
	for (let count = 2; record[id] != null; count++) {
		id = `${wanted}-${String(count)}`;
	}
	return id;
}

type TPoint = { x: number; y: number };

/** Where the route of a connection runs, drawn or straight between its ports */
function routeOf(project: TCore.Project, run: TCore.Run): TPoint[] {
	if (run.route.length >= 2) {
		return run.route;
	}
	const conductor = run.conductors[0] as TCore.Conductor;
	const pointOf = (end: TCore.PortRef): TPoint => {
		const placement = requireEntry(project.placements, end.placementId, 'Placement');
		const shape = partShape(requireEntry(project.parts, placement.partId, 'Part').definition);
		const port = shape.ports.find((one) => one.port.id === end.portId);
		return port != null ? placementPoint(placement, shape, 1, port) : { x: placement.x, y: placement.y };
	};
	const [a, b] = [pointOf(conductor.a), pointOf(conductor.b)];
	return simplifyRoute([a, { x: b.x, y: a.y }, b]);
}

/**
 * Where a part goes on a route: on a straight stretch long enough for it, as near the wanted end as there's room, turned so its
 * ports follow the line, and clear of the parts already there. With no clear spot, the middle of the longest stretch.
 */
function spotOnRoute(project: TCore.Project, canvasId: string, definition: TCore.PartDefinition, portA: string, portB: string, route: TPoint[], near: 'a' | 'b'): { segment: number; cut: TPoint; rotation: number; x: number; y: number; inPoint: TPoint; outPoint: TPoint } {
	const shape = partShape(definition);
	const portOf = (id: string): TPoint => shape.ports.find((one) => one.port.id === id) ?? { x: 0, y: 0 };
	const others = Object.values(project.placements)
		.filter((placement) => placement.canvasId === canvasId)
		.map((placement) => {
			const other = partShape(requireEntry(project.parts, placement.partId, 'Part').definition);
			const isSideways = placement.rotation % 2 === 1;
			return { x: placement.x, y: placement.y, width: isSideways ? other.height : other.width, height: isSideways ? other.width : other.height };
		});

	const at = (segment: number, cut: TPoint) => {
		const from = route[segment] as TPoint;
		const to = route[segment + 1] as TPoint;
		const flow = { x: Math.sign(to.x - from.x), y: Math.sign(to.y - from.y) };
		// The turn whose ports run along the flow, and no turn when several do as well
		const rotation = [0, 1, 2, 3].reduce((best, turn) => {
			const along = (one: number): number => {
				const zero = { x: 0, y: 0, rotation: one } as TCore.Placement;
				const a = placementPoint(zero, shape, 1, portOf(portA));
				const b = placementPoint(zero, shape, 1, portOf(portB));
				return (b.x - a.x) * flow.x + (b.y - a.y) * flow.y;
			};
			return along(turn) > along(best) + 1e-6 ? turn : best;
		}, 0);
		const zero = { x: 0, y: 0, rotation } as TCore.Placement;
		const a = placementPoint(zero, shape, 1, portOf(portA));
		const b = placementPoint(zero, shape, 1, portOf(portB));
		const x = cut.x - (a.x + b.x) / 2;
		const y = cut.y - (a.y + b.y) / 2;
		const isSideways = rotation % 2 === 1;
		const box = { x, y, width: isSideways ? shape.height : shape.width, height: isSideways ? shape.width : shape.height };
		return { segment, cut, rotation, x, y, inPoint: { x: x + a.x, y: y + a.y }, outPoint: { x: x + b.x, y: y + b.y }, box };
	};

	const stretches = route.slice(0, -1).map((from, segment) => {
		const to = route[segment + 1] as TPoint;
		return { segment, from, to, length: Math.hypot(to.x - from.x, to.y - from.y) };
	});
	const ordered = near === 'a' ? stretches : [...stretches].reverse();
	const reach = Math.hypot(shape.width, shape.height) / 2 + 6;
	for (const { segment, from, to, length } of ordered) {
		if (length < reach * 2) {
			continue;
		}
		// From the wanted end along the stretch, a part's reach in from each end
		for (let along = reach; along <= length - reach; along += Math.max(reach / 2, 10)) {
			const distance = near === 'a' ? along : length - along;
			const spot = at(segment, { x: from.x + ((to.x - from.x) * distance) / length, y: from.y + ((to.y - from.y) * distance) / length });
			const isClear = others.every((other) => spot.box.x + spot.box.width + 4 < other.x || other.x + other.width + 4 < spot.box.x || spot.box.y + spot.box.height + 4 < other.y || other.y + other.height + 4 < spot.box.y);
			if (isClear) {
				return spot;
			}
		}
	}
	const longest = stretches.reduce((best, one) => (one.length > best.length ? one : best));
	return at(longest.segment, { x: (longest.from.x + longest.to.x) / 2, y: (longest.from.y + longest.to.y) / 2 });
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
		(project, { id, conditions, ...run }, by) => {
			requireFree(project.runs, id, 'Run');
			requireCanvas(project, run.canvasId);
			for (const conductor of run.conductors) {
				requirePortPair(project, conductor.a, conductor.b, run.canvasId);
			}
			requireMaterial(project, run.materialId, run.conductors);
			const length: TCore.RunLength = { metres: drawnMetres(run.route), status: 'drawn' };
			return ok(withRun(project, id, { ...run, conditions: conditions != null ? statedFacts(null, conditions, by) : null, length }));
		}
	),
	defineCommand(
		'run.setRoute',
		'Change the route. A drawn length follows it; a confirmed length stays.',
		z.strictObject({ id: SId, route: z.array(SPoint) }),
		(project, { id, route }) => {
			const run = requireEntry(project.runs, id, 'Run');
			const length: TCore.RunLength = run.length.status === 'drawn' ? { metres: drawnMetres(route), status: 'drawn' } : run.length;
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
			requireMaterial(project, run.materialId, conductors);
			return ok(withRun(project, id, { ...run, conductors }));
		}
	),
	defineCommand(
		'run.setMaterial',
		'Choose the material of a connection, or null for undecided.',
		z.strictObject({ id: SId, materialId: SId.nullable() }),
		(project, { id, materialId }) => {
			const run = requireEntry(project.runs, id, 'Run');
			requireMaterial(project, materialId, run.conductors);
			return ok(withRun(project, id, { ...run, materialId }));
		}
	),
	defineCommand(
		'run.confirmLength',
		"Confirm the real length of a connection, in metres. Length-based checks use only this. An agent's shows as stated by it.",
		z.strictObject({ id: SId, metres: SNonNegative }),
		(project, { id, metres }, by) => {
			const run = requireEntry(project.runs, id, 'Run');
			// A person's confirmed length stays theirs when an agent only says the same
			const isSame = run.length.status === 'confirmed' && run.length.metres === metres && by === 'agent';
			return ok(withRun(project, id, { ...run, length: isSame ? run.length : { metres, status: 'confirmed', by } }));
		}
	),
	defineCommand(
		'run.unconfirmLength',
		'Go back to the length drawn on the canvas.',
		z.strictObject({ id: SId }),
		(project, { id }) => {
			const run = requireEntry(project.runs, id, 'Run');
			return ok(withRun(project, id, { ...run, length: { metres: drawnMetres(run.route), status: 'drawn' } }));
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
		(project, { id, conditions }, by) => {
			const run = requireEntry(project.runs, id, 'Run');
			return ok(withRun(project, id, { ...run, conditions: conditions != null ? statedFacts(run.conditions, conditions, by) : null }));
		}
	),
	defineCommand(
		'run.insertPart',
		'Put a part on the parts list into a connection: it is placed on the line, and the connection becomes two with the same material. `portA` faces the end `a`, `portB` the end `b`, and `near` says which end it sits closer to.',
		z.strictObject({ id: SId, partId: SId, portA: SId, portB: SId, near: z.enum(['a', 'b']).default('a') }),
		(project, { id, partId, portA, portB, near }) => {
			const run = requireEntry(project.runs, id, 'Run');
			const conductor = run.conductors[0];
			if (conductor == null || run.conductors.length !== 1) {
				throw new CommandFailure('conflict', 'A part goes into a connection with one conductor');
			}
			const { definition } = requireEntry(project.parts, partId, 'Part');
			for (const port of [portA, portB]) {
				if (!(definition.ports ?? []).some((one) => one.id === port)) {
					throw new CommandFailure('not-found', `Part \`${partId}\` has no port \`${port}\``);
				}
			}
			const route = routeOf(project, run);
			const spot = spotOnRoute(project, run.canvasId, definition, portA, portB, route, near);
			const [before, after] = splitRoute(route, spot.segment, spot.cut);
			const placementId = freeId(project.placements, `${id}-${partId.split('/').at(-1) ?? partId}`);
			const ends = [conductor.a, conductor.b].map((end) => requireEntry(project.placements, end.placementId, 'Placement'));
			const frameId = ends[0]?.frameId === ends[1]?.frameId ? (ends[0]?.frameId ?? null) : null;
			const placed = addPlacement(project, placementId, { canvasId: run.canvasId, partId, x: spot.x, y: spot.y, rotation: spot.rotation, frameId, groupId: null, label: null });
			const routeIn = simplifyRoute(stretchEnd(before, spot.inPoint));
			const routeOut = simplifyRoute(stretchStart(after, spot.outPoint));
			const shared = { canvasId: run.canvasId, materialId: run.materialId, conditions: run.conditions };
			const idA = freeId(placed.runs, `${id}-a`);
			const idB = freeId({ ...placed.runs, [idA]: run }, `${id}-b`);
			const runs = {
				...omit(placed.runs, id),
				[idA]: { ...shared, route: routeIn, extraMetres: run.extraMetres, conductors: [{ a: conductor.a, b: { placementId, portId: portA } }], length: { metres: drawnMetres(routeIn), status: 'drawn' as const } },
				[idB]: { ...shared, route: routeOut, extraMetres: 0, conductors: [{ a: { placementId, portId: portB }, b: conductor.b }], length: { metres: drawnMetres(routeOut), status: 'drawn' as const } }
			};
			return ok({ ...placed, runs });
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
