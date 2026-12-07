/**
 * The text of a thrown error, for a toast, a dialog or a block that failed: an `Error`'s message, such as a
 * command's `CommandError`, else the thrown text, else the value as JSON, never `[object Object]`
 */
export function errorMessage(error: unknown): string {
	if (error instanceof Error) {
		return error.message;
	}
	if (typeof error === 'string') {
		return error;
	}
	// `undefined` and functions have no JSON
	const json: string | undefined = JSON.stringify(error);
	return json ?? String(error);
}
