import type { TCore } from '@/environment/core';

/**
 * What a route measures, in metres, when every point lies inside one real-size frame on its canvas. Null otherwise:
 * distances drawn anywhere else mean nothing, so the length is unknown rather than a guess.
 */
export function drawnMetres(project: TCore.Project, canvasId: string, route: TCore.Point[]): number | null {
	if (route.length < 2) {
		return null;
	}
	const isInsideOneRealFrame = Object.values(project.frames).some(
		(frame) => frame.canvasId === canvasId && frame.isRealSize && route.every((point) => isInsideFrame(frame, point))
	);
	if (!isInsideOneRealFrame) {
		return null;
	}
	let millimetres = 0;
	for (let index = 1; index < route.length; index++) {
		const from = route[index - 1] as TCore.Point;
		const to = route[index] as TCore.Point;
		millimetres += Math.hypot(to.x - from.x, to.y - from.y);
	}
	return millimetres / 1000;
}

export function isInsideFrame(frame: TCore.Frame, point: TCore.Point): boolean {
	return point.x >= frame.x && point.x <= frame.x + frame.width && point.y >= frame.y && point.y <= frame.y + frame.height;
}

/** After anything that changes which distances are real. Confirmed lengths are a person's measurement and stay. */
export function refreshDrawnLengths(project: TCore.Project): TCore.Project {
	let runs = project.runs;
	for (const [id, run] of Object.entries(project.runs)) {
		if (run.length.status !== 'drawn') {
			continue;
		}
		const metres = drawnMetres(project, run.canvasId, run.route);
		if (metres !== run.length.metres) {
			runs = { ...runs, [id]: { ...run, length: { metres, status: 'drawn' } } };
		}
	}
	return runs === project.runs ? project : { ...project, runs };
}
