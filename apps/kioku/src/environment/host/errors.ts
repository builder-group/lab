/**
 * How every generated command answers: with its value, or by throwing an `Error` with the command's error as its
 * message. This is the one place a command's error reaches the window: the bindings call it for each command, see
 * `typed_error_impl` in src-tauri/src/app/commands.rs.
 */
export async function typedError<T, E>(result: Promise<T>): Promise<T> {
	try {
		return await result;
	} catch (error) {
		if (error instanceof Error) {
			throw error;
		}
		throw new Error(describe(error as E), { cause: error });
	}
}

/** The text of a thrown command error or any other failure, for a toast or a dialog */
export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : describe(error);
}

function describe(error: unknown): string {
	return typeof error === 'string' ? error : JSON.stringify(error);
}
