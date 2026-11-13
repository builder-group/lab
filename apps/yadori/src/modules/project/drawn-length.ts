import type { TCore } from '@/environment/core';

/**
 * What a route measures, in metres, on the true-scale canvas. Always an estimate with status `drawn`, so the roll visibly
 * empties at once. Length-based checks use only a confirmed length. Null with no route to measure.
 */
export function drawnMetres(route: TCore.Point[]): number | null {
	if (route.length < 2) {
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
