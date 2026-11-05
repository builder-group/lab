import type { TCore } from '@/environment/core';
import type { TProjectChanges } from './changes';
import { placementBox } from './mcp-tools';

const WORLD_SELECTOR = '[data-testid="canvas-world"]';
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const FLASH_MS = 1100;
const REDUCED_MOTION_HOLD_MS = 700;
const FLASH_COLOR = 'var(--color-accent, #2b62f0)';
const MAX_FLASHED = 64;

/**
 * Lights up what an agent's edit touched, briefly, in the canvas's own coordinates. It's an overlay on the world group,
 * so nothing renders and it works for whatever draws the parts. What was removed has nothing left to light up.
 */
export function flashChanges(project: TCore.Project, changes: TProjectChanges): void {
	const world = document.querySelector<SVGGElement>(WORLD_SELECTOR);
	if (world == null) {
		return;
	}
	const shapes = [
		...idsOf(changes.placements).flatMap((id) => {
			const placement = project.placements[id];
			return placement != null ? [boxShape(placementBox(project, placement))] : [];
		}),
		...idsOf(changes.frames).flatMap((id) => {
			const frame = project.frames[id];
			return frame != null ? [boxShape(frame)] : [];
		}),
		...idsOf(changes.notes).flatMap((id) => {
			const note = project.notes[id];
			return note != null ? [boxShape({ x: note.x, y: note.y, width: 120, height: 20 })] : [];
		}),
		...idsOf(changes.runs).flatMap((id) => {
			const run = project.runs[id];
			return run != null ? runShapes(project, run) : [];
		})
	].slice(0, MAX_FLASHED);
	if (shapes.length === 0) {
		return;
	}

	const group = document.createElementNS(SVG_NAMESPACE, 'g');
	group.setAttribute('data-agent-flash', 'true');
	group.setAttribute('pointer-events', 'none');
	group.append(...shapes);
	world.append(group);

	const isMotionReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	if (isMotionReduced) {
		setTimeout(() => {
			group.remove();
		}, REDUCED_MOTION_HOLD_MS);
		return;
	}
	group.animate([{ opacity: 1 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration: FLASH_MS, easing: 'ease-out' }).onfinish = () => {
		group.remove();
	};
}

function idsOf(entries: TProjectChanges['placements']): string[] {
	return entries != null ? [...entries.added, ...entries.changed] : [];
}

function styled(element: SVGElement): SVGElement {
	element.setAttribute('fill', 'none');
	element.style.stroke = FLASH_COLOR;
	element.setAttribute('stroke-width', '2.5');
	element.setAttribute('vector-effect', 'non-scaling-stroke');
	return element;
}

function boxShape(box: { x: number; y: number; width: number; height: number }): SVGElement {
	const rect = document.createElementNS(SVG_NAMESPACE, 'rect');
	rect.setAttribute('x', String(box.x));
	rect.setAttribute('y', String(box.y));
	rect.setAttribute('width', String(box.width));
	rect.setAttribute('height', String(box.height));
	rect.setAttribute('rx', '3');
	return styled(rect);
}

/** Its route when it has one, otherwise a straight line between the ports of each conductor */
function runShapes(project: TCore.Project, run: TCore.Run): SVGElement[] {
	if (run.route.length > 1) {
		const line = document.createElementNS(SVG_NAMESPACE, 'polyline');
		line.setAttribute('points', run.route.map(({ x, y }) => `${x},${y}`).join(' '));
		return [styled(line)];
	}
	return run.conductors.flatMap(({ a, b }) => {
		const from = portPosition(project, a);
		const to = portPosition(project, b);
		if (from == null || to == null) {
			return [];
		}
		const line = document.createElementNS(SVG_NAMESPACE, 'line');
		line.setAttribute('x1', String(from.x));
		line.setAttribute('y1', String(from.y));
		line.setAttribute('x2', String(to.x));
		line.setAttribute('y2', String(to.y));
		return [styled(line)];
	});
}

function portPosition(project: TCore.Project, reference: TCore.PortRef): { x: number; y: number } | null {
	const placement = project.placements[reference.placementId];
	const port = placement != null ? project.parts[placement.partId]?.definition.ports?.find(({ id }) => id === reference.portId) : null;
	return placement != null && port != null ? { x: placement.x + port.x, y: placement.y + port.y } : null;
}
