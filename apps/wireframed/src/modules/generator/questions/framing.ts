import { nodeBounds } from '@/modules/diagram/geometry';
import type { DiagramNode, DiagramWire, Rect } from '@/modules/diagram/types';
import { zoneContents } from '@/modules/diagram/zones';
import { isHost } from './changedAppliances';
import type { Question } from './session';

/** What a question is about on the canvas. */
export type QuestionScope = { kind: 'zones' | 'components' | 'part'; ids: string[] };

const QUESTION_ZONES: Partial<Record<Question, string[]>> = {
	appliances: ['dc-loads', 'ac'],
	charging: ['solar', 'engine-charging', 'solar-engine-charging', 'shore']
};

export function questionScope(question: Question | null, fitted: string[] = [], focused: string | null = null): QuestionScope | null {
	if (!question) return null;
	if (question === 'brand' && focused) return { kind: 'part', ids: [focused] };
	if (question === 'brand' && fitted.length > 0) return { kind: 'components', ids: [...new Set(fitted)] };
	return { kind: 'zones', ids: QUESTION_ZONES[question] ?? [] };
}

/** The parts a scope covers: zones bring what's inside them. */
export function scopeNodeIds(nodes: DiagramNode[], scope: QuestionScope | null): Set<string> {
	const ids = new Set<string>();
	if (!scope) return ids;
	if (scope.kind !== 'zones') {
		for (const node of nodes) if (node.componentId && scope.ids.includes(node.componentId)) ids.add(node.id);
		return ids;
	}
	for (const node of nodes) {
		const zone = node.data['autoZone'];
		if (node.type !== 'area' || typeof zone !== 'string' || !scope.ids.includes(zone)) continue;
		ids.add(node.id);
		for (const inner of zoneContents(nodes, node.id)) ids.add(inner);
	}
	return ids;
}

/** Everything outside what's in focus. Nothing dims when nothing is in focus. */
export function dimmedOutside(nodes: DiagramNode[], inFocus: Set<string>): Set<string> {
	if (inFocus.size === 0) return new Set();
	return new Set(nodes.filter((node) => !inFocus.has(node.id)).map((node) => node.id));
}

/** The box around some parts. */
export function scopeBounds(nodes: DiagramNode[], ids: Set<string>): Rect | null {
	let left = Infinity;
	let top = Infinity;
	let right = -Infinity;
	let bottom = -Infinity;
	for (const node of nodes) {
		if (!ids.has(node.id)) continue;
		const box = nodeBounds(node);
		left = Math.min(left, box.x);
		top = Math.min(top, box.y);
		right = Math.max(right, box.x + box.width);
		bottom = Math.max(bottom, box.y + box.height);
	}
	return Number.isFinite(left) ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}

/** A single part is framed with room around it, no closer than actual size. */
export function roomAround(rect: Rect): Rect {
	const room = Math.max(rect.width, rect.height) * 0.75;
	return { x: rect.x - room, y: rect.y - room, width: rect.width + room * 2, height: rect.height + room * 2 };
}

const FADE_MS = 260;
const SWEEP_MS = 720;
const WIRE_LAG_MS = 90;
const PART_LEAD_MS = 120;
const HOST_SWEEP = 0.35;
/** How long the drawing rests after it appears before the view moves to the question. */
const REST_AFTER_REVEAL_MS = 900;

export interface RevealSchedule {
	node: Map<string, number>;
	wire: Map<string, number>;
	total: number;
}

/** When each part and wire of a first build fades in: down the sheet, with hosts ahead of what they hold. */
export function revealSchedule(nodes: DiagramNode[], wires: DiagramWire[]): RevealSchedule {
	const centres = new Map(
		nodes.map((node) => {
			const box = nodeBounds(node);
			return [node.id, { x: box.x + box.width / 2, y: box.y + box.height / 2 }] as const;
		})
	);
	const all = [...centres.values()];
	const left = Math.min(...all.map((point) => point.x));
	const top = Math.min(...all.map((point) => point.y));
	const across = Math.max(1, Math.max(...all.map((point) => point.x)) - left);
	const down = Math.max(1, Math.max(...all.map((point) => point.y)) - top);
	const node = new Map<string, number>();
	let last = 0;
	for (const part of nodes) {
		const centre = centres.get(part.id) as { x: number; y: number };
		const along = 0.75 * ((centre.y - top) / down) + 0.25 * ((centre.x - left) / across);
		const delay = Math.round(isHost(part) ? along * SWEEP_MS * HOST_SWEEP : PART_LEAD_MS + along * SWEEP_MS);
		node.set(part.id, delay);
		last = Math.max(last, delay);
	}
	const wire = new Map<string, number>();
	for (const line of wires) {
		const delay = Math.max(node.get(line.sourceNodeId) ?? 0, node.get(line.targetNodeId) ?? 0) + WIRE_LAG_MS;
		wire.set(line.id, delay);
		last = Math.max(last, delay);
	}
	return { node, wire, total: last + FADE_MS };
}

/** How far faded in something is, easing out. */
export function revealFade(delay: number, elapsed: number, duration = FADE_MS): number {
	const progress = Math.min(1, Math.max(0, (elapsed - delay) / duration));
	return 1 - (1 - progress) * (1 - progress);
}

export const framingHold = (total: number, isStill: boolean): number => (isStill ? 0 : Math.max(0, total)) + REST_AFTER_REVEAL_MS;

/** Holds the latest scope until the reveal has played. */
export function framingQueue<T>(deliver: (value: T) => void, timers: { set: (run: () => void, ms: number) => number; clear: (id: number) => void } = { set: (run, ms) => window.setTimeout(run, ms), clear: (id) => window.clearTimeout(id) }) {
	let timer: number | null = null;
	let held: T | null = null;
	const stop = () => {
		if (timer !== null) timers.clear(timer);
		timer = null;
	};
	return {
		start(ms: number, value: T | null) {
			const carried = timer !== null ? held : null;
			stop();
			held = carried ?? value;
			timer = timers.set(() => {
				timer = null;
				const next = held;
				held = null;
				if (next) deliver(next);
			}, ms);
		},
		offer(value: T | null): boolean {
			if (timer === null) return false;
			if (value) {
				held = value;
				return true;
			}
			stop();
			held = null;
			return false;
		},
		cancel() {
			stop();
			held = null;
		}
	};
}
