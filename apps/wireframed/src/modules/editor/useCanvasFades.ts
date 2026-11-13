import * as React from 'react';
import type { DiagramDoc } from '@/modules/diagram/types';
import { revealFade, revealSchedule, type RevealSchedule } from '@/modules/generator/questions/framing';

const DIMMED = 0.28;

const setFade = (element: Element, value: number): void => {
	(element as SVGElement).style.opacity = value === 1 ? '' : String(value);
};

/**
 * Fades parts and wires by writing to the elements directly, so a first build's reveal doesn't redraw
 * the whole canvas every frame.
 */
export function useCanvasFades(svgRef: React.RefObject<SVGSVGElement | null>, doc: DiagramDoc, dimmed: Set<string> | undefined, reveal: { id: number } | null | undefined): void {
	const running = React.useRef<{ start: number; schedule: RevealSchedule } | null>(null);
	const latest = React.useRef({ doc, dimmed });
	latest.current = { doc, dimmed };

	const paint = React.useCallback(
		(now: number): boolean => {
			const svg = svgRef.current;
			if (!svg) return false;
			const { doc: current, dimmed: outside } = latest.current;
			const play = running.current;
			const elapsed = play ? now - play.start : 0;
			const isDone = !play || elapsed >= play.schedule.total;
			const shown = (delay: number | undefined): number => (isDone ? 1 : revealFade(delay ?? 0, elapsed));
			for (const element of svg.querySelectorAll('g[data-node-id]:not([data-port-id])')) {
				const id = element.getAttribute('data-node-id') as string;
				setFade(element, (outside?.has(id) ? DIMMED : 1) * shown(play?.schedule.node.get(id)));
			}
			const wires = new Map(current.wires.map((wire) => [wire.id, wire]));
			let furthest = 0;
			for (const element of svg.querySelectorAll('g[data-wire-id]')) {
				const id = element.getAttribute('data-wire-id') as string;
				const wire = wires.get(id);
				const fade = shown(play?.schedule.wire.get(id));
				furthest = Math.max(furthest, fade);
				setFade(element, (wire && (outside?.has(wire.sourceNodeId) || outside?.has(wire.targetNodeId)) ? DIMMED : 1) * fade);
			}
			for (const element of svg.querySelectorAll('g[data-bundle-overlay]')) setFade(element, isDone ? 1 : furthest);
			if (isDone) running.current = null;
			return !isDone;
		},
		[svgRef]
	);

	const revealId = reveal?.id;
	React.useLayoutEffect(() => {
		if (revealId === undefined || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
		running.current = { start: performance.now(), schedule: revealSchedule(latest.current.doc.nodes, latest.current.doc.wires) };
		paint(running.current.start);
		let frame = requestAnimationFrame(function tick(now) {
			if (paint(now)) frame = requestAnimationFrame(tick);
		});
		return () => cancelAnimationFrame(frame);
	}, [paint, revealId]);

	// Most of the time nothing is faded, and a drag shouldn't walk the canvas each step to say so.
	const wasDimmed = React.useRef(false);
	React.useLayoutEffect(() => {
		const isDimmed = !!dimmed && dimmed.size > 0;
		if (isDimmed || wasDimmed.current || running.current) paint(performance.now());
		wasDimmed.current = isDimmed;
	}, [paint, doc.nodes, doc.wires, dimmed]);
}
