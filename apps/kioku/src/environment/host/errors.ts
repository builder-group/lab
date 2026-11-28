import type { ErrorKind, KiokuError } from './bindings.gen';

/**
 * A command's error: Rust's `KiokuError`, with the `kind` callers branch on and the `message` for the person. See
 * src-tauri/src/common/error.rs.
 */
export class CommandError extends Error {
	readonly kind: ErrorKind;

	constructor(error: KiokuError, options?: ErrorOptions) {
		super(error.message, options);
		this.name = 'CommandError';
		this.kind = error.kind;
	}
}

/**
 * How every generated command answers: with its value, or by throwing a `CommandError`. This is the one place a
 * command's error reaches the window: the bindings call it for each command, see `typed_error_impl` in
 * src-tauri/src/app/commands.rs.
 */
export async function typedError<T, E>(result: Promise<T>): Promise<T> {
	try {
		return await result;
	} catch (error) {
		if (error instanceof Error) {
			throw error;
		}
		throw new CommandError(asKiokuError(error as E), { cause: error });
	}
}

/** Whether `error` is a command's error of `kind`, such as a write refused for a change since it was read */
export function isErrorKind(error: unknown, kind: ErrorKind): boolean {
	return error instanceof CommandError && error.kind === kind;
}

/** The text of a thrown command error or any other failure, for a toast or a dialog */
export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : describe(error);
}

// What Tauri or the bridge rejected with: a `KiokuError`, or text for a failure before the command ran
function asKiokuError(error: unknown): KiokuError {
	const isKiokuError =
		error != null &&
		typeof error === 'object' &&
		typeof (error as { kind?: unknown }).kind === 'string' &&
		typeof (error as { message?: unknown }).message === 'string';
	return isKiokuError ? (error as KiokuError) : { kind: 'io', message: describe(error) };
}

function describe(error: unknown): string {
	return typeof error === 'string' ? error : JSON.stringify(error);
}
