import React from 'react';
import type { Point } from '@/modules/diagram';

// Two fingers zoom and pan the canvas. One finger stays with the canvas's
// normal handling: a tap selects, a drag on a part moves it, and a drag on empty canvas pans.

export interface PinchViewport {
	x: number;
	y: number;
	scale: number;
}

export interface PinchStart {
	viewport: PinchViewport;
	distance: number;
	center: Point;
}

const distanceBetween = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y) || 1;
const middleOf = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Keeps the world point under the fingers' first middle under their current middle. */
export function pinchViewport(start: PinchStart, a: Point, b: Point, clampScale: (scale: number) => number = (scale) => scale): PinchViewport {
	const center = middleOf(a, b);
	const scale = clampScale(start.viewport.scale * (distanceBetween(a, b) / start.distance));
	const ratio = scale / start.viewport.scale;
	return {
		scale,
		x: start.center.x - (start.center.x - start.viewport.x) * ratio + center.x - start.center.x,
		y: start.center.y - (start.center.y - start.viewport.y) * ratio + center.y - start.center.y
	};
}

/** Watches touches on the canvas. A second finger takes over from whatever the first had started. */
export function usePinchZoom(
	svgRef: React.RefObject<SVGSVGElement | null>,
	getViewport: () => PinchViewport,
	onViewport: (viewport: PinchViewport) => void,
	cancelGesture: () => void,
	clampScale: (scale: number) => number
): void {
	const latest = React.useRef({ getViewport, onViewport, cancelGesture, clampScale });
	React.useLayoutEffect(() => {
		latest.current = { getViewport, onViewport, cancelGesture, clampScale };
	});

	React.useEffect(() => {
		const svg = svgRef.current;
		if (!svg) return undefined;
		const fingers = new Map<number, Point>();
		let pinch: PinchStart | null = null;

		const local = (event: PointerEvent): Point => {
			const box = svg.getBoundingClientRect();
			return { x: event.clientX - box.left, y: event.clientY - box.top };
		};
		const startPinch = () => {
			const [a, b] = [...fingers.values()].slice(-2) as [Point, Point];
			pinch = { viewport: latest.current.getViewport(), distance: distanceBetween(a, b), center: middleOf(a, b) };
		};

		const onDown = (event: PointerEvent) => {
			if (event.pointerType !== 'touch') return;
			fingers.set(event.pointerId, local(event));
			if (fingers.size < 2) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			latest.current.cancelGesture();
			startPinch();
		};
		const onMove = (event: PointerEvent) => {
			if (!fingers.has(event.pointerId)) return;
			fingers.set(event.pointerId, local(event));
			if (!pinch || fingers.size < 2) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			const [a, b] = [...fingers.values()].slice(-2) as [Point, Point];
			latest.current.onViewport(pinchViewport(pinch, a, b, latest.current.clampScale));
		};
		const onEnd = (event: PointerEvent) => {
			if (!fingers.delete(event.pointerId)) return;
			if (!pinch) return;
			event.stopImmediatePropagation();
			if (fingers.size >= 2) startPinch();
			else pinch = null;
		};

		svg.addEventListener('pointerdown', onDown, { capture: true });
		window.addEventListener('pointermove', onMove, { capture: true });
		window.addEventListener('pointerup', onEnd, { capture: true });
		window.addEventListener('pointercancel', onEnd, { capture: true });
		return () => {
			svg.removeEventListener('pointerdown', onDown, { capture: true });
			window.removeEventListener('pointermove', onMove, { capture: true });
			window.removeEventListener('pointerup', onEnd, { capture: true });
			window.removeEventListener('pointercancel', onEnd, { capture: true });
		};
	}, [svgRef]);
}

/** Phone width is where the editor swaps its panels for sheets. */
const PHONE_WIDTH = 768;

export function useIsPhone(): boolean {
	const [isPhone, setIsPhone] = React.useState(() => typeof window !== 'undefined' && window.innerWidth < PHONE_WIDTH);
	React.useEffect(() => {
		const check = () => setIsPhone(window.innerWidth < PHONE_WIDTH);
		check();
		window.addEventListener('resize', check);
		return () => window.removeEventListener('resize', check);
	}, []);
	return isPhone;
}
