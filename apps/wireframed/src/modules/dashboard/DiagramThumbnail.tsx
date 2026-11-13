import React from 'react';
import { cn } from '@/lib';
import { portColor, type DiagramDoc, type DiagramNode, type DiagramWire, type Point } from '@/modules/diagram';

// Diagrams saved before artwork files were named by content point at files that have gone.
const CURRENT_ARTWORK = /-[0-9a-f]{8}$/;
const PADDING = 24;
const MIN_SPAN = 200;

// Works from the stored document alone, so a page of cards doesn't have to start the engine.
function portPoint(node: DiagramNode, portId: string): Point | null {
	const port = node.ports.find((candidate) => candidate.id === portId);
	if (!port) return null;
	switch (port.side) {
		case 'top':
			return { x: node.x + node.width * port.offset, y: node.y };
		case 'bottom':
			return { x: node.x + node.width * port.offset, y: node.y + node.height };
		case 'left':
			return { x: node.x, y: node.y + node.height * port.offset };
		case 'right':
			return { x: node.x + node.width, y: node.y + node.height * port.offset };
	}
}

function wirePoints(wire: DiagramWire, nodes: Map<string, DiagramNode>): Point[] | null {
	const source = nodes.get(wire.sourceNodeId);
	const target = nodes.get(wire.targetNodeId);
	const start = source && portPoint(source, wire.sourcePortId);
	const end = target && portPoint(target, wire.targetPortId);
	return start && end ? [start, ...wire.midpoints, end] : null;
}

const rotationOf = (node: DiagramNode): string | undefined => {
	const rotation = Number(node.data['rotation']);
	return rotation ? `rotate(${rotation} ${node.x + node.width / 2} ${node.y + node.height / 2})` : undefined;
};

/** A small drawing of a diagram, for cards and previews. */
export function DiagramThumbnail(props: { doc: DiagramDoc; className?: string; title?: string }) {
	const { doc, className, title } = props;
	const view = React.useMemo(() => {
		if (doc.nodes.length === 0) return null;
		const minX = Math.min(...doc.nodes.map((node) => node.x)) - PADDING;
		const minY = Math.min(...doc.nodes.map((node) => node.y)) - PADDING;
		const maxX = Math.max(...doc.nodes.map((node) => node.x + node.width)) + PADDING;
		const maxY = Math.max(...doc.nodes.map((node) => node.y + node.height)) + PADDING;
		return { x: minX, y: minY, width: Math.max(maxX - minX, MIN_SPAN), height: Math.max(maxY - minY, MIN_SPAN) };
	}, [doc.nodes]);
	const byId = React.useMemo(() => new Map(doc.nodes.map((node) => [node.id, node])), [doc.nodes]);

	if (!view) {
		return (
			<div className={cn('bg-muted text-muted-foreground flex items-center justify-center text-xs', className)}>Empty diagram</div>
		);
	}
	const strokeWidth = Math.max(view.width, view.height) / 240;
	return (
		<svg
			role="img"
			aria-label={title ?? 'Diagram preview'}
			viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
			preserveAspectRatio="xMidYMid meet"
			className={cn('bg-muted/40 block', className)}
		>
			{doc.wires.map((wire) => {
				const points = wirePoints(wire, byId);
				if (!points) return null;
				const type = byId.get(wire.sourceNodeId)?.ports.find((port) => port.id === wire.sourcePortId)?.type ?? '';
				return (
					<polyline
						key={wire.id}
						fill="none"
						stroke={portColor(type)}
						strokeWidth={strokeWidth}
						points={points.map((point) => `${point.x},${point.y}`).join(' ')}
					/>
				);
			})}
			{doc.nodes.map((node) =>
				node.shape && CURRENT_ARTWORK.test(node.shape) ? (
					<image
						key={node.id}
						href={`/shapes/${node.shape}.svg`}
						x={node.x}
						y={node.y}
						width={node.width}
						height={node.height}
						transform={rotationOf(node)}
					/>
				) : (
					<rect
						key={node.id}
						x={node.x}
						y={node.y}
						width={node.width}
						height={node.height}
						rx={4}
						fill="var(--color-card, white)"
						stroke="currentColor"
						strokeOpacity={0.35}
						strokeWidth={strokeWidth}
						transform={rotationOf(node)}
					/>
				)
			)}
		</svg>
	);
}
