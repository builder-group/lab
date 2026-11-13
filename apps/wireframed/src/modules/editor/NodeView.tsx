import React from 'react';
import type { CatalogPort } from '@/modules/catalog';
import { autoTracerColour, portMark } from '@/modules/diagram/wire-style';
import {
	annotationStyle,
	canConnectPortTypes,
	hasLiveBoardArt,
	labelLineY,
	labelRotationOf,
	layoutText,
	MONO_FONT_STACK,
	lineArrows,
	lineEnds,
	nodeBodyTransform,
	nodeBounds,
	nodeLabelLines,
	nodeLabelPoint,
	portColor,
	placedWayFace,
	trianglePoints,
	WAY_FACE_INK,
	zoneChip,
	type DiagramNode,
	type WayFace
} from '@/modules/diagram';
import { portAnchor } from '@/modules/engine';
import { BoardDevices } from './BoardDevices';
import { FIT_PORT_RADIUS, type PortLabelStyle } from './viewSettings';

const LOCK_PILL_MIN = 76;
const LOCK_BADGE_MIN = 52;
const RECT_RADIUS = 6;
const LOCK_PILL_TYPES = new Set(['area', 'rect', 'circle', 'triangle']);
const MAX_FIT_RADIUS = 24;
const PORT_HIT_MIN = 12;
const PORT_LABEL_GAP = 4;

export interface NodeViewProps {
	node: DiagramNode;
	isSelected: boolean;
	isNameVisible: boolean;
	isSpecsVisible: boolean;
	draftPortType: string | null;
	power: string | null;
	amps: number | null;
	state: string | null;
	portRadius: number;
	portLabelStyle: PortLabelStyle;
	showWiredPortLabels: boolean;
	/** Comma-joined ids of this node's wired ports, so the memo compares by value. */
	wiredPorts: string;
	/** What's printed on it if it's a module on an open board, joined so the memo compares by value. */
	wayFace: string | undefined;
}

export const NodeView = React.memo(function NodeView(props: NodeViewProps) {
	const { node, isSelected, isNameVisible, isSpecsVisible, draftPortType, power, amps, state, portRadius } = props;
	const box = nodeBounds(node);
	const transform = nodeBodyTransform(node);
	const isOff = state === 'off';
	const label = nodeLabelPoint(node);
	const hasLockPill = !power && LOCK_PILL_TYPES.has(node.type) && node.width >= LOCK_PILL_MIN && node.height >= LOCK_PILL_MIN;
	const hasLockBadge =
		!hasLockPill &&
		node.data.locked === true &&
		node.width >= LOCK_BADGE_MIN &&
		node.height >= LOCK_BADGE_MIN &&
		node.type !== 'line' &&
		node.type !== 'text';
	const wired = React.useMemo(() => new Set(props.wiredPorts.split(',')), [props.wiredPorts]);
	const anchors = React.useMemo(() => {
		return node.ports.map((port) => ({ port, ...portAnchor(node, port) }));
	}, [node]);
	const radius = fittedPortRadius(anchors.map((anchor) => anchor.point), portRadius);
	const face = props.wayFace ? (JSON.parse(props.wayFace) as WayFace) : null;
	return (
		<g data-node-id={node.id} className={power ? 'cursor-pointer' : 'cursor-move'} opacity={power === 'dead' ? 0.45 : 1}>
			<g {...(transform ? { transform } : {})}>
				<BoardDevices node={node} />
				<NodeBody node={node} />
				{face ? <WayFaceMarks node={node} face={face} /> : null}
				{hasLockPill ? <LockControl node={node} x={node.x + node.width - 32} y={node.y + 4} size={28} isToggle /> : null}
				{hasLockBadge ? <LockControl node={node} x={node.x + node.width - 22} y={node.y + 6} size={20} /> : null}
			</g>
			{power && (amps || isOff) ? (
				<text
					x={box.x + box.width / 2}
					y={box.y - 8}
					textAnchor="middle"
					fontSize={13}
					fontWeight={600}
					fill={isOff ? 'hsl(0 75% 45%)' : 'hsl(145 55% 28%)'}
					stroke="hsl(210 20% 98%)"
					strokeWidth={3}
					paintOrder="stroke"
					pointerEvents="none"
				>
					{isOff ? 'OFF' : `${Math.abs(amps ?? 0).toFixed(1)} A`}
				</text>
			) : null}
			{isSelected ? (
				<rect
					x={box.x - 4}
					y={box.y - 4}
					width={box.width + 8}
					height={box.height + 8}
					rx={6}
					fill="none"
					stroke="hsl(39 100% 49%)"
					strokeWidth={2}
					pointerEvents="none"
				/>
			) : null}
			<NodeLabel node={node} point={label} names={isNameVisible} specs={isSpecsVisible} faceCarriesName={!!face && !face.alone} />
			{anchors.map(({ port, point, normal }) => (
				<PortView
					key={port.id}
					node={node}
					port={port}
					x={point.x}
					y={point.y}
					normalX={normal.x}
					normalY={normal.y}
					radius={radius}
					draftPortType={draftPortType}
					label={portLabel(port, props.portLabelStyle, wired.has(port.id), props.showWiredPortLabels)}
				/>
			))}
		</g>
	);
});

/** Dots shrink so that neighbours on a crowded part don't overlap. "Max" takes all the room there is. */
function fittedPortRadius(points: { x: number; y: number }[], chosen: number): number {
	let closest = Infinity;
	points.forEach((point, index) => {
		for (const other of points.slice(index + 1)) {
			closest = Math.min(closest, Math.hypot(point.x - other.x, point.y - other.y));
		}
	});
	const room = Math.max(2, closest / 2 - 1);
	return chosen === FIT_PORT_RADIUS ? Math.min(MAX_FIT_RADIUS, room) : Math.min(chosen, room);
}

function portLabel(port: CatalogPort, style: PortLabelStyle, isWired: boolean, showWired: boolean): string | null {
	if (isWired && !showWired) return null;
	if (port.label) return port.label;
	if (port.custom) return port.custom.name ?? null;
	if (style === 'standard') return port.type;
	return port.marking ?? null;
}

function LockControl(props: { node: DiagramNode; x: number; y: number; size: number; isToggle?: boolean }) {
	const { node, x, y, size, isToggle } = props;
	const isLocked = node.data.locked === true;
	const glyph = size * 0.5;
	const left = x + (size - glyph) / 2;
	const top = y + (size - glyph) / 2;
	return (
		<g {...(isToggle ? { 'data-lock-toggle': node.id, className: 'cursor-pointer' } : { pointerEvents: 'none' })}>
			<title>{isLocked ? 'Unlock' : 'Lock'}</title>
			<rect x={x} y={y} width={size} height={size} rx={isToggle ? 6 : 4} fill="hsl(0 0% 100% / 0.9)" stroke="hsl(214 20% 88%)" />
			<rect x={left} y={top + glyph * 0.45} width={glyph} height={glyph * 0.55} rx={1} fill="hsl(215 15% 45%)" />
			<path
				d={
					isLocked
						? `M${left + glyph * 0.2} ${top + glyph * 0.45} v${-glyph * 0.15} a${glyph * 0.3} ${glyph * 0.3} 0 0 1 ${glyph * 0.6} 0 v${glyph * 0.15}`
						: `M${left + glyph * 0.2} ${top + glyph * 0.45} v${-glyph * 0.15} a${glyph * 0.3} ${glyph * 0.3} 0 0 1 ${glyph * 0.6} 0`
				}
				fill="none"
				stroke="hsl(215 15% 45%)"
				strokeWidth={1.5}
			/>
		</g>
	);
}

function WayFaceMarks(props: { node: DiagramNode; face: WayFace }) {
	const { node, face } = props;
	return (
		<g data-way-face pointerEvents="none">
			{placedWayFace(node, face).map((box) => (
				<React.Fragment key={box.cy}>
					<rect x={box.cx - box.w / 2} y={box.cy - box.h / 2} width={box.w} height={box.h} rx={2} fill={WAY_FACE_INK.fill} stroke={WAY_FACE_INK.stroke} strokeWidth={0.5} />
					{box.lines.map((line, index) => (
						<text key={line} x={box.cx} y={box.lineYs[index]} textAnchor="middle" dominantBaseline="central" fontSize={box.size} fontWeight={500} fill={WAY_FACE_INK.text}>
							{line}
						</text>
					))}
				</React.Fragment>
			))}
		</g>
	);
}

function NodeLabel(props: { node: DiagramNode; point: { x: number; y: number }; names: boolean; specs: boolean; faceCarriesName: boolean }) {
	const { node, point, names, specs, faceCarriesName } = props;
	const lines = nodeLabelLines(node, { names, specs, faceCarriesName });
	if (lines.length === 0) return null;
	const rotation = labelRotationOf(node);
	return (
		<g data-node-label={node.id} {...(rotation ? { transform: `rotate(${rotation} ${point.x} ${point.y})` } : {})}>
			{lines.map((line, index) => (
				<text key={line.key} x={point.x} y={labelLineY(lines, index, point.y)} textAnchor="middle" fontSize={line.size} fontWeight={line.weight} fill={line.isSecondary ? 'hsl(215 15% 45%)' : 'hsl(215 25% 20%)'}>
					{line.text}
				</text>
			))}
		</g>
	);
}

function RichText(props: { node: DiagramNode }) {
	const { node } = props;
	const { runs, size, color } = layoutText(node);
	return (
		<>
			{runs.map((run, index) => (
				<text key={`${index}-${run.text}`} x={run.x} y={run.y} fontFamily={MONO_FONT_STACK} xmlSpace="preserve" fontSize={size} fill={color} fontWeight={run.bold ? 700 : 400} fontStyle={run.italic ? 'italic' : undefined} textDecoration={run.underline ? 'underline' : undefined}>
					{run.text}
				</text>
			))}
		</>
	);
}

function FreeLine(props: { node: DiagramNode }) {
	const { node } = props;
	const style = annotationStyle(node);
	const { start, end } = lineEnds(node);
	const stroke = style.stroke ?? 'none';
	return (
		<g opacity={style.opacity}>
			<line x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke="transparent" strokeWidth={Math.max(10, style.strokeWidth + 6)} />
			<line x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke={stroke} strokeWidth={style.strokeWidth} strokeDasharray={style.dash?.join(' ')} />
			{lineArrows(node).map((points, index) => (
				<polygon key={index} points={points.map((point) => `${point.x},${point.y}`).join(' ')} fill={stroke} />
			))}
		</g>
	);
}

function ZoneBody(props: { node: DiagramNode }) {
	const { node } = props;
	const style = annotationStyle(node);
	const chip = zoneChip(node);
	return (
		<>
			<rect x={node.x} y={node.y} width={node.width} height={node.height} rx={6} fill={style.fill ?? 'none'} fillOpacity={style.fillOpacity} stroke={style.stroke ?? 'none'} strokeWidth={style.strokeWidth} strokeDasharray={style.dash?.join(' ')} />
			{chip ? (
				<>
					<rect x={chip.x} y={chip.y} width={chip.width} height={chip.height} rx={3} fill={chip.color} fillOpacity={0.92} />
					<text x={chip.x + 6} y={chip.y + chip.height / 2} dominantBaseline="central" fontSize={chip.size} fontWeight={600} fill="#ffffff">
						{chip.text}
					</text>
				</>
			) : null}
		</>
	);
}

function NodeBody(props: { node: DiagramNode }) {
	const { node } = props;
	const { x, y, width, height, shape, type, label, brandColor } = node;
	// The artwork lets pointer events through, so this is what picks a board up.
	if (hasLiveBoardArt(node)) return <rect x={x} y={y} width={width} height={height} fill="transparent" />;
	const customImage = node.data['customImage'];
	if (typeof customImage === 'string') {
		return <image href={customImage} x={x} y={y} width={width} height={height} preserveAspectRatio="xMidYMid meet" />;
	}
	if (shape) {
		return <image href={`/shapes/${shape}.svg`} x={x} y={y} width={width} height={height} />;
	}
	const outline = { fill: 'none', stroke: 'hsl(215 15% 45%)', strokeWidth: 1.5 };
	const shapeStyle = annotationStyle(node);
	const drawn = {
		fill: shapeStyle.fill ?? 'none',
		stroke: shapeStyle.stroke ?? 'none',
		strokeWidth: shapeStyle.strokeWidth,
		...(shapeStyle.dash ? { strokeDasharray: shapeStyle.dash.join(' ') } : {}),
		opacity: shapeStyle.opacity
	};
	const picture = node.data['imageData'];
	if (typeof picture === 'string') {
		return <image href={picture} x={x} y={y} width={width} height={height} preserveAspectRatio="xMidYMid meet" />;
	}
	switch (type) {
		case 'text':
			return (
				<>
					<rect x={x} y={y} width={width} height={height} fill="transparent" />
					<RichText node={node} />
				</>
			);
		case 'image':
			return (
				<>
					<rect x={x} y={y} width={width} height={height} {...outline} fill="hsl(210 15% 96%)" strokeDasharray="6 4" />
					<text x={x + width / 2} y={y + height / 2} textAnchor="middle" fontSize={12} fill="hsl(215 15% 45%)">
						Choose a picture
					</text>
				</>
			);
		case 'rect':
			// The corners are rounded, except that a dashed outline runs square around the fill.
			return shapeStyle.dash ? (
				<g opacity={shapeStyle.opacity}>
					<rect x={x} y={y} width={width} height={height} rx={RECT_RADIUS} fill={shapeStyle.fill ?? 'none'} />
					<rect x={x} y={y} width={width} height={height} fill="none" stroke={shapeStyle.stroke ?? 'none'} strokeWidth={shapeStyle.strokeWidth} strokeDasharray={shapeStyle.dash.join(' ')} />
				</g>
			) : (
				<rect x={x} y={y} width={width} height={height} rx={RECT_RADIUS} strokeLinejoin="round" {...drawn} />
			);
		case 'area':
			return <ZoneBody node={node} />;
		case 'circle':
			return (
				<ellipse
					cx={x + width / 2}
					cy={y + height / 2}
					rx={width / 2}
					ry={height / 2}
					{...drawn}
				/>
			);
		case 'triangle':
			return (
				<polygon
					points={trianglePoints(x, y, width, height).map((point) => `${point.x},${point.y}`).join(' ')}
					strokeLinejoin="round"
					{...drawn}
				/>
			);
		case 'line':
			return <FreeLine node={node} />;
		default:
			return (
				<>
					<rect
						x={x}
						y={y}
						width={width}
						height={height}
						rx={8}
						fill="hsl(0 0% 100%)"
						stroke={brandColor ?? 'hsl(214 12% 62%)'}
						strokeWidth={1.5}
					/>
					<rect x={x} y={y} width={width} height={6} rx={3} fill={brandColor ?? 'hsl(214 12% 62%)'} />
					<foreignObject x={x + 8} y={y + 12} width={Math.max(width - 16, 0)} height={Math.max(height - 20, 0)}>
						<p className="text-foreground text-center text-xs leading-tight font-medium">{label}</p>
					</foreignObject>
				</>
			);
	}
}

function PortView(props: {
	node: DiagramNode;
	port: CatalogPort;
	x: number;
	y: number;
	normalX: number;
	normalY: number;
	radius: number;
	draftPortType: string | null;
	label: string | null;
}) {
	const { node, port, x, y, normalX, normalY, radius, draftPortType, label } = props;
	const isDimmed = draftPortType !== null && !canConnectPortTypes(draftPortType, port.custom ? 'OPEN' : port.type);
	const inset = radius + PORT_LABEL_GAP;
	const mark = port.custom ? null : portMark(port.type, false, port.side, x, y, radius, 2);
	return (
		<g data-port-id={port.id} data-node-id={node.id} className="cursor-crosshair" opacity={isDimmed ? 0.2 : 1}>
			<circle cx={x} cy={y} r={Math.max(PORT_HIT_MIN, radius + 5)} fill="transparent" />
			<circle cx={x} cy={y} r={radius} fill={port.custom?.color ?? portColor(port.type)} stroke="white" strokeWidth={2} />
			{mark ? <line x1={mark.x1} y1={mark.y1} x2={mark.x2} y2={mark.y2} stroke={mark.color ?? autoTracerColour(portColor(port.type))} strokeWidth={mark.width} /> : null}
			{label ? (
				<text
					x={x - normalX * inset}
					y={y - normalY * inset}
					dominantBaseline="central"
					textAnchor={normalX > 0.5 ? 'end' : normalX < -0.5 ? 'start' : 'middle'}
					fontSize={9}
					fill="hsl(215 15% 45%)"
					stroke="hsl(0 0% 100% / 0.85)"
					strokeWidth={2}
					paintOrder="stroke"
					pointerEvents="none"
				>
					{label}
				</text>
			) : null}
		</g>
	);
}
