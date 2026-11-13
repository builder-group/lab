import type { Point } from '@/modules/diagram/types';

export interface FlightView {
	x: number;
	y: number;
	scale: number;
}

const FLIGHT_MS = 300;
const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** A view part way there, zooming evenly and keeping a point on screen steady. */
function viewBetween(from: FlightView, to: FlightView, progress: number, pivot: Point): FlightView {
	const fromX = (pivot.x - from.x) / from.scale;
	const fromY = (pivot.y - from.y) / from.scale;
	const toX = (pivot.x - to.x) / to.scale;
	const toY = (pivot.y - to.y) / to.scale;
	const scale = from.scale * (to.scale / from.scale) ** progress;
	return { x: pivot.x - (fromX + (toX - fromX) * progress) * scale, y: pivot.y - (fromY + (toY - fromY) * progress) * scale, scale };
}

/** Flies the view to a new place. Someone who asked for less motion jumps there. */
export function viewportFlight(options: { apply: (view: FlightView) => void; durationMs?: number; isStill?: () => boolean; raf?: (run: () => void) => number; caf?: (id: number) => void; now?: () => number }) {
	const {
		apply,
		durationMs = FLIGHT_MS,
		isStill = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
		raf = (run) => requestAnimationFrame(run),
		caf = (id) => cancelAnimationFrame(id),
		now = () => performance.now()
	} = options;
	let frame: number | null = null;
	const stop = () => {
		if (frame !== null) caf(frame);
		frame = null;
	};
	return {
		fly(from: FlightView, to: FlightView, pivot: Point) {
			stop();
			if (durationMs <= 0 || isStill()) {
				apply(to);
				return;
			}
			const start = now();
			const step = () => {
				frame = null;
				const progress = Math.min(1, (now() - start) / durationMs);
				apply(progress < 1 ? viewBetween(from, to, ease(progress), pivot) : to);
				if (progress < 1) frame = raf(step);
			};
			frame = raf(step);
		},
		stop
	};
}
