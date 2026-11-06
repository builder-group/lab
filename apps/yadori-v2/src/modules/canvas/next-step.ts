import type { TCore } from '@/environment/core';

/** Up to this many parts it's still someone's first steps. A real project needs no telling. */
const FIRST_STEPS_UP_TO = 12;

export type TNextStep = 'add-another' | 'connect' | 'first-connection' | 'choose-material' | 'see-checks';

/**
 * What a new project is ready for next, read from the project itself so it goes as soon as it's done. Null once there's nothing
 * to say, and never a step of a tour.
 */
export function nextStep(project: TCore.Project, questions: number, hasSeenChecks: boolean): TNextStep | null {
	const placed = Object.keys(project.placements).length;
	if (placed === 0 || placed > FIRST_STEPS_UP_TO) {
		return null;
	}
	const runs = Object.values(project.runs);
	if (runs.length === 0 && Object.keys(project.joints).length === 0) {
		return placed === 1 ? 'add-another' : 'connect';
	}
	if (runs.length > 0 && runs.every((run) => run.materialId == null)) {
		return 'choose-material';
	}
	return questions > 0 && !hasSeenChecks ? 'see-checks' : null;
}

/** Beside the add panel the rest says itself as it comes up, so all that needs saying is how to connect, once */
export function firstConnectionHint(project: TCore.Project, hasConnectedBefore: boolean): boolean {
	const placed = Object.keys(project.placements).length;
	return !hasConnectedBefore && placed > 0 && placed <= FIRST_STEPS_UP_TO && !Object.keys(project.runs).length && !Object.keys(project.joints).length;
}

export const NEXT_STEP_WORDS: Record<TNextStep, string> = {
	'add-another': 'Add another part, then drag from one port to the other to connect them.',
	connect: 'Drag from a port to another port to connect them.',
	'first-connection': 'Drag from a port to connect.',
	'choose-material': 'Click a connection to choose what it’s made of, or accept what’s suggested.',
	'see-checks': 'The checks have questions about this. Press C to answer them.'
};
