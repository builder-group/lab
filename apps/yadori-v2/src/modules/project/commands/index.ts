import { Ok } from 'tuple-result';
import * as z from 'zod';
import type { TCore } from '@/environment/core';
import { analysisInputCommands } from './analysis-inputs';
import { canvasCommands } from './canvases';
import { CommandFailure, failed, type TCommand, type TCommandResult } from './command';
import { frameCommands } from './frames';
import { groupCommands } from './groups';
import { jointCommands } from './joints';
import { noteCommands } from './notes';
import { partCommands } from './parts';
import { placementCommands } from './placements';
import { runCommands } from './runs';

export type { TCommand, TCommandError, TCommandResult } from './command';
export { SPartDefinition } from './schemas';

/** Every edit there is. People and agents go through these, so anything an agent does is live and undoes in one step. */
export const projectCommands: ReadonlyMap<string, TCommand> = new Map(
	[...canvasCommands, ...partCommands, ...placementCommands, ...frameCommands, ...groupCommands, ...runCommands, ...jointCommands, ...noteCommands, ...analysisInputCommands].map((command) => [
		command.name,
		command
	])
);

/** Anything in an input that claims who did it. Only the app records that, so an agent can't sign for the person. */
function claimsAuthor(input: unknown): boolean {
	if (Array.isArray(input)) {
		return input.some(claimsAuthor);
	}
	return typeof input === 'object' && input != null && Object.entries(input).some(([key, value]) => (key === 'by' && value != null) || claimsAuthor(value));
}

/**
 * Runs one command as a pure function. An invalid input or a broken reference is a named error, and nothing changes. `by`
 * is who's running it, and comes from where the call came from, never from its input.
 */
export function applyCommand(project: TCore.Project, name: string, input: unknown, by: TCore.Actor = 'person'): TCommandResult {
	const command = projectCommands.get(name);
	if (command == null) {
		return failed('unknown-command', name, `There is no command \`${name}\``);
	}
	if (by === 'agent' && claimsAuthor(input)) {
		return failed('invalid-input', name, 'The app records who did something, so `by` can\'t be passed.', [{ path: 'by', message: 'Recorded by the app' }]);
	}
	const parsed = command.schema.safeParse(input);
	if (!parsed.success) {
		const issues = parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
		return failed('invalid-input', name, z.prettifyError(parsed.error), issues);
	}
	try {
		return command.apply(project, parsed.data as never, by);
	} catch (error) {
		if (error instanceof CommandFailure) {
			return failed(error.code, name, error.message, error.issues);
		}
		throw error;
	}
}

/** Several commands as one edit. The first failure stops them and nothing changes. */
export function applyCommands(project: TCore.Project, commands: TCommandCall[], by: TCore.Actor = 'person'): TCommandResult {
	let next = project;
	for (const { name, input } of commands) {
		const result = applyCommand(next, name, input, by);
		const [isCommandOk, , value] = result;
		if (!isCommandOk) {
			return result;
		}
		next = value;
	}
	return Ok(next);
}

export interface TCommandCall {
	name: string;
	input: unknown;
}

/** The names, descriptions and JSON schemas of every command, so an agent can use a new command with no new tool */
export function describeCommands(): { name: string; description: string; inputSchema: unknown }[] {
	return [...projectCommands.values()].map(({ name, description, schema }) => ({ name, description, inputSchema: z.toJSONSchema(schema, { io: 'input' }) }));
}
