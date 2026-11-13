import React from 'react';
import { cn } from '@/lib';
import {
	canResize,
	canRotate,
	groupMembers,
	lineEnds,
	nodeBounds,
	RESIZE_CURSORS,
	resizeHandlePoints,
	rotateHandlePoint,
	type DiagramNode,
	type Point
} from '@/modules/diagram';
import type { NodePill } from './menus';

export const SELECTION_COLOR = 'hsl(39 100% 49%)';
const HANDLE_SIZE = 10;
const ROTATE_HANDLE_RADIUS = 7;
const PILL_GAP = 24;
const PILL_ROOM = 170;

export function isWholeGroupSelected(nodes: DiagramNode[], ids: string[]): boolean {
	if (ids.length < 2) return false;
	const groupId = nodes.find((node) => node.id === ids[0])?.data.groupId;
	if (!groupId) return false;
	const members = groupMembers(nodes, groupId);
	return members.length === ids.length && members.every((id) => ids.includes(id));
}

export function GroupOutline(props: { nodes: DiagramNode[]; ids: string[]; scale: number }) {
	const { nodes, ids, scale } = props;
	const boxes = nodes.filter((node) => ids.includes(node.id)).map(nodeBounds);
	const left = Math.min(...boxes.map((box) => box.x)) - 8;
	const top = Math.min(...boxes.map((box) => box.y)) - 8;
	const right = Math.max(...boxes.map((box) => box.x + box.width)) + 8;
	const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + 8;
	return (
		<rect
			x={left}
			y={top}
			width={right - left}
			height={bottom - top}
			rx={8}
			fill="none"
			stroke={SELECTION_COLOR}
			strokeWidth={1.5 / scale}
			strokeDasharray={`${6 / scale} ${4 / scale}`}
			pointerEvents="none"
		/>
	);
}

const RING_MS = 1300;

/** A ring that spreads and fades once around each new appliance. */
export function ChangedRings(props: { nodeIds: string[]; nodes: DiagramNode[]; scale: number }) {
	const { nodeIds, nodes, scale } = props;
	const [progress, setProgress] = React.useState(0);
	const [isStill] = React.useState(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
	React.useEffect(() => {
		if (isStill) return;
		const start = performance.now();
		let frame = requestAnimationFrame(function tick(now) {
			const next = (now - start) / RING_MS;
			setProgress(next);
			if (next < 1) frame = requestAnimationFrame(tick);
		});
		return () => cancelAnimationFrame(frame);
	}, [isStill]);
	if (isStill || progress >= 1) return null;
	const perPixel = 1 / Math.max(0.05, scale);
	const reach = (6 + 10 * progress) * perPixel;
	return (
		<g aria-hidden pointerEvents="none" data-changed-rings>
			{nodeIds.flatMap((id) => {
				const node = nodes.find((candidate) => candidate.id === id);
				if (!node) return [];
				const box = nodeBounds(node);
				return [<rect key={id} x={box.x - reach} y={box.y - reach} width={box.width + reach * 2} height={box.height + reach * 2} fill="none" stroke="var(--color-primary)" strokeWidth={2.5 * perPixel} strokeOpacity={1 - progress * progress} />];
			})}
		</g>
	);
}

const HIGHLIGHT_COLOR = 'hsl(39 100% 49%)';

/** Picks out what an issue or a simulation row is about, on the canvas. */
export function CanvasHighlightMarks(props: { highlight: { nodeIds: string[]; wireIds: string[] }; nodes: DiagramNode[]; paths: Map<string, Point[]>; scale: number }) {
	const { highlight, nodes, paths, scale } = props;
	const stroke = 3 / Math.max(scale, 0.25);
	return (
		<g pointerEvents="none" data-canvas-highlight>
			{highlight.wireIds.map((wireId) => {
				const path = paths.get(wireId);
				return path ? <polyline key={wireId} points={path.map((point) => `${point.x},${point.y}`).join(' ')} fill="none" stroke={HIGHLIGHT_COLOR} strokeWidth={stroke * 1.5} strokeOpacity={0.7} /> : null;
			})}
			{nodes
				.filter((node) => highlight.nodeIds.includes(node.id))
				.map((node) => {
					const box = nodeBounds(node);
					return <rect key={node.id} x={box.x - 6} y={box.y - 6} width={box.width + 12} height={box.height + 12} rx={8} fill="none" stroke={HIGHLIGHT_COLOR} strokeWidth={stroke} />;
				})}
		</g>
	);
}

export function NodeHandles(props: { node: DiagramNode; scale: number }) {
	const { node, scale } = props;
	const zoomedOut = Math.min(Math.max(1, 1 / Math.max(scale, 0.05)), 4);
	const size = HANDLE_SIZE * zoomedOut;
	const rotate = canRotate(node) ? rotateHandlePoint(node) : null;
	if (node.type === 'line') {
		const { start, end } = lineEnds(node);
		return (
			<g>
				{(['start', 'end'] as const).map((which) => {
					const point = which === 'start' ? start : end;
					return <circle key={which} data-line-end={which} data-line-node={node.id} cx={point.x} cy={point.y} r={(size / 2) * 1.2} fill="white" stroke={SELECTION_COLOR} strokeWidth={1.5 * zoomedOut} className="cursor-move" />;
				})}
			</g>
		);
	}
	return (
		<g>
			{canResize(node)
				? resizeHandlePoints(node).map((point) => (
						<rect
							key={point.handle}
							data-resize-handle={point.handle}
							data-resize-node={node.id}
							x={point.x - size / 2}
							y={point.y - size / 2}
							width={size}
							height={size}
							rx={2}
							fill="white"
							stroke={SELECTION_COLOR}
							strokeWidth={1.5 * zoomedOut}
							style={{ cursor: RESIZE_CURSORS[point.handle] }}
						/>
					))
				: null}
			{rotate ? (
				<g data-rotate-handle={node.id} className="cursor-grab">
					<title>Drag to rotate. Hold shift for 15° steps.</title>
					<circle cx={rotate.x} cy={rotate.y} r={ROTATE_HANDLE_RADIUS * 2 * zoomedOut} fill="transparent" />
					<circle cx={rotate.x} cy={rotate.y} r={ROTATE_HANDLE_RADIUS * zoomedOut} fill="white" stroke={SELECTION_COLOR} strokeWidth={1.5 * zoomedOut} />
				</g>
			) : null}
		</g>
	);
}

export function NodePills(props: {
	node: DiagramNode;
	pills: NodePill[];
	toScreen: (point: Point) => Point;
	onRun: (pill: NodePill, nodeId: string) => void;
	onHoverChange: (isOver: boolean) => void;
}) {
	const { node, pills, toScreen, onRun, onHoverChange } = props;
	const box = nodeBounds(node);
	const right = toScreen({ x: box.x + box.width, y: box.y + box.height / 2 });
	const left = toScreen({ x: box.x, y: box.y });
	const ref = React.useRef<HTMLDivElement>(null);
	const [fitsRight, setFitsRight] = React.useState(true);
	React.useLayoutEffect(() => {
		const width = ref.current?.parentElement?.clientWidth ?? Infinity;
		setFitsRight(right.x + PILL_GAP + PILL_ROOM <= width);
	}, [right.x]);
	return (
		<div
			ref={ref}
			className={cn('absolute flex -translate-y-1/2 flex-col gap-1', !fitsRight && '-translate-x-full items-end')}
			style={{ left: fitsRight ? right.x + PILL_GAP : left.x - PILL_GAP, top: right.y }}
			onPointerEnter={() => onHoverChange(true)}
			onPointerLeave={() => onHoverChange(false)}
		>
			{pills.map((pill) => (
				<button
					key={pill.label}
					type="button"
					className="border-border bg-card hover:bg-muted rounded-full border px-2.5 py-1 text-xs whitespace-nowrap shadow-sm"
					onClick={() => onRun(pill, node.id)}
				>
					{pill.label}
				</button>
			))}
		</div>
	);
}
