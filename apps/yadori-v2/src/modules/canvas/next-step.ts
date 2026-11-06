import type { TCore } from '@/environment/core';

/** Up to this many parts it's still someone's first steps. A real project needs no telling. */
const FIRST_STEPS_UP_TO = 12;

/** All that needs saying is how to connect, once: while parts are placed and nothing is connected yet */
export function showsFirstConnectionHint(project: TCore.Project, hasConnectedBefore: boolean): boolean {
	const placed = Object.keys(project.placements).length;
	return !hasConnectedBefore && placed > 0 && placed <= FIRST_STEPS_UP_TO && !Object.keys(project.runs).length && !Object.keys(project.joints).length;
}
