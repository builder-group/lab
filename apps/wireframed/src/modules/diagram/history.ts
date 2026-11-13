const HISTORY_LIMIT = 100;

export interface History<T> {
	past: T[];
	present: T;
	future: T[];
}

export function createHistory<T>(present: T): History<T> {
	return { past: [], present, future: [] };
}

/** Records the present as an undo step and moves to `next`. */
export function commit<T>(history: History<T>, next: T): History<T> {
	if (next === history.present) return history;
	return { past: [...history.past, history.present].slice(-HISTORY_LIMIT), present: next, future: [] };
}

/** Replaces the present without an undo step, for in-progress gestures such as a drag. */
export function preview<T>(history: History<T>, next: T): History<T> {
	return { ...history, present: next };
}

/** Ends a previewed gesture, recording its starting point as a single undo step. */
export function commitGesture<T>(history: History<T>, start: T): History<T> {
	if (history.present === start) return history;
	return { past: [...history.past, start].slice(-HISTORY_LIMIT), present: history.present, future: [] };
}

export function undo<T>(history: History<T>): History<T> {
	const previous = history.past[history.past.length - 1];
	if (previous === undefined) return history;
	return { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] };
}

export function redo<T>(history: History<T>): History<T> {
	const [next, ...future] = history.future;
	if (next === undefined) return history;
	return { past: [...history.past, history.present], present: next, future };
}
