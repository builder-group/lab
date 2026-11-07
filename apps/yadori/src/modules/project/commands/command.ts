import { Err, Ok, type TResult } from 'tuple-result';
import type * as z from 'zod';
import type { TCore } from '@/environment/core';

export type TCommandResult = TResult<TCore.Project, TCommandError>;

export interface TCommandError {
	code: 'unknown-command' | 'invalid-input' | 'not-found' | 'conflict';
	command: string;
	message: string;
	/** Where the input was wrong, for `invalid-input` */
	issues?: { path: string; message: string; code?: string }[];
}

/**
 * Who a command runs for. `pack` is a part the app has compared word for word with a loaded pack, so what it brings is the
 * pack's own and nobody's word, whoever asked for it. Only the app gives it, after that comparison, and never from a call's input.
 */
export type TCommandActor = TCore.Actor | 'pack';

/** A named edit: a strict input shape and a pure function from document to document */
export interface TCommand {
	name: string;
	description: string;
	schema: z.ZodType;
	apply: (project: TCore.Project, input: never, by: TCore.Actor) => TCommandResult;
}

export function defineCommand<TSchema extends z.ZodType>(
	name: string,
	description: string,
	schema: TSchema,
	apply: (project: TCore.Project, input: z.output<TSchema>, by: TCore.Actor) => TCommandResult
): TCommand {
	return { name, description, schema, apply: apply as TCommand['apply'] };
}

/** Thrown inside a command when a reference doesn't hold. `applyCommand` turns it into a result, so commands read straight. */
export class CommandFailure extends Error {
	constructor(
		readonly code: 'not-found' | 'conflict' | 'invalid-input',
		message: string,
		readonly issues?: TCommandError['issues']
	) {
		super(message);
	}
}

export function ok(project: TCore.Project): TCommandResult {
	return Ok(project);
}

export function failed(code: TCommandError['code'], command: string, message: string, issues?: TCommandError['issues']): TCommandResult {
	return Err({ code, command, message, issues });
}

export function omit<T>(record: Record<string, T>, key: string): Record<string, T> {
	const rest = { ...record };
	// eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- A copy made one line up, for a key from input
	delete rest[key];
	return rest;
}

export function requireEntry<T>(record: Record<string, T>, id: string, what: string): T {
	const entry = record[id];
	if (entry == null) {
		throw new CommandFailure('not-found', `${what} \`${id}\` doesn't exist`);
	}
	return entry;
}

export function requireFree(record: Record<string, unknown>, id: string, what: string): void {
	if (record[id] != null) {
		throw new CommandFailure('conflict', `${what} \`${id}\` already exists`);
	}
}

export function requireCanvas(project: TCore.Project, id: string): TCore.Canvas {
	const canvas = project.canvases.find((candidate) => candidate.id === id);
	if (canvas == null) {
		throw new CommandFailure('not-found', `Canvas \`${id}\` doesn't exist`);
	}
	return canvas;
}

type TFacts = Record<string, TCore.Fact<TCore.FactValue>>;

function isSameFact(a: TCore.Fact<TCore.FactValue> | undefined, b: TCore.Fact<TCore.FactValue> | undefined): boolean {
	return a != null && b != null && a.unit === b.unit && JSON.stringify(a.value) === JSON.stringify(b.value);
}

/**
 * Facts as now stated, each saying who stated it. One that keeps its value keeps its author, so changing one condition
 * doesn't claim the others. An agent's word has no source to name: it counts as stated, not as a part's own sourced fact.
 */
export function statedFacts(previous: TFacts | null, next: TFacts, by: TCore.Actor): TFacts {
	const facts: TFacts = {};
	for (const [name, fact] of Object.entries(next)) {
		const before = previous?.[name];
		if (fact == null || isSameFact(before, fact)) {
			facts[name] = fact != null ? (before ?? fact) : null;
		} else if (by === 'agent' && fact.source != null) {
			throw new CommandFailure('invalid-input', `\`${name}\` names a source, and what an agent states has none. A part's sourced facts come through add_part.`);
		} else {
			facts[name] = { ...fact, by: by === 'agent' ? 'agent' : (fact.by ?? 'person') };
		}
	}
	return facts;
}

/** The port's placement, after checking the port exists on the placed part */
export function requirePort(project: TCore.Project, port: TCore.PortRef): TCore.Placement {
	const placement = requireEntry(project.placements, port.placementId, 'Placement');
	const part = requireEntry(project.parts, placement.partId, 'Part');
	if (!(part.definition.ports ?? []).some((candidate) => candidate.id === port.portId)) {
		throw new CommandFailure('not-found', `Part \`${placement.partId}\` has no port \`${port.portId}\``);
	}
	return placement;
}

/** Both ports exist, on `canvasId`, and aren't the same port */
export function requirePortPair(project: TCore.Project, a: TCore.PortRef, b: TCore.PortRef, canvasId: string): void {
	for (const port of [a, b]) {
		if (requirePort(project, port).canvasId !== canvasId) {
			throw new CommandFailure('conflict', `Placement \`${port.placementId}\` is on another canvas`);
		}
	}
	if (a.placementId === b.placementId && a.portId === b.portId) {
		throw new CommandFailure('conflict', "A port can't connect to itself");
	}
}
