/**
 * How far out the view is. What makes a drawing readable changes with it, so the drawing changes its marks, not just its scale:
 * `far` is the whole board, read like a map. `middle` is where work happens. `close` is a few parts, where the details say more.
 */
export type TDistance = 'far' | 'middle' | 'close';

const FAR_ZOOM = 0.35;
const CLOSE_ZOOM = 0.6;

export function distanceOf(zoom: number): TDistance {
	return zoom < FAR_ZOOM ? 'far' : zoom < CLOSE_ZOOM ? 'middle' : 'close';
}

/** How wide a connection is drawn on screen, before its real width takes over. A line needs more weight the less is around it. */
export function linePixels(zoom: number, isHollow: boolean): number {
	const distance = distanceOf(zoom);
	if (isHollow) {
		return distance === 'far' ? 4.5 : distance === 'middle' ? 4.25 : 3.5;
	}
	return distance === 'far' ? 2.75 : distance === 'middle' ? 2.5 : 2;
}
