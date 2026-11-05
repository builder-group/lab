import type { TCore } from '@/environment/core';

/**
 * Undo as immutable snapshots. Commands never mutate, so a snapshot is a reference that shares everything unchanged
 * with its neighbours, and a long history stays cheap.
 */
export interface THistory {
	past: TCore.Project[];
	present: TCore.Project;
	future: TCore.Project[];
	/** The document before an open gesture, such as a drag. While it is set, edits replace `present` without a step. */
	gestureBase: TCore.Project | null;
}

const MAX_STEPS = 500;

export function createHistory(project: TCore.Project): THistory {
	return { past: [], present: project, future: [], gestureBase: null };
}

/** One edit: a new Undo step, or part of the open gesture */
export function applyEdit(history: THistory, next: TCore.Project): THistory {
	if (next === history.present) {
		return history;
	}
	if (history.gestureBase != null) {
		return { ...history, present: next };
	}
	return { past: [...history.past, history.present].slice(-MAX_STEPS), present: next, future: [], gestureBase: null };
}

export function beginGesture(history: THistory): THistory {
	return history.gestureBase != null ? history : { ...history, gestureBase: history.present };
}

/** The whole gesture becomes one Undo step. A gesture that changed nothing leaves no step. */
export function commitGesture(history: THistory): THistory {
	const base = history.gestureBase;
	if (base == null) {
		return history;
	}
	if (base === history.present) {
		return { ...history, gestureBase: null };
	}
	return { past: [...history.past, base].slice(-MAX_STEPS), present: history.present, future: [], gestureBase: null };
}

export function cancelGesture(history: THistory): THistory {
	return history.gestureBase == null ? history : { ...history, present: history.gestureBase, gestureBase: null };
}

export function undo(history: THistory): THistory {
	const previous = history.past.at(-1);
	if (previous == null || history.gestureBase != null) {
		return history;
	}
	return { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future], gestureBase: null };
}

export function redo(history: THistory): THistory {
	const [next, ...future] = history.future;
	if (next == null || history.gestureBase != null) {
		return history;
	}
	return { past: [...history.past, history.present], present: next, future, gestureBase: null };
}
