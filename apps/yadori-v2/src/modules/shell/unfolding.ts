import type { TCore } from '@/environment/core';

/**
 * How far a project being started has unfolded. A control shows when it can do something now, and stays once shown for that
 * project. Nothing is removed: every action is in Cmd+K and on its shortcut from the first second.
 */
export const UNFOLD = { empty: 0, part: 1, connection: 2, powered: 3 } as const;

export type TUnfold = (typeof UNFOLD)[keyof typeof UNFOLD];

/** What the project in hand has reached */
export function unfoldOf(project: TCore.Project, analysis: TCore.Analysis | null): TUnfold {
	if (!Object.keys(project.parts).length && !Object.keys(project.placements).length) {
		return UNFOLD.empty;
	}
	if (!Object.keys(project.runs).length && !Object.keys(project.joints).length) {
		return UNFOLD.part;
	}
	return (analysis?.flows.networks ?? []).some((network) => network.status !== 'no-supply') ? UNFOLD.powered : UNFOLD.connection;
}

/** A project that opens with something in it has nothing to unfold */
export function unfoldOnOpening(project: TCore.Project): TUnfold {
	const isEmpty = !Object.keys(project.parts).length && !Object.keys(project.placements).length && !Object.keys(project.frames).length && !Object.keys(project.notes).length;
	return isEmpty ? UNFOLD.empty : UNFOLD.powered;
}
